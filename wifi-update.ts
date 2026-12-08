enum MessageType {
    UDP,
    TCP
}
/**
 * Functions to operate Grove module.
 */
//% weight=50 color=#6476fd icon="" block="WiFi"
//% groups='["Connection", "Adafruit IO", "ThingSpeak", "IFTTT", "Thingsboard"]'
namespace WiFi {
    /**
     * 
     */

    let isWifiConnected = false;
    // Pins the module is wired to, set by setupWifi.
    let wifiTx = SerialPin.C17
    let wifiRx = SerialPin.C16

    // Credentials stored by the "setup ..." blocks, used by the matching send/get blocks.
    // Major AT firmware version from AT+GMR: 1 = NonOS AT 1.x (no usable TLS),
    // >= 2 = ESP-AT, 0 = unknown.
    let atMajor = 0
    // Full AT version from AT+GMR, e.g. "1.6.2.0"; "" = unknown.
    let atVersion = ""
    // WiFi network from setupWifi, used to join again after a firmware update reboots
    // the module.
    let wifiSsid = ""
    // WiFi password, kept to join again after a firmware update and to hide it in debug
    // output.
    let wifiPasswd = ""
    let aioUsername = ""
    let aioKey = ""
    // Set by setupAdafruitIO: Adafruit IO accepted the username and AIO Key.
    let aioOk = false

    // Every block below drives the one shared UART to the ESP32. loops.everyInterval runs
    // its body in a separate fiber, so without this two blocks interleave their AT commands
    // mid-exchange and each reads the other's replies.
    let busy = false

    function acquire() {
        while (busy) basic.pause(10)
        busy = true
    }

    function release() {
        busy = false
    }

    // ---- connection animation (ported from pxt-WiFiLive) ----
    // True while the animation fiber is still playing its frames.
    let animRunning = false
    // Set by endConnectAnim: the fiber stops after the cycle it is playing.
    let animStop = false

    // Loop an animation in the background while setupWifi / setupAdafruitIO /
    // setThingsboardServer carry on, until endConnectAnim stops it. A cycle always plays
    // to the end, so the animation never cuts off halfway. Each showLeds holds its frame
    // for the default 400 ms.
    //   fill = false: WiFi bars (joining the network)
    //   fill = true:  the screen filling up row by row (connecting to a cloud service)
    function startConnectAnim(fill: boolean = false) {
        animRunning = true
        animStop = false
        control.inBackground(function () {
            while (!animStop) {
                if (fill) {
                    basic.showLeds(`
                        . . . . .
                        . . . . .
                        . . . . .
                        . . . . .
                        # # # # #
                        `)
                    basic.showLeds(`
                        . . . . .
                        . . . . .
                        . . . . .
                        # # # # #
                        # # # # #
                        `)
                    basic.showLeds(`
                        . . . . .
                        . . . . .
                        # # # # #
                        # # # # #
                        # # # # #
                        `)
                    basic.showLeds(`
                        . . . . .
                        # # # # #
                        # # # # #
                        # # # # #
                        # # # # #
                        `)
                    basic.showLeds(`
                        # # # # #
                        # # # # #
                        # # # # #
                        # # # # #
                        # # # # #
                        `)
                } else {
                    basic.showLeds(`
                        . . . . .
                        . . . . .
                        . . . . .
                        . . . . .
                        . . # . .
                        `)
                    basic.showLeds(`
                        . . . . .
                        . . . . .
                        . # # # .
                        . . . . .
                        . . # . .
                        `)
                    basic.showLeds(`
                        # # # # #
                        . . . . .
                        . # # # .
                        . . . . .
                        . . # . .
                        `)
                }
            }
            animRunning = false
        })
    }

    // Stop the loop, wait for its current cycle to finish, then show a
    // checkmark if the connection succeeded or an X if it failed.
    function endConnectAnim(ok: boolean) {
        animStop = true
        while (animRunning) basic.pause(20)
        if (ok) basic.showLeds(`
            . . . . .
            . . . . #
            . . . # .
            # . # . .
            . # . . .
            `)
        else basic.showLeds(`
            # . . . #
            . # . # .
            . . # . .
            . # . # .
            # . . . #
            `)
    }
    /**
     * Setup Grove - Uart WiFi V2 to connect to  Wi-Fi
     */
    //% block="Setup Wifi|SSID = %ssid|Password = %passwd||TX %txPin|RX %rxPin"
    //% ssid.defl="SSID"
    //% passwd.defl="Password"
    //% txPin.defl=SerialPin.C17
    //% rxPin.defl=SerialPin.C16
    //% expandableArgumentMode="toggle"
    //% group="Connection"
    //% weight=90
    export function setupWifi(ssid: string, passwd: string, txPin?: SerialPin, rxPin?: SerialPin) {
        acquire()
        let result = 0

        isWifiConnected = false
        wifiSsid = ssid
        wifiPasswd = passwd
        wifiTx = !txPin ? SerialPin.C17 : txPin
        wifiRx = !rxPin ? SerialPin.C16 : rxPin
        startConnectAnim()

        // The module runs at its default 115200 baud.
        serial.redirect(wifiTx, wifiRx, BaudRate.BaudRate115200)
        serialOffUsb = true
        // The default RX buffer is far smaller than one HTTP reply; at 115200 baud it
        // overflows between two reads and the reply arrives with chunks missing.
        serial.setRxBufferSize(254)

        // The module may still be booting (it prints "ready" when done); anything sent
        // before then is lost. Retry AT until it answers, up to ~5 s.
        for (let i = 0; i < 5; i++) {
            sendAtCmd("AT")
            result = waitAtResponse("OK", "ready", "None", 1000)
            if (result == 2) {
                // "ready" just arrived: give it a moment, then the next AT is answered
                basic.pause(200)
                continue
            }
            if (result == 1) break
        }

        // Which firmware family: ESP-AT (>= 2, e.g. ESP32-C3) or NonOS AT 1.x (e.g. 1.6 on
        // the Grove UART WiFi V2 / ESP8285). Decides whether TLS can be used.
        atMajor = readAtMajor()

        sendAtCmd("AT+SYSSTORE=0")
        result = waitAtResponse("OK", "ERROR", "FAIL", 3000)

        sendAtCmd("AT+CWMODE=1")
        result = waitAtResponse("OK", "ERROR", "None", 1000)

        sendAtCmd(`AT+CWJAP="${ssid}","${passwd}"`)
        result = waitAtResponse("WIFI GOT IP", "ERROR", "None", 20000)

        if (result == 1) {
            isWifiConnected = true
        }
        note(isWifiConnected ? "wifi: connected to " + ssid : "wifi: connect FAILED")
        endConnectAnim(isWifiConnected)
        release()
    }

    /**
     * Check if Grove - Uart WiFi V2 is connected to Wifi
     */
    //% block="Wifi OK?"
    //% weight=85
    //% group="Connection"
    export function wifiOK() {
        return isWifiConnected
    }

    /**
     * Send data to ThingSpeak
     */
    //% block="Send Data to your ThingSpeak Channel|Write API Key %apiKey|Field1 %field1||Field2 %field2|Field3 %field3|Field4 %field4|Field5 %field5|Field6 %field6|Field7 %field7|Field8 %field8"
    //% group="ThingSpeak"
    //% expandableArgumentMode="enabled"
    //% apiKey.defl="your Write API Key"
    //% weight=70
    export function sendToThingSpeak(apiKey: string, field1: number = 0, field2: number = 0, field3: number = 0, field4: number = 0, field5: number = 0, field6: number = 0, field7: number = 0, field8: number = 0) {
        acquire()
        let result = 0
        let retry = 2

        // close the previous TCP connection
        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 2000)
        }

        while (isWifiConnected && retry > 0) {
            retry = retry - 1;
            // establish TCP connection
            sendAtCmd("AT+CIPSTART=\"TCP\",\"api.thingspeak.com\",80")
            result = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 2000)
            if (result == 3) continue

            let data = "GET /update?api_key=" + apiKey
            if (!isNaN(field1)) data = data + "&field1=" + field1
            if (!isNaN(field2)) data = data + "&field2=" + field2
            if (!isNaN(field3)) data = data + "&field3=" + field3
            if (!isNaN(field4)) data = data + "&field4=" + field4
            if (!isNaN(field5)) data = data + "&field5=" + field5
            if (!isNaN(field6)) data = data + "&field6=" + field6
            if (!isNaN(field7)) data = data + "&field7=" + field7
            if (!isNaN(field8)) data = data + "&field8=" + field8

            sendAtCmd("AT+CIPSEND=" + (data.length + 2))
            result = waitSendPrompt(2000)
            if (result != 1) continue
            sendAtCmd(data)
            result = waitSendResult(5000)
            if (result == 1) break
        }
        release()
    }

    /**
     * Send data to IFTTT
     */
    //% block="Send Data to your IFTTT Event|Event %event|Key %key|value1 %value1||value2 %value2|value3 %value3"
    //% group="IFTTT"
    //% event.defl="your Event"
    //% key.defl="your Key"
    //% value1.defl="Hello"
    //% value2.defl="Calliope"
    //% value3.defl="mini"
    //% weight=65
    export function sendToIFTTT(event: string, key: string, value1: string, value2: string, value3: string) {
        acquire()
        let result = 0
        let retry = 2

        // close the previous TCP connection
        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 2000)
        }

        while (isWifiConnected && retry > 0) {
            retry = retry - 1;
            // establish TCP connection
            sendAtCmd("AT+CIPSTART=\"TCP\",\"maker.ifttt.com\",80")
            result = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 2000)
            if (result == 3) continue

            let data = "GET /trigger/" + event + "/with/key/" + key
            data = data + "?value1=" + value1
            data = data + "&value2=" + value2
            data = data + "&value3=" + value3
            data = data + " HTTP/1.1"
            data = data + "\u000D\u000A"
            data = data + "User-Agent: curl/7.58.0"
            data = data + "\u000D\u000A"
            data = data + "Host: maker.ifttt.com"
            data = data + "\u000D\u000A"
            data = data + "Accept: */*"
            data = data + "\u000D\u000A"

            sendAtCmd("AT+CIPSEND=" + (data.length + 2))
            result = waitSendPrompt(2000)
            if (result != 1) continue
            sendAtCmd(data)
            result = waitSendResult(5000)
            // close the TCP connection
            // sendAtCmd("AT+CIPCLOSE")
            // waitAtResponse("OK", "ERROR", "None", 2000)
            if (result == 1) break
        }
        release()
    }

    // Server as given by setThingsboardServer: a host name, optionally with "https://" or
    // "http://" in front. Port "" = the scheme's default (443 / 80).
    let ThingsboardAdresse = "paminasogo.ddns.net"
    let ThingsboardPort = "9090"
    // The last device token used, kept only to hide it in debug output.
    let tbToken = ""
    // Result of the last Thingsboard connect / send, for "Thingsboard connected?".
    let tbOk = false

    /**
      * Send data to Thingsboard
      */
    //% block="Send Data to your Thingsboard Server|Token %AccessToken|Daten_1 %Daten1||Daten_2 %Daten2|Daten_3 %Daten3|Daten_4 %Daten4|Daten_5 %Daten5|Daten_6 %Daten6|Daten_7 %Daten7|Daten_8 %Daten8"
    //% expandableArgumentMode="enabled"
    //% AccessToken.defl="API Token(Thingsboard)"
    //% group="Thingsboard"
    //% weight=39
    export function sendToThingsboard(AccessToken: string, Daten1: number = 0.0, Daten2: number = 0.0, Daten3: number = 0.0, Daten4: number = 0.0, Daten5: number = 0.0, Daten6: number = 0.0, Daten7: number = 0.0, Daten8: number = 0.0) {
        acquire()
        tbToken = AccessToken
        let result = 0
        let retry = 2

        let data: { [key: string]: number } = {
            "Daten1": Daten1,
            "Daten2": Daten2,
            "Daten3": Daten3,
            "Daten4": Daten4,
            "Daten5": Daten5,
            "Daten6": Daten6,
            "Daten7": Daten7,
            "Daten8": Daten8
        }

        resolveThingsboard()
        let host = tbHost
        let sent = false

        // close the previous TCP connection
        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 2000)
        }

        const payload = JSON.stringify(data);
        const request = `POST /api/v1/${AccessToken}/telemetry HTTP/1.1\r\n` +
            `Host: ${host}\r\n` +
            `Content-Type: application/json\r\n` +
            `Content-Length: ${payload.length}\r\n` +
            `Connection: close\r\n\r\n` +
            `${payload}`;

        while (isWifiConnected && retry > 0) {
            retry = retry - 1;

            result = openThingsboard()
            if (result == 0 || result == 3) continue

            // sendAtCmd appends CRLF, so the announced length must include those 2 bytes.
            sendAtCmd(`AT+CIPSEND=${request.length + 2}`);
            result = waitSendPrompt(2000)
            if (result != 1) continue

            sendAtCmd(request);
            result = waitSendResult(5000)
            if (result == 1) {
                // Read the server's answer now, or it lands in the next command's wait.
                drainReply(3000)
                sent = true
                break
            }

            // close the previous TCP connection
            if (isWifiConnected) {
                sendAtCmd("AT+CIPCLOSE")
                waitAtResponse("OK", "ERROR", "None", 2000)
            }
        }
        tbOk = sent
        release()
    }
    // Connection target worked out from ThingsboardAdresse / ThingsboardPort.
    let tbHost = ""
    let tbPort = ""
    let tbTls = false

    // "https://host" -> SSL, "http://host" -> TCP; no scheme: SSL only on port 443.
    function resolveThingsboard() {
        let host = ThingsboardAdresse
        let tls = false
        if (host.indexOf("https://") == 0) { tls = true; host = host.substr(8) }
        else if (host.indexOf("http://") == 0) host = host.substr(7)
        let slash = host.indexOf("/")
        if (slash >= 0) host = host.substr(0, slash)
        let port = ThingsboardPort
        if (port.length == 0) port = tls ? "443" : "80"
        else if (port == "443") tls = true

        // NonOS AT 1.x (e.g. 1.6) has no TLS that a current server accepts: RSA key
        // exchange only, no ECDHE, at most 4 KB records. Fall back to plain http on port 80
        // of the same server (thingsboard.umwelt-campus.de serves the API there too).
        if (tls && atMajor == 1) {
            note("thingsboard: AT 1.x has no usable TLS, using http")
            tls = false
            if (port == "443") port = "80"
        }
        tbHost = host
        tbPort = port
        tbTls = tls
    }

    // Open the TCP/SSL connection to the resolved Thingsboard target. Returns the
    // waitAtResponse result: 1 = OK, 2 = ALREADY CONNECTED, 3 = ERROR, 0 = timeout.
    // Caller holds the UART lock and has called resolveThingsboard().
    function openThingsboard(): number {
        if (tbTls) {
            // SNI: name the host in the handshake, as browsers do. ERROR on firmware
            // without the command is harmless.
            sendAtCmd(`AT+CIPSSLCSNI="${tbHost}"`)
            waitAtResponse("OK", "ERROR", "None", 1000)
        }
        sendAtCmd(`AT+CIPSTART="${tbTls ? "SSL" : "TCP"}","${tbHost}",${tbPort}`)
        // The TLS handshake (ECDSA certificate check, key exchange) takes a few seconds.
        return waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", tbTls ? 10000 : 3000)
    }

    /**
    * Set the Thingsboard server and try to connect to it. Put "https://" in front of the
    * address for an encrypted connection, e.g. "https://thingsboard.umwelt-campus.de".
    * Leave the port empty to use the default (443 for https, 80 otherwise). Run
    * "Setup Wifi" first. Shows a check mark if the server could be reached, an X if not.
    */
    //% block="connect to thingsboard server on address %adress||port %port"
    //% expandableArgumentMode="toggle"
    //% adress.defl="https://thingsboard.umwelt-campus.de"
    //% port.defl=""
    //% weight=41
    //% group="Thingsboard"
    export function setThingsboardServer(adress: string, port?: string) {
        ThingsboardAdresse = adress;
        // Port left hidden behind the plus: undefined -> "" = the scheme's default.
        // (A string default "" is not allowed: pxt only takes numbers/booleans/null.)
        ThingsboardPort = port ? port : "";

        acquire()
        startConnectAnim(true)
        let ok = false
        if (isWifiConnected) {
            resolveThingsboard()
            clearSerialBuffer()
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 1000)
            let r = openThingsboard()
            ok = r == 1 || r == 2
            // Only a reachability test: close again, sendToThingsboard opens its own.
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 2000)
        }
        tbOk = ok
        note(!isWifiConnected ? "thingsboard: no WiFi" : ok ? "thingsboard: connected" : "thingsboard: connect FAILED")
        endConnectAnim(ok)
        release()
    }

    /**
     * True if the last "connect to thingsboard server" could reach the server, or the
     * last "Send Data to your Thingsboard Server" got its data through.
     */
    //% block="Thingsboard connected?"
    //% group="Thingsboard"
    //% weight=40
    export function thingsboardConnected() {
        return tbOk
    }

    /**
     * Send a raw message via TCP or UDP
     */
    //% block="Send Message|Type %type|Server %address|Port %port|Message %message"
    //% weight=70
    //% advanced=true
    export function sendMessage(type: MessageType, address: string, port: number, message: string): void {
        acquire()
        let result = 0
        let retry = 2

        // Determine protocol type
        let protocol = (type == MessageType.TCP) ? "TCP" : "UDP"

        // Close any previous connection
        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 1000)
        }

        while (isWifiConnected && retry > 0) {
            retry = retry - 1

            // Establish connection (TCP or UDP)
            sendAtCmd("AT+CIPSTART=\"" + protocol + "\",\"" + address + "\"," + port)
            result = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 3000)
            if (result == 3) continue

            // Send data length
            sendAtCmd("AT+CIPSEND=" + message.length)
            result = waitSendPrompt(2000)
            if (result != 1) continue

            // Send actual message
            serial.writeString(message)
            result = waitSendResult(5000)

            // Close connection
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 1000)

            if (result == 1) break
        }
        release()
    }

    function waitAtResponse(target1: string, target2: string, target3: string, timeout: number) {
        let buffer = ""
        let start = input.runningTime()

        while ((input.runningTime() - start) < timeout) {
            buffer += serial.readString()

            if (buffer.includes(target1)) { log(buffer); return 1 }
            if (buffer.includes(target2)) { log(buffer); return 2 }
            if (buffer.includes(target3)) { log(buffer); return 3 }

            // 10 ms, not 100: at 115200 baud ~1100 bytes arrive in 100 ms, far more
            // than the RX buffer holds. Still yields to other fibres.
            basic.pause(10)
        }

        log(buffer + " [TIMEOUT]")
        return 0
    }

    // Wait for the module to be ready to accept a payload after AT+CIPSEND. It may answer
    // with the ">" prompt or only with "OK" - this firmware does not reliably emit ">", so
    // accepting "OK" as well is required, otherwise the payload is never written at all.
    function waitSendPrompt(timeout: number) {
        let buffer = ""
        let start = input.runningTime()

        while ((input.runningTime() - start) < timeout) {
            buffer += serial.readString()

            if (buffer.includes("ERROR") || buffer.includes("SEND FAIL")) { log(buffer); return 2 }
            if (buffer.includes(">") || buffer.includes("OK")) { log(buffer); return 1 }

            // 10 ms, not 100: at 115200 baud ~1100 bytes arrive in 100 ms, far more
            // than the RX buffer holds. Still yields to other fibres.
            basic.pause(10)
        }

        log(buffer + " [TIMEOUT]")
        return 0
    }

    // After a payload is written the module does not reliably answer "SEND OK": it may
    // report "Recv <n> bytes" and then stream the server's reply as "+IPD,<n>:...".
    // Either of those means the data reached the server, so both count as success and the
    // caller must not retry - a retry posts the value a second time.
    function waitSendResult(timeout: number) {
        let buffer = ""
        let start = input.runningTime()

        while ((input.runningTime() - start) < timeout) {
            buffer += serial.readString()

            if (buffer.includes("SEND OK") || buffer.includes("+IPD") || buffer.includes("Recv")) { log(buffer); return 1 }
            if (buffer.includes("SEND FAIL") || buffer.includes("ERROR")) { log(buffer); return 2 }

            // 10 ms, not 100: at 115200 baud ~1100 bytes arrive in 100 ms, far more
            // than the RX buffer holds. Still yields to other fibres.
            basic.pause(10)
        }

        log(buffer + " [TIMEOUT]")
        return 0
    }

    function sendAtCmd(cmd: string) {
        serial.writeString(cmd + "\u000D\u000A")
        // Not logged here: printing now would delay draining the module's reply while it
        // arrives and can overrun the RX buffer. The wait functions print both once the
        // reply is read.
        pendingCmd = cmd
    }

    // ---- debug output (ported from pxt-WiFiLive) ----
    // Debug lines go to a handler the program registers (onDebugMessage), so the extension
    // itself has no dependency on extra-serial or any other output. No handler = debug off,
    // and no debug strings are built. Lines before the built-in serial has left the USB
    // pins (setupWifi) are dropped.
    let debugHandler: (line: string) => void = undefined
    // Set once the built-in serial has left the USB pins. A handler that writes to USB
    // through a second UART (extra-serial) must not open it while the built-in serial
    // still drives USB_TX.
    let serialOffUsb = false
    // The last AT command sent, printed together with its reply.
    let pendingCmd = ""

    /**
     * Run code for every debug line (AT traffic and status messages), for
     * troubleshooting. Without this block, no debug text is built or sent.
     *
     * Do NOT write the line to the built-in serial: that port is connected to
     * the WiFi module. Use a second UART instead, e.g. the extra-serial
     * extension on the USB pins.
     */
    //% block="on WiFi debug message $line"
    //% draggableParameters="reporter"
    //% weight=60
    //% advanced=true
    export function onDebugMessage(handler: (line: string) => void) {
        debugHandler = handler
    }

    function log(reply: string) {
        if (!debugHandler) return
        if (pendingCmd.length > 0) {
            debugLine(">>" + pendingCmd)
            pendingCmd = ""
        }
        debugLine("<<" + flatten(reply))
    }

    function note(msg: string) {
        if (!debugHandler) return
        debugLine(msg)
    }

    function debugLine(msg: string) {
        if (!debugHandler || !serialOffUsb) return
        // Debug logs get copied and shared: never print passwords or keys.
        msg = hide(msg, wifiPasswd)
        msg = hide(msg, aioKey)
        msg = hide(msg, tbToken)
        debugHandler(msg)
    }

    function hide(msg: string, secret: string): string {
        if (secret.length == 0) return msg
        return msg.split(secret).join("***")
    }

    function flatten(s: string): string {
        let out = ""
        for (let i = 0; i < s.length; i++) {
            let c = s.charAt(i)
            if (c == "\r" || c == "\n") out += " "
            else out += c
        }
        return out
    }

    /**
     * Set the Adafruit IO username and AIO Key used by the Adafruit IO blocks
     * and check them with Adafruit IO. Run "Setup Wifi" first. Check the result
     * with "Adafruit IO OK?".
     */
    //% block="Setup Adafruit IO|Username %username|AIO Key %key"
    //% group="Adafruit IO"
    //% username.defl="your Username"
    //% key.defl="your AIO Key"
    //% weight=82
    export function setupAdafruitIO(username: string, key: string) {
        aioUsername = username
        aioKey = key
        aioOk = false

        acquire()
        startConnectAnim(true)
        let retry = 2
        while (isWifiConnected && retry > 0 && !aioOk) {
            retry = retry - 1
            aioOk = checkAdafruitIO()
        }
        note(!isWifiConnected ? "aio: no WiFi" : aioOk ? "aio: login OK" : "aio: login FAILED")
        endConnectAnim(aioOk)
        release()
    }

    /**
     * True if "Setup Adafruit IO" could log in to Adafruit IO with the given
     * username and AIO Key.
     */
    //% block="Adafruit IO OK?"
    //% group="Adafruit IO"
    //% weight=81
    export function adafruitIOOK() {
        return aioOk
    }

    // Ask Adafruit IO for the account's rate-limit info. It is a tiny reply that needs both
    // the username (in the path) and a matching AIO Key, so "200" means both are right;
    // a wrong key gives 401/403, a wrong username 403/404. Caller holds the UART lock.
    function checkAdafruitIO(): boolean {
        clearSerialBuffer()
        sendAtCmd("AT+CIPCLOSE")
        waitAtResponse("OK", "ERROR", "None", 1000)

        sendAtCmd("AT+CIPSTART=\"TCP\",\"io.adafruit.com\",80")
        let r = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 3000)
        if (r == 0 || r == 3) return false

        let req =
            "GET /api/v2/" + aioUsername + "/throttle HTTP/1.1\r\n" +
            "Host: io.adafruit.com\r\n" +
            "X-AIO-Key: " + aioKey + "\r\n" +
            "Connection: close\r\n"
        sendAtCmd("AT+CIPSEND=" + (req.length + 2))
        if (waitSendPrompt(2000) != 1) return false
        sendAtCmd(req)

        // Wait for the status line, then for the server to close the connection so the
        // rest of the reply does not end up in front of the next command's answer.
        let buffer = ""
        // The start of the reply, for the debug log.
        let head = ""
        let status = ""
        let start = input.runningTime()
        while ((input.runningTime() - start) < 8000) {
            let chunk = serial.readString()
            // Read again at once while data is arriving; pause only when there is none,
            // so the RX buffer cannot overflow in the middle of the reply.
            if (chunk.length == 0) { basic.pause(5); continue }
            buffer += chunk
            if (head.length < 120) head += chunk
            if (status.length == 0) {
                let pos = buffer.indexOf("HTTP/1.1 ")
                if (pos >= 0 && buffer.length >= pos + 12) status = buffer.substr(pos + 9, 3)
            }
            if (buffer.includes("CLOSED")) break
            // Keep only a tail: enough to find "CLOSED" (or the status line) across chunks.
            if (buffer.length > 64) buffer = buffer.substr(buffer.length - 16)
        }
        log(head)
        note("aio: HTTP status " + (status.length > 0 ? status : "none"))
        return status == "200"
    }

    /**
     * Get the latest value of an Adafruit IO feed. Returns a number if the
     * value is a number, otherwise the text. Returns 0 if no value could be read.
     */
    //% block="Adafruit IO GET|Feed %feed"
    //% group="Adafruit IO"
    //% feed.defl="your Feed"
    //% weight=75
    export function adafruitIOGetValue(feed: string): any {
        acquire()
        clearSerialBuffer()

        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 1000)
        }

        sendAtCmd("AT+CIPSTART=\"TCP\",\"io.adafruit.com\",80")
        let result = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 3000)
        if (result == 3) { release(); return 0 }

        // Built without the trailing blank line: sendAtCmd appends the CRLF that
        // terminates the headers, exactly as in adafruitIOPost, which the module accepts.
        let req =
            "GET /api/v2/" + aioUsername + "/feeds/" + feed + "/data/last HTTP/1.1\r\n" +
            "Host: io.adafruit.com\r\n" +
            "X-AIO-Key: " + aioKey + "\r\n" +
            "Connection: close\r\n"

        sendAtCmd("AT+CIPSEND=" + (req.length + 2))
        result = waitSendPrompt(2000)
        if (result != 1) { release(); return 0 }

        sendAtCmd(req)

        // Read and parse incrementally - find value ASAP
        let buffer = ""
        let start = input.runningTime()
        let lastDataTime = start
        let emptyReads = 0
        let found = ""

        while ((input.runningTime() - start) < 10000) {
            let chunk = serial.readString()
            if (chunk.length > 0) {
                buffer += chunk
                lastDataTime = input.runningTime()
                emptyReads = 0

                // Try to find value after each chunk (only if not found yet)
                if (found.length == 0) {
                    let key = "\"value\":\""
                    let pos = buffer.indexOf(key)
                    if (pos >= 0) {
                        pos += key.length
                        let end = buffer.indexOf("\"", pos)
                        if (end > pos) {
                            found = buffer.substr(pos, end - pos)
                            // Continue reading to drain buffer
                        }
                    }
                }

                // Exit if connection closed
                if (chunk.includes("CLOSED")) break
            } else {
                emptyReads++
                // Only pause after MANY empty reads
                if (emptyReads > 150) {
                    basic.pause(5)
                    emptyReads = 0
                }
                // If we found value and no new data for 500ms, return it
                if (found.length > 0 && (input.runningTime() - lastDataTime) > 500) {
                    note("aio get: " + found)
                    release()
                    return toValue(found)
                }
                // If no new data for 2 seconds, we're done
                if (buffer.length > 100 && (input.runningTime() - lastDataTime) > 2000) {
                    break
                }
            }
        }

        note("aio get: " + (found.length > 0 ? found : "no value"))
        release()
        if (found.length > 0) return toValue(found)

        return 0
    }

    // A feed value comes back as text. Hand it out as a number if it is one, so the GET
    // block fits number slots (math, "show number"); anything else stays text.
    function toValue(v: string): any {
        return isNumber(v) ? parseFloat(v) : v
    }

    // Plain decimal number: optional sign, digits, at most one ".", at least one digit.
    // Stricter than parseFloat, which would turn "12abc" into 12.
    function isNumber(v: string): boolean {
        let digits = 0
        let dots = 0
        for (let i = 0; i < v.length; i++) {
            let c = v.charAt(i)
            if (c >= "0" && c <= "9") digits++
            else if (c == ".") { dots++; if (dots > 1) return false }
            else if ((c == "-" || c == "+") && i == 0) { }
            else return false
        }
        return digits > 0
    }
    /**
        * Send value to an Adafruit IO feed (HTTP POST)
        */
    // value is "any" with a number shadow: the block shows a number by default,
    // but a text (or any other) block can be dropped in as well.
    //% block="Adafruit IO POST|Value %value|Feed %feed"
    //% group="Adafruit IO"
    //% value.shadow=math_number
    //% feed.defl="your Feed"
    //% weight=80
    export function adafruitIOPost(value: any, feed: string) {
        acquire()
        serial.readString() // dump old data
        basic.pause(20)

        let result = 0
        let retry = 2

        if (isWifiConnected) {
            sendAtCmd("AT+CIPCLOSE")
            waitAtResponse("OK", "ERROR", "None", 2000)
        }

        while (isWifiConnected && retry > 0) {
            retry = retry - 1

            // Drop anything left from a previous attempt (typically the tail of a "+IPD"
            // response), otherwise it is read as the answer to the command below.
            serial.readString()

            // Open TCP connection
            sendAtCmd("AT+CIPSTART=\"TCP\",\"io.adafruit.com\",80")
            result = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 3000)
            if (result == 3) continue

            // JSON body
            let body = "{\"value\":\"" + value + "\"}"

            // Build POST request
            let data = "POST /api/v2/" + aioUsername + "/feeds/" + feed + "/data HTTP/1.1\r\n"
            data += "Host: io.adafruit.com\r\n"
            data += "X-AIO-Key: " + aioKey + "\r\n"
            data += "Content-Type: application/json\r\n"
            data += "Content-Length: " + body.length + "\r\n"
            data += "User-Agent: Calliope-Mini\r\n"
            data += "Accept: */*\r\n"
            data += "Connection: close\r\n\r\n"
            data += body

            // sendAtCmd appends CRLF, so the announced length must include those 2 bytes.
            sendAtCmd("AT+CIPSEND=" + (data.length + 2))
            result = waitSendPrompt(2000)
            if (result != 1) continue

            sendAtCmd(data)
            result = waitSendResult(5000)
            if (result == 1) {
                // "Recv"/"SEND OK" only means the module sent the request; the server's
                // answer comes after. Read it now, or it lands in the next command's wait
                // ("200 OK" matches the "OK" that AT+CIPCLOSE waits for) and every later
                // reply is read one command too late.
                drainReply(3000)
                break
            }
        }
        release()
    }
    // Read an HTTP reply to the end: until the server closes the connection ("CLOSED", the
    // requests send "Connection: close"), or nothing more arrives for 500 ms, at most
    // timeout ms. Logs the start of the reply (the status line).
    // Send AT+GMR and return the major AT version: 1 for NonOS "AT version:1.6.2.0(...)",
    // 2..5 for ESP-AT "AT version:3.3.0.0(...)", 0 if there was no answer.
    // Also stores the full version ("1.6.2.0") in atVersion.
    function readAtMajor(): number {
        atVersion = ""
        sendAtCmd("AT+GMR")
        let buffer = ""
        let start = input.runningTime()
        while ((input.runningTime() - start) < 2000) {
            buffer += serial.readString()
            if (buffer.includes("OK") || buffer.includes("ERROR")) break
            basic.pause(10)
        }
        log(buffer)
        let key = "AT version:"
        let pos = buffer.indexOf(key)
        if (pos < 0) return 0
        let rest = buffer.substr(pos + key.length)
        let paren = rest.indexOf("(")
        atVersion = paren > 0 ? rest.substr(0, paren) : rest.substr(0, 7)
        let major = parseInt(buffer.substr(pos + key.length, 2))
        if (isNaN(major)) major = 0
        note("firmware: AT " + major + (major == 1 ? ".x (no TLS)" : ""))
        return major
    }

    function drainReply(timeout: number) {
        let head = ""
        let tail = ""
        let start = input.runningTime()
        let last = start
        while ((input.runningTime() - start) < timeout) {
            let chunk = serial.readString()
            if (chunk.length == 0) {
                if ((input.runningTime() - last) > 500 && head.length > 0) break
                basic.pause(5)
                continue
            }
            last = input.runningTime()
            if (head.length < 120) head += chunk
            tail += chunk
            if (tail.includes("CLOSED")) break
            if (tail.length > 64) tail = tail.substr(tail.length - 16)
        }
        log(head)
    }

    // ---- AT firmware update (Grove UART WiFi V2 / ESP8285, NonOS AT 1.6 -> 1.7.6) ----
    // NonOS AT has one update path that needs no extra hardware: AT+CIUPDATE, which
    // downloads the new image from Espressif's server iot.espressif.cn over plain HTTP into
    // the other half of the 512+512 flash map and reboots into it. The images for 1 MB
    // flash (AT 1.6.2 ... 1.7.6) all ask the server with this key; it is public, it is in
    // the binaries Espressif publishes. On 2026-11-23 the server recommended v1.76.
    const AT_OTA_TOKEN = "6b2c91cd4a0498e4160e24438fdbc74bb9c42512"

    /**
     * Update the firmware of the Grove UART WiFi V2 (ESP8285, AT 1.6) to the
     * newest version Espressif's update server offers for it (AT 1.7.6).
     * Run "Setup Wifi" first; the network needs internet access.
     * Checks first that the module runs AT 1.6 or 1.7 and that the server has a
     * newer version, and changes nothing otherwise. Takes about a minute: do not
     * unplug the module or the Calliope mini meanwhile.
     * Shows a check mark if the module now runs the newest version, an X if not.
     */
    //% block="update WiFi module firmware"
    //% group="Connection"
    //% advanced=true
    //% weight=50
    export function updateFirmware() {
        acquire()
        startConnectAnim(true)
        let ok = runFirmwareUpdate()
        endConnectAnim(ok)
        release()
    }

    /**
     * The firmware (AT) version of the WiFi module, e.g. "1.6.2.0", as read by
     * "Setup Wifi" or "update WiFi module firmware". Empty if it is not known.
     */
    //% block="WiFi module firmware version"
    //% group="Connection"
    //% advanced=true
    //% weight=49
    export function firmwareVersion(): string {
        return atVersion
    }

    // Caller holds the UART lock. True if the module now runs the newest version the
    // server offers (also when it already did), false if nothing changed or it failed.
    function runFirmwareUpdate(): boolean {
        // -- check that an update is possible before touching the module --
        if (!isWifiConnected) {
            note("update: no WiFi, run Setup Wifi first")
            return false
        }
        clearSerialBuffer()
        atMajor = readAtMajor()
        let before = atVersion
        let current = versionNum(before)
        // Only NonOS AT 1.6 / 1.7: the versions whose AT+CIUPDATE talks to the server
        // with the key above. ESP-AT (2.x and later, e.g. the ESP32-C3) has its own,
        // different AT+CIUPDATE; older 1.x builds are known to fail the update.
        if (atMajor != 1 || current < 160) {
            note("update: only for AT 1.6 / 1.7, module has " + (before.length > 0 ? before : "unknown"))
            return false
        }
        let offered = readOfferedVersion()
        if (offered == 0) {
            note("update: update server not reachable")
            return false
        }
        note("update: server offers " + offered + ", module has " + current)
        if (offered <= current) {
            note("update: already up to date")
            return true
        }

        // -- update: the module downloads ~400 KB, then answers OK and reboots --
        clearSerialBuffer()
        sendAtCmd("AT+CIUPDATE")
        // NonOS reports progress as "+CIPUPDATE:<n>" (sic): 1 server found,
        // 2 connected, 3 got version, 4 downloading.
        let stage = 0
        let result = 0
        let tail = ""
        let start = input.runningTime()
        while ((input.runningTime() - start) < 180000) {
            let chunk = serial.readString()
            if (chunk.length == 0) { basic.pause(20); continue }
            tail += chunk
            for (let s = stage + 1; s <= 4; s++) {
                if (tail.includes("+CIPUPDATE:" + s)) stage = s
            }
            if (tail.includes("ERROR") || tail.includes("upgrade_failed")) { result = 2; break }
            // Only an OK after the server sent its version is the final answer.
            if (stage >= 3 && tail.includes("OK")) { result = 1; break }
            if (tail.length > 64) tail = tail.substr(tail.length - 24)
        }
        log(tail + (result == 0 ? " [TIMEOUT]" : ""))
        note("update: reached stage " + stage + (result == 1 ? ", download done" : ", FAILED"))
        // ERROR or timeout: the module keeps running the old image (it only switches
        // after a complete download), so the WiFi connection is still up.
        if (result != 1) return false

        // -- the module reboots into the new image; wait for it, then check --
        isWifiConnected = false
        waitAtResponse("ready", "None", "None", 20000)
        for (let i = 0; i < 5; i++) {
            sendAtCmd("AT")
            if (waitAtResponse("OK", "None", "None", 1000) == 1) break
        }
        atMajor = readAtMajor()
        let now = versionNum(atVersion)
        note("update: " + before + " -> " + (atVersion.length > 0 ? atVersion : "no answer"))

        // Join the network again, as setupWifi did.
        sendAtCmd("AT+CWMODE=1")
        waitAtResponse("OK", "ERROR", "None", 1000)
        sendAtCmd(`AT+CWJAP="${wifiSsid}","${wifiPasswd}"`)
        isWifiConnected = waitAtResponse("WIFI GOT IP", "ERROR", "FAIL", 20000) == 1
        note(isWifiConnected ? "wifi: connected to " + wifiSsid : "wifi: connect FAILED")

        return now > current
    }

    // Ask iot.espressif.cn which version it would send to the module (the same request
    // AT+CIUPDATE makes) and return it as a number, e.g. "v1.76" -> 176; 0 = no answer.
    // Caller holds the UART lock.
    function readOfferedVersion(): number {
        sendAtCmd("AT+CIPCLOSE")
        waitAtResponse("OK", "ERROR", "None", 1000)
        sendAtCmd("AT+CIPSTART=\"TCP\",\"iot.espressif.cn\",80")
        let r = waitAtResponse("OK", "ALREADY CONNECTED", "ERROR", 5000)
        if (r == 0 || r == 3) return 0

        // HTTP/1.0: the server closes the connection after the reply.
        let req =
            "GET /v1/device/rom/?is_format_simple=true HTTP/1.0\r\n" +
            "Host: iot.espressif.cn\r\n" +
            "Authorization: token " + AT_OTA_TOKEN + "\r\n"
        sendAtCmd("AT+CIPSEND=" + (req.length + 2))
        if (waitSendPrompt(2000) != 1) return 0
        sendAtCmd(req)

        // The reply is ~1.7 KB of JSON; the one field needed is near its end:
        // "recommended_rom_version": "v1.76". Read it as a stream and keep only a tail.
        let key = "rom_version\": \""
        let buffer = ""
        let head = ""
        let offered = 0
        let start = input.runningTime()
        let last = start
        while ((input.runningTime() - start) < 10000) {
            let chunk = serial.readString()
            if (chunk.length == 0) {
                if (offered > 0 && (input.runningTime() - last) > 500) break
                basic.pause(5)
                continue
            }
            last = input.runningTime()
            if (head.length < 120) head += chunk
            // The reply arrives in several "+IPD,<n>:" pieces; a header can fall in the
            // middle of the field, so remove the headers before searching.
            buffer = stripIpd(buffer + chunk)
            if (offered == 0) {
                let pos = buffer.indexOf(key)
                if (pos >= 0) {
                    let end = buffer.indexOf("\"", pos + key.length)
                    if (end > 0) offered = versionNum(buffer.substr(pos + key.length, end - pos - key.length))
                }
            }
            if (buffer.includes("CLOSED")) break
            // A tail of 60 keeps the key or a half-received "+IPD" header intact.
            if (buffer.length > 200) buffer = buffer.substr(buffer.length - 60)
        }
        log(head)
        return offered
    }

    // Remove complete "\r\n+IPD,<n>:" headers; leave a header that is not complete yet.
    function stripIpd(s: string): string {
        while (true) {
            let i = s.indexOf("+IPD,")
            if (i < 0) return s
            let colon = s.indexOf(":", i)
            if (colon < 0) return s
            let from = (i >= 2 && s.substr(i - 2, 2) == "\r\n") ? i - 2 : i
            s = s.substr(0, from) + s.substr(colon + 1)
        }
    }

    // First three digits of a version as a number: "1.6.2.0" -> 162, "v1.76" -> 176.
    // 0 if there are fewer than three digits.
    function versionNum(v: string): number {
        let n = 0
        let digits = 0
        for (let i = 0; i < v.length && digits < 3; i++) {
            let c = v.charCodeAt(i)
            if (c >= 48 && c <= 57) {
                n = n * 10 + (c - 48)
                digits++
            }
        }
        return digits == 3 ? n : 0
    }

    function clearSerialBuffer() {
        let t = input.runningTime()
        while (input.runningTime() - t < 200) {
            serial.readString()
            basic.pause(10)
        }
    }


    export function extractAioValue(json: string): string {
        let key = "\"value\":\""
        let start = json.indexOf(key)
        if (start < 0) return ""

        start += key.length
        let end = json.indexOf("\"", start)
        if (end < 0) return ""

        return json.substr(start, end - start)
    }


}
