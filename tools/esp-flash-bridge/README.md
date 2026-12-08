# ESP flash bridge

MakeCode program that turns the **Calliope mini 3** into a USB-serial bridge for the
**Seeed Grove UART WiFi V2** (ESP8285), so `esptool` on the PC can read and write the
module's firmware. No extra USB-serial adapter needed.

```
PC (USB, 115200) <-> Calliope mini 3 <-> Grove A1 (C17 TX / C16 RX, 115200) <-> ESP8285
```

Full user guide (downloads, backup, flashing): https://docs.calliope.cc/en/tech/tools/seeed-wifi-modul/

## Build

In the browser: import this folder into MakeCode for Calliope mini (hardware: mini 3) and download.

From the command line:

```
npm install
echo '{ "targetdir": "pxt-calliopemini" }' > node_modules/pxtcli.json
pxt install
pxt deploy        # or: pxt build, then copy built/binary.hex to MINI
```

- The target is pinned in `package.json`. `pxtcli.json` tells the `pxt` CLI where it is;
  `pxt target calliopemini` would do the same but installs the latest target version.
- `v3` must stay in `pxt.json`. Without it pxt also builds the mini 1/2 variants, which lack the
  A1 pins `extra-serial` uses (`cannot determine value of A1_RX = ...`).
- Bluetooth is turned off in `pxt.json` (`yotta` config) so it cannot delay the UART interrupts.

## Use

1. Flash the bridge. The display shows **B** when it is running.
2. Plug the module into Grove **A1**.
3. Before every esptool command: hold **BOOT** on the module, press and release **RESET**,
   release **BOOT**.
4. Run esptool with the bridge flags:
   ```
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset --no-stub flash-id
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset read-flash 0 0x100000 backup.bin
   esptool --chip esp8266 -p /dev/ttyACM0 -b 115200 --before no-reset --after no-reset write-flash --flash-mode dout --flash-size 1MB 0x0 firmware.bin
   ```
5. Press only **RESET** to boot the module. The bridge keeps running, so you can talk AT to it:
   `python3 -m serial.tools.miniterm --eol CRLF /dev/ttyACM0 115200`, then `AT+GMR`.

## Notes

- **Always `-b 115200`.** Both sides of the bridge run at a fixed 115200 baud; a baud change
  by esptool breaks the link.
- **`--before no-reset`** is required: esptool's DTR/RTS reset does not reach the module.
- **`--no-stub`** only for `flash-id`. `read-flash` needs the stub, and `write-flash` only
  checks the written data ("Hash of data verified") with the stub.
- **Browser tools** (esptool-js) do not work reliably through the bridge; use the esptool CLI.
- The bridge passes Buffers, not strings: esptool's SLIP frames contain 0x00 and bytes above
  0x7F, which strings would corrupt.
- **Backups contain the WiFi credentials** stored in the module (NonOS AT saves them at
  0xFD000/0xFE000). Do not share them.
- A failed write is not fatal: the bootloader is in ROM, so step 3 still works and the image
  can be written again.
