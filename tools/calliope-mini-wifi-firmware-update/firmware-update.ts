// Over-the-air firmware update for the Calliope mini WiFi module (ESP-AT firmware).
//
// The module downloads the new firmware itself with AT+CIUPDATE from Espressif's update
// server iot.espressif.cn, writes it to its second app partition and restarts into it.
// The Calliope mini only sends the commands, so the update needs a working WiFi
// connection ("Setup Wifi" from the WiFi extension) with internet access.

/**
 * Firmware versions Espressif's update server offers for the Calliope mini-MINI-1
 * (checked 2026-12-07; the server also has v2.2.0.0 ... v3.2.0.0, which only run on
 * older chip revisions up to v0.4).
 */
enum WiFiFirmware {
    //% block="server's recommended version"
    Recommended = 0,
    //% block="v4.2.0.0"
    V4_2_0_0 = 4200,
    //% block="v4.1.1.0"
    V4_1_1_0 = 4110,
    //% block="v4.1.0.0"
    V4_1_0_0 = 4100,
    //% block="v3.3.0.0"
    V3_3_0_0 = 3300
}

//% color="#e7660b" icon="" block="WiFi Update"
namespace wifiUpdate {
    // AT+CIUPDATE mode: 1 = HTTPS (server certificate not checked), 0 = plain HTTP.
    const OTA_MODE = 1

    // True while a block of this namespace talks to the module. Both blocks can be called
    // from several event handlers at once (e.g. two buttons); a call while another one
    // runs is ignored, so their AT commands never mix on the serial connection.
    // Check and set happen without a pause in between, so no other fiber can slip in.
    let busy = false
    // Set by runUpdate when the module downloaded a firmware and restarted.
    let restarted = false

    /**
     * Update the firmware of the Calliope mini WiFi module over the internet to the chosen
     * version. Takes one to three minutes: do not unplug the module or the Calliope mini
     * meanwhile.
     * A fixed version is only installed if the module does not run it already.
     * "server's recommended version" always updates: the module installs whatever
     * version Espressif's server recommends, even if it already runs it.
     * Shows a check mark if the update worked (or was not needed), an X if not.
     * With a WiFi name, the block connects to the WiFi first and again after the update
     * (the module restarts and is no longer connected). Without one, run "Setup Wifi"
     * before and after the block yourself.
     * Ignored while another update or version read is running.
     * @param version the firmware version, eg: WiFiFirmware.Recommended
     * @param ssid the WiFi name, eg: "SSID"
     * @param password the WiFi password, eg: "Password"
     */
    //% block="update WiFi module firmware to $version||connect to WiFi $ssid password $password"
    //% version.defl=WiFiFirmware.Recommended
    //% ssid.defl="SSID"
    //% password.defl="Password"
    //% expandableArgumentMode="toggle"
    //% weight=100
    export function updateFirmware(version: WiFiFirmware, ssid?: string, password?: string): void {
        if (busy) return
        busy = true
        const connect = !!ssid && ssid.length > 0
        // "Setup Wifi" shows its own animation and check mark / X.
        if (connect) WiFi.setupWifi(ssid, password)
        useModule()
        startAnim()
        const ok = runUpdate(version)
        endAnim(ok)
        if (connect && restarted) {
            // The module restarted: join again, then show the update's result again
            // (the reconnect ends on its own check mark / X).
            basic.pause(1000)
            WiFi.setupWifi(ssid, password)
            basic.pause(500)
            showResult(ok)
        }
        busy = false
    }

    /**
     * The firmware version of the WiFi module, e.g. "4.2.0.0". Empty if the module
     * does not answer, or while an update runs.
     */
    //% block="WiFi module firmware version"
    //% weight=90
    export function firmwareVersion(): string {
        if (busy) return ""
        busy = true
        useModule()
        flush()
        const v = readVersion()
        busy = false
        return v
    }

    let debugHandler: (line: string) => void = undefined

    /**
     * Run code for every debug line of the update (AT traffic and status messages).
     * Do NOT write the line to the built-in serial: that port is connected to the
     * WiFi module. Use a second UART instead, e.g. the extra-serial extension on the
     * USB pins.
     */
    //% block="on WiFi update debug message $line"
    //% draggableParameters="reporter"
    //% weight=80
    export function onDebugMessage(handler: (line: string) => void) {
        debugHandler = handler
    }

    function dbg(msg: string) {
        if (debugHandler) debugHandler(msg)
    }

    // One line for the debug output: CR and LF shown as \r and \n.
    function flat(s: string): string {
        return s.split("\r").join("\\r").split("\n").join("\\n")
    }

    // ---- update ----

    function runUpdate(version: WiFiFirmware): boolean {
        restarted = false
        if (!WiFi.wifiOK()) {
            dbg("update: no WiFi, run Setup Wifi first")
            return false
        }
        flush()
        const current = readVersion()
        // ESP-AT (2.x and later) only. NonOS AT 1.x (the ESP8285 Grove module) has a
        // different update path, see "update WiFi module firmware" in the WiFi extension.
        if (current.length == 0 || current.charAt(0) == "1") {
            dbg("update: needs ESP-AT, module has " + (current.length > 0 ? "AT " + current : "no answer"))
            return false
        }

        // A fixed version: skip the update if the module already runs it.
        // The recommended version: always update, the module asks the server which one.
        const recommended = version == WiFiFirmware.Recommended
        const target = recommended ? "" : versionName(version)
        dbg("update: module has " + current + ", target " + (recommended ? "server's recommended version" : target))
        if (!recommended && target == current) {
            dbg("update: already on " + target + ", no update")
            return true
        }

        flush()
        if (recommended) send("AT+CIUPDATE=" + OTA_MODE)
        else send("AT+CIUPDATE=" + OTA_MODE + ",\"v" + target + "\"")
        // Progress: +CIPUPDATE:1 server found, 2 connected, 3 got version, 4 done,
        // then OK and the module restarts. ERROR: nothing changed, the old firmware runs.
        let stage = 0
        let result = 0
        let tail = ""
        const start = input.runningTime()
        while (input.runningTime() - start < 200000) {
            const chunk = serial.readString()
            if (chunk.length == 0) { basic.pause(50); continue }
            dbg("<<" + flat(chunk))
            tail += chunk
            for (let s = stage + 1; s <= 4; s++) {
                if (tail.includes("+CIPUPDATE:" + s)) stage = s
            }
            if (tail.includes("ERROR")) { result = 2; break }
            if (stage >= 4 && tail.includes("OK")) { result = 1; break }
            if (tail.length > 64) tail = tail.substr(tail.length - 24)
        }
        dbg("update: reached stage " + stage + (result == 1 ? ", done" : result == 2 ? ", ERROR" : ", TIMEOUT"))
        if (result != 1) return false
        restarted = true

        // Wait for the restart into the new firmware, then check what runs now.
        waitFor("ready", "None", 30000)
        for (let i = 0; i < 10; i++) {
            send("AT")
            if (waitFor("OK", "None", 1000) == 1) break
        }
        flush()
        const now = readVersion()
        dbg("update: " + current + " -> " + (now.length > 0 ? now : "no answer"))
        // The recommended version is not known here: any answer means the module runs again.
        return recommended ? now.length > 0 : now == target
    }

    // "v4.2.0.0" style name of a dropdown entry, without the "v": 4110 -> "4.1.1.0".
    function versionName(version: WiFiFirmware): string {
        const n = version as number
        return Math.idiv(n, 1000) + "." + (Math.idiv(n, 100) % 10) + "." + (Math.idiv(n, 10) % 10) + "." + (n % 10)
    }

    // AT+GMR -> "4.2.0.0" from "AT version:4.2.0.0(9b8caf0 - ESP32C3 - ...)", "" if none.
    function readVersion(): string {
        send("AT+GMR")
        let buffer = ""
        const start = input.runningTime()
        while (input.runningTime() - start < 2000) {
            buffer += serial.readString()
            if (buffer.includes("OK") || buffer.includes("ERROR")) break
            basic.pause(10)
        }
        dbg("<<" + flat(buffer))
        const key = "AT version:"
        const pos = buffer.indexOf(key)
        if (pos < 0) return ""
        const rest = buffer.substr(pos + key.length)
        const paren = rest.indexOf("(")
        return paren > 0 ? rest.substr(0, paren) : ""
    }

    // ---- serial helpers ----

    // The module is on Grove A1 (C17 TX / C16 RX, the WiFi extension's defaults) at
    // 115200 baud. "Setup Wifi" switches the built-in serial there too; doing it here as
    // well lets these blocks work without it. Until then the built-in serial is on the
    // USB pins: AT commands would go to the PC, and a debug output on the USB pins
    // (extra-serial) would share them. So this runs before anything is sent or logged.
    let moduleSerial = false
    function useModule() {
        if (moduleSerial) return
        serial.redirect(SerialPin.C17, SerialPin.C16, BaudRate.BaudRate115200)
        // The default RX buffer is too small for the update server's reply.
        serial.setRxBufferSize(254)
        moduleSerial = true
        basic.pause(50)
    }

    function send(cmd: string) {
        dbg(">>" + cmd)
        serial.writeString(cmd + "\r\n")
    }

    function flush() {
        basic.pause(20)
        serial.readString()
    }

    // 1 if a arrives first, 2 if b does, 0 on timeout.
    function waitFor(a: string, b: string, timeout: number): number {
        let buffer = ""
        const start = input.runningTime()
        while (input.runningTime() - start < timeout) {
            buffer += serial.readString()
            if (buffer.includes(a)) { dbg("<<" + flat(buffer)); return 1 }
            if (buffer.includes(b)) { dbg("<<" + flat(buffer)); return 2 }
            if (buffer.length > 200) buffer = buffer.substr(buffer.length - 40)
            basic.pause(10)
        }
        dbg("<<" + flat(buffer) + " [TIMEOUT]")
        return 0
    }

    // ---- screen animation: an arrow moving down into a bar, until the update ends ----

    let animRunning = false
    let animStop = false

    function startAnim() {
        animRunning = true
        animStop = false
        control.inBackground(function () {
            while (!animStop) {
                basic.showLeds(`
                    . # . # .
                    . . # . .
                    . . . . .
                    . . . . .
                    # # # # #
                    `, 250)
                basic.showLeds(`
                    . . . . .
                    . # . # .
                    . . # . .
                    . . . . .
                    # # # # #
                    `, 250)
                basic.showLeds(`
                    . . . . .
                    . . . . .
                    . # . # .
                    . . # . .
                    # # # # #
                    `, 250)
                basic.showLeds(`
                    . . . . .
                    . . . . .
                    . . . . .
                    . # . # .
                    # # # # #
                    `, 250)
            }
            animRunning = false
        })
    }

    // Let the current cycle finish, then show a check mark or an X.
    function endAnim(ok: boolean) {
        animStop = true
        while (animRunning) basic.pause(20)
        showResult(ok)
    }

    function showResult(ok: boolean) {
        if (ok) basic.showIcon(IconNames.Yes)
        else basic.showIcon(IconNames.No)
    }
}
