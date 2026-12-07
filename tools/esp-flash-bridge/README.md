# ESP flash bridge (Calliope mini 3 → Grove UART WiFi V2)

Turns the Calliope mini 3 into a USB-serial adapter for the Grove UART WiFi V2 (ESP8285),
so `esptool` on the PC can read and write the module's flash through the Calliope. Built
for moving the module from NonOS AT 1.6 to ESP-AT 2.3 (`ESP8266_1MB`, AT UART on GPIO1/GPIO3).

Status: link through the bridge verified with `flash-id` (2026-11-23); read, write and boot
not yet tested.

## Why this works

The ESP8266/8285 ROM bootloader talks on UART0 = GPIO1 (TX) / GPIO3 (RX), and those are the
pins that go to the Grove connector. The only thing the Calliope can't do is start the
bootloader, because GPIO0 isn't on the Grove connector. That part is the module's **BOOT**
button.

## Steps

The module is on Grove connector **A1** (C17/C16). The Calliope shows up on the PC as a
serial port, e.g. `/dev/ttyACM0`. Examples use esptool v5 syntax (tested with v5.1.0); for v4
write `esptool.py`, `no_reset`, `flash_id`, `read_flash`, `write_flash`.

1. **Flash the bridge** onto the Calliope: build this folder (Calliope target, hw `v3`) and
   copy the `.hex` to the MINI drive. From the command line (target pinned in `package.json`;
   `pxtcli.json` tells the `pxt` CLI where the target is, without `pxt target` pulling the latest):
   ```
   npm install
   echo '{ "targetdir": "pxt-calliopemini" }' > node_modules/pxtcli.json
   pxt install
   pxt deploy        # or: pxt build, then copy built/binary.hex
   ```
   `v3` must stay in `pxt.json`: without it pxt also builds the mini 1/2 variants, which lack
   the `MICROBIT_ID_IO_A1_RX/TX` pins extra-serial uses ("cannot determine value of ..."). The display shows **B** when the bridge is running.
2. **Start the module's bootloader:** hold **BOOT**, press and release **RESET**, release
   **BOOT**. Repeat this before every esptool command below: with `--before no-reset`, esptool
   cannot reset the module itself.
3. **Check the link** (reads only):
   ```
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset flash-id
   ```
   Should report an ESP8285 with 1 MB flash. Result on our module (2026-11-23):
   `Chip type: ESP8285N08`, `Detected flash size: 1MB`, flash manufacturer 0x51, device 0x4014.
4. **Back up the stock firmware twice and compare.** The backup is the way back to AT 1.6,
   and two identical reads show the bridge passes the bytes through without losing any.
   Reading 1 MB at 115200 baud takes about 1.5 to 2 minutes.
   ```
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset read-flash 0 0x100000 grove-v2-stock-a.bin
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset read-flash 0 0x100000 grove-v2-stock-b.bin
   md5sum grove-v2-stock-*.bin
   ```
   **Do not go on if the two checksums differ.**
5. **Write ESP-AT 2.3:** the factory image of the `ESP8266_1MB` build, with the Grove
   factory_param row (TX 1, RX 3, no CTS/RTS). The ESP8285 needs DOUT flash mode.
   ```
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset write-flash --flash-mode dout --flash-size 1MB 0x0 factory_ESP8266_1MB.bin
   ```
   esptool checks every write against a hash ("Hash of data verified").
   The image is built from esp-at tag `v2.3.0.0_esp8266` with the Grove row in
   `factory_param_data.csv`; see `docs/claude-esp8285-at-upgrade.md` in the extension repo
   for how to rebuild it. Output: `esp-at-esp8266/build/factory/factory_ESP8266_1MB.bin`.
6. **Boot the new firmware:** press **RESET** on the module. The bridge stays running, so the
   PC can talk AT to the module right away:
   `screen /dev/ttyACM0 115200`, then type `AT` and `AT+GMR` (each line has to end with CR+LF).

**Back to AT 1.6:** step 2, then `write-flash --flash-mode dout --flash-size 1MB 0x0 grove-v2-stock-a.bin`.

## Notes

- The bridge passes Buffers, not strings: esptool's SLIP frames contain 0x00 and bytes
  above 0x7F, which strings would corrupt.
- Both UARTs run at a fixed 115200 baud. A different `-b` makes esptool switch the module's
  baud while the bridge stays at 115200, so keep `-b 115200`.
- If a write fails partway, the module won't boot, but the ROM bootloader is in ROM and
  can't be erased. Step 2 still works, so write the backup or the new image again.
