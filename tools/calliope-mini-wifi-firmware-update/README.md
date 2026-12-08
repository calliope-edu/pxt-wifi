# Calliope mini firmware update (sample)

MakeCode sample for the Calliope mini with a block that updates the firmware of the
**Calliope mini WiFi module** (ESP-AT) over the air, to a version chosen from a dropdown.

```
update WiFi module firmware to [server's recommended version ▾] (+) connect to WiFi [SSID] password [Password]
                                v4.2.0.0
                                v4.1.1.0
                                v4.1.0.0
                                v3.3.0.0
```

While the update runs, the display shows an arrow moving down into a bar. At the end it
shows a check mark if the module runs the chosen version (also when it already did), or an
X if not. A second block, `WiFi module firmware version`, reads the current version, and
`on WiFi update debug message` passes on the AT traffic for troubleshooting (write it to a
second UART, e.g. with the extra-serial extension: the built-in serial is connected to the
module).

With a WiFi name (the block's `+`), the update block connects to the WiFi first, updates,
and connects again after the module's restart. Both blocks are locked against each other:
a call while another one runs is ignored (`firmware version` then returns an empty string),
so no extra "busy" handling is needed in the program.

## How it works

- The module downloads the firmware itself with `AT+CIUPDATE` from Espressif's update server
  `iot.espressif.cn` and restarts into it. The Calliope mini only sends the AT commands.
- A fixed version (e.g. v4.1.1.0) is sent as `AT+CIUPDATE=1,"v4.1.1.0"`, so the module
  downloads exactly that one. Before that, the block reads the current version with
  `AT+GMR` and skips the update if the module already runs it (check mark, nothing changed).
- "server's recommended version" always updates: `AT+CIUPDATE=1` without a version, and the
  module installs whatever the server recommends, even if it already runs it.
- After the restart the block reads the version again to check the result: a fixed version
  has to match, for the recommended version any answer counts.
- The module sends its own server key (built into Espressif's official firmware). With the
  key of the official Calliope mini WiFi Module firmware the server offers v2.2.0.0 ... v4.2.0.0
  (checked 2026-12-07). The dropdown starts at v3.3.0.0, because older versions only run on
  chip revisions up to v0.4.

## Use

1. Enter your WiFi name and password (`SSID`, `WIFI_PASSWORD`) in `main.ts`.
2. Buttons **A+B** connect to the WiFi, run the update and connect again afterwards.
3. Button **A** shows the firmware version (nothing while an update runs, or if the module
   does not answer).

Notes:

- The module has to be on Grove **A1** (C17/C16, 115200 baud). The blocks switch the serial
  port there themselves, so `WiFi module firmware version` also works without "Setup Wifi".
  The update itself needs the WiFi connection and shows an X without it.
- Only for modules with Espressif's official ESP-AT firmware. A self-compiled firmware has a
  different (or no) server key and cannot use the update server.
- The update takes one to three minutes. Do not unplug the module or the Calliope mini.
  If it fails (X), the module keeps running its old firmware.
- Choosing an older version than the current one is a downgrade. Espressif advises against
  downgrades; test the module afterwards.
- Do not run blocks of the WiFi extension while the update runs: they talk to the module over
  the same serial connection, and the lock only covers this sample's blocks.

## Build

In the browser: create a new project in MakeCode for Calliope mini, add the extension
`github:calliope-edu/pxt-wifi#v0.4.2`, switch to JavaScript, add a file with `+` (MakeCode
names it `custom.ts`) and paste `firmware-update.ts` into it, paste `main.ts`, then switch
back to Blocks. Projects imported from this folder open in JavaScript only, because the folder
has no `main.blocks` (MakeCode creates it when you switch to Blocks).

From the command line:

```
npm install
echo '{ "targetdir": "pxt-calliopemini" }' > node_modules/pxtcli.json
pxt install
pxt deploy        # or: pxt build, then copy built/binary.hex to MINI
```
