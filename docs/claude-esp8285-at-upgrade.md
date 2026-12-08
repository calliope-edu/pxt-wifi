# AT firmware upgrade for the Grove UART WiFi V2 (ESP8285, NonOS AT 1.6)

Task: duplicate wifi.ts and add a function that upgrades the Grove module's AT firmware from
1.6. First check whether such an upgrade is possible at all.

## 2026-11-23 — Feasibility check (in progress)

**Notes**
- Background research: `../pxt-calliope-iot/docs/research-esp8285-at1.md` §7 (flashing).
  - Grove V2 = ESP8285, 1 MB flash, most likely Espressif NonOS AT 1.6.0/1.6.2 (512+512 map).
  - Only the Grove connector (TX/RX/VCC/GND) goes to the Calliope; GPIO0/boot is a button on the
    module. So serial-bootloader flashing (esptool) through the Calliope is not possible without
    someone pressing the boot button, and ESP-AT 2.x (`ESP8266_1MB`, no OTA) needs a USB-serial
    adapter. Not a path for a block.
  - The only path that needs no extra hardware: `AT+CIUPDATE`, NonOS cloud OTA from
    `iot.espressif.cn` (plain HTTP, port 80). That requires the 512+512 (boot + user1/user2) layout.
- String scan of Espressif's official 1 MB images (scratchpad, from github.com/espressif/
  ESP8266_NONOS_SDK `bin/at/512+512/user1.1024.new.2.bin`, tag v2.2.1 = AT 1.6.2, master = 1.7.6):
  - Both send `GET /v1/device/rom/?is_format_simple=true` with
    `Authorization: token 6b2c91cd4a0498e4160e24438fdbc74bb9c42512` to iot.espressif.cn, then
    `GET /v1/device/rom/?action=download_rom&version=<v>&filename=user1.bin|user2.bin`.
  - Same token in 1.6.2 and 1.7.6, so a 1.6.2 module asks for the same product as 1.7.6.
  - 1.6.2 parses `rom_version"`, 1.7.6 parses `recommended_rom_version"` from the reply.
  - Progress lines: `+CIPUPDATE:1` (server found), `:2` (connected), `:3` (got version),
    `:4` (start/upgrading); then `OK` and a reboot, or `ERROR`. Note the NonOS typo
    "CIPUPDATE", not "CIUPDATE".
- Open: is the server still up, and which version does it offer for this token? The curl probe
  was blocked by the permission harness and handed to the user.

## 2026-11-23 — Server probe result: upgrade 1.6.2 → 1.7.6 is offered

**Notes**
- User ran the probe (curl, plain HTTP, the module's own request). iot.espressif.cn answered
  `200`, nginx, 1573 B JSON: `productRoms` v0.23 … v1.76, `"recommended_rom_version": "v1.76"`.
  1.6.2 parses `rom_version": ` (matches inside `recommended_rom_version`), so it would fetch 1.7.6.
- 1.7.6 512+512 image vs 1.6.2 (string scan): adds `CIPRECVMODE` / `CIPRECVDATA` (passive
  receive) and `SYSMSG_CUR/_DEF`; TLS is still the old `libssl` (`ssl_tls1.c`, no mbedTLS/ECDHE).
  ⇒ the update does **not** make https to thingsboard.umwelt-campus.de possible.
- Not verified: the image download itself (`action=download_rom&version=v1.76&filename=user2.bin`),
  and whether Seeed's stock image keeps the 512+512 boot/user1/user2 layout and `AT+CIUPDATE`.
  A non-OTA or Seeed-custom build should answer ERROR, which the block treats as failure.
  First hardware run should be on a spare module.

## 2026-11-23 — `wifi-update.ts`: copy of wifi.ts + firmware update block

**Notes**
- `wifi-update.ts` = `wifi.ts` + `updateFirmware()` (advanced block "update WiFi module
  firmware", group Connection) + reporter `firmwareVersion()` ("WiFi module firmware version").
- Helpers: `runFirmwareUpdate`, `readOfferedVersion` (same GET as the module, streamed,
  `stripIpd` removes `+IPD,<n>:` headers that may split the field), `versionNum`
  ("1.6.2.0" → 162, "v1.76" → 176). `readAtMajor` also stores `atVersion`; `setupWifi` stores
  `wifiSsid` to rejoin after the reboot.
- Build: scratch project with `pxt.json` files `wifi.ts` → `wifi-update.ts`,
  `mkc build -c <mkc.json → makecode.calliope.cc>`: Build OK (hw v3).

**Decisions**
- Separate file, not in `pxt.json`: it defines the same `WiFi` namespace functions as wifi.ts, so
  both cannot be in one package. To use it, swap `wifi.ts` → `wifi-update.ts` in `files`.
- Pre-checks before `AT+CIUPDATE`, in order: WiFi connected; fresh `AT+GMR` is NonOS 1.x and
  ≥ 1.6 (ESP-AT has a different CIUPDATE; sigmdel reports 1.3.0 failing); server reachable and
  offers a newer version. Already up to date → ✓, no update.
- Success = `OK` after stage ≥ 3, then reboot (`ready`, 20 s), AT again, and AT+GMR shows a
  higher version than before. ERROR / `upgrade_failed` / 180 s timeout → ✗ (the old image keeps
  running). After the reboot it rejoins WiFi with the setupWifi credentials (`FAIL` also accepted
  as failure, NonOS style).
- Fill animation + ✓/✗ as for the other connect blocks.
- Rejected: flashing through the Calliope as a serial bridge (needs the boot button) and ESP-AT
  2.x (needs a USB-serial adapter, no OTA on 1 MB).

## 2026-11-23 — User: 1.7.6 not useful; target ESP-AT 2.3 (ESP8266_1MB) flashed over serial

**Notes**
- User's factory_param row for the Grove V2 (esp-at `release/v2.x_esp8266` layout:
  platform, module_name, description, magic, version, reserved, max_tx_power, reserved,
  start_channel, channel_num, country, baud, tx, rx, cts, rts, tx_ctrl, rx_ctrl):
  stock `ESP8266_1MB` = `…,CN,115200,15,13,3,1,5,-1`;
  Grove = `…,DE,115200,1,3,-1,-1,-1,-1` (AT on GPIO1/GPIO3 = the Grove connector, no flow
  control). Matches research §7 (stock 1MB build talks on swapped UART0 GPIO15/13).
  The row has a space before `78`; harmless if parsed with Python `int()`, but drop it.
- Local `../esp-at` is on `release/v5.0.0.0` (ESP32 family only); the ESP8266 build needs the
  `release/v2.x_esp8266` branch + ESP8266_RTOS_SDK toolchain.
- The pin change only decides where AT talks *after* flashing. Getting the image on still needs
  the ESP8266 ROM bootloader: GPIO0 low at reset = the module's boot button. The ROM bootloader
  also uses UART0 on GPIO1/3, i.e. the Grove pins, so the Calliope could act as the USB-serial
  bridge (untested). `ESP8266_1MB` has no OTA: later updates need the same serial route.
- 1.7.6 cloud update (`wifi-update.ts`) kept as written but not pursued further.

## 2026-11-23 — Decision: flash ESP-AT 2.3 with the Calliope as USB-serial bridge

**Decision** (user's choice from: Calliope bridge / USB-serial adapter / build image only /
1.6 cloud-OTA trick with an intermediate image): Calliope mini 3 as bridge, esptool on the PC,
module put into its ROM bootloader with its BOOT + RESET buttons.

**Notes**
- `tools/esp-flash-bridge/`: separate MakeCode project (core, v3, extra-serial v1.4.1).
  Built-in serial on C17/C16 = module; extra-serial on USB_TX/USB_RX = PC; both 115200, RX/TX
  buffers 254. Two loops (one in `control.inBackground`) move bytes with `readBuffer(0)` (async,
  returns what's there) → `writeBuffer`; `pause(1)` only when idle. Shows "B" when running.
  `mkc build -c <calliope mkc.json> --hw v3`: Build OK. Not tested on hardware.
- Buffers, not strings: SLIP frames contain 0x00 / >0x7F.
- Integrity check before writing: `read_flash` of the stock 1 MB twice through the bridge, compare
  md5 (also the backup for going back to 1.6). esptool verifies writes by hash itself.
- esptool must run with `--before no_reset --after no_reset -b 115200` (no DTR/RTS reset over
  the bridge; a baud change would desync the bridge). Flash mode DOUT, size 1MB.
- Still missing: the ESP-AT 2.3 `ESP8266_1MB` factory image with the Grove factory_param row
  (needs the `release/v2.x_esp8266` branch + ESP8266_RTOS_SDK toolchain; local esp-at is v5).

## 2026-11-23 — Bridge works: esptool reaches the ROM bootloader through the Calliope

**Notes**
- User ran `esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no_reset --after no_reset
  flash_id` (esptool v5.1.0) through the bridge: connected, stub flasher running,
  `Chip type: ESP8285N08`, 26 MHz crystal, MAC dc:4f:22:9b:a0:b8, flash manufacturer 0x51,
  device 0x4014, 1MB. So PC→module and module→PC both work at 115200, stub included.
- esptool v5 deprecates `no_reset` / `flash_id` etc. in favour of `no-reset` / `flash-id`;
  bridge README switched to v5 syntax.
- Next: the two `read-flash` backups + md5 compare (bulk-integrity test of the bridge).

## 2026-11-23 — Building ESP-AT v2.3.0.0_esp8266 (ESP8266_1MB + Grove row)

**Notes**
- Cloned esp-at tag `v2.3.0.0_esp8266` (795c42d) to `../esp-at-esp8266`. Module config
  `module_config/module_esp8266_1mb`: DOUT 80 MHz 1MB, custom partitions, console log on UART1
  (GPIO2, so it does not mix with AT on UART0), SDK = ESP8266_RTOS_SDK `release/v3.4` @ c965e03.
- The tag's CSV has the same 18 columns as the user's row; `build.py` picks the row by
  platform + module name from `build/module_info.json`, so the plan is to replace the
  `ESP8266_1MB` row in place (module name unchanged, description/country/pins changed).
- Plan: SDK + toolchain inside the checkout (`IDF_TOOLS_PATH` local) so `~/.espressif`
  (ESP-IDF 5.4) stays untouched; then `build.py build` → factory image.
- The step (CSV edit + module_info.json + RTOS SDK clone) was denied by the permission harness
  and handed to the user.

## 2026-11-23 — Bridge integrity verified; stock firmware identified

**Notes**
- Two `read-flash 0 0x100000` through the bridge: identical md5 `71e10e847432586bafe701d2c5517fdd`.
  The bridge passes 1 MB lossless (module → PC). Backup at `grove-v2-stock-a.bin` (repo root,
  untracked).
- Stock image (string scan / headers of the backup): `Bin version(Wroom 02):1.6.1` (Espressif
  NonOS AT 1.6.1, no Seeed string), `2nd boot version : 1.7`, header at 0x0 `e9 03 03 20` =
  DOUT, 1 MB, 40 MHz; user1 at 0x1000 (`ea` v2 image), user2 at 0x81000 empty ⇒ standard
  512+512 OTA layout, `+CIUPDATE` present. (So the 1.7.6 cloud path would also have applied.)
- The backup may contain the WiFi credentials: NonOS `AT+CWJAP` (as sent by setupWifi) is the
  `_DEF` variant and stores SSID/password in flash. Do not commit or share it.
- ESP-AT setup step (CSV row + module_info.json + RTOS SDK clone) still pending: not yet run.

## 2026-11-23 — ESP-AT 2.3 image for the Grove V2 built

**Notes**
- User ran the setup step (CSV row, `build/module_info.json` = ESP8266 / ESP8266_1MB / silence 0,
  RTOS SDK release/v3.4 @ c965e03 + submodules).
- Toolchain: `IDF_TOOLS_PATH=../esp-at-esp8266/.espressif ./install.sh` (env
  `rtos3.4_py3.12_env`), so `~/.espressif` (IDF 5.4) is untouched. To build again:
  `cd ../esp-at-esp8266 && export IDF_TOOLS_PATH=$PWD/.espressif && . esp-idf/export.sh && python build.py build`
- Gotcha: first build failed with "pkg_resources cannot be imported": install.sh pulled
  setuptools 84, which no longer ships `pkg_resources`. Fix: `pip install "setuptools<70"` in
  that env.
- Output: `../esp-at-esp8266/build/factory/factory_ESP8266_1MB.bin` (1 MB, full flash image).
  Checked: header `e9 03 03 2f` (DOUT, 1MB, 80 MHz); partition table at 0x8000 identical to
  `partition-table.bin` (the factory script's file list does not print it, but it is in);
  app at 0x20000 identical to `esp-at.bin` (`v2.3.0.0_esp8266-dirty`, dirty = CSV edit);
  factory_param at 0x19000 = magic fcfc, v3, tx power 78, uart_port 0, ch 1+13, "DE",
  115200, TX 1, RX 3, CTS/RTS/ctrl pins -1.
- Writing the full 1 MB image also overwrites the NonOS system params (incl. stored WiFi
  credentials) and the otadata (erased → boots `factory`).
