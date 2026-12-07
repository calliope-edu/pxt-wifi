// ESP flash bridge: turns the Calliope mini 3 into a USB-serial adapter for the
// Grove UART WiFi V2 (ESP8285) on the Grove connector A1 (C17 = TX to the module,
// C16 = RX from the module), so esptool on the PC can talk to the module's ROM
// bootloader through the Calliope's USB port.
//
// Bytes are passed through unchanged in both directions (Buffers, not strings:
// esptool's SLIP frames contain 0x00 and bytes > 0x7F).
//
//   USB (PC)  --extra-serial (USB_TX/USB_RX)-->  Calliope  --serial (C17/C16)-->  ESP8285
//
// The baud rate is fixed on both sides; run esptool with the same --baud.

const BAUD = 115200
const MODULE_TX = SerialPin.C17
const MODULE_RX = SerialPin.C16

// Built-in UART: the module. The largest buffers the API allows (uint8):
// 254 bytes last ~22 ms at 115200 baud.
serial.redirect(MODULE_TX, MODULE_RX, BaudRate.BaudRate115200)
serial.setRxBufferSize(254)
serial.setTxBufferSize(254)

// Second UART (extra-serial): the PC, on the USB pins.
extraserial.redirect(ExtraSerialPin.USB_TX, ExtraSerialPin.USB_RX, ExtraBaudRate.BaudRate115200)
extraserial.setRxBufferSize(254)
extraserial.setTxBufferSize(254)

// "B" for bridge: the Calliope is ready, esptool can be started.
basic.showString("B")

// Module -> PC. readBuffer(0) returns at once with whatever has arrived (maybe
// nothing); writeBuffer waits until the bytes fit into the TX buffer, while the other
// direction keeps running in its own fiber.
control.inBackground(function () {
    while (true) {
        let b = serial.readBuffer(0)
        if (b.length > 0) extraserial.writeBuffer(b)
        else basic.pause(1)
    }
})

// PC -> module.
while (true) {
    let b = extraserial.readBuffer(0)
    if (b.length > 0) serial.writeBuffer(b)
    else basic.pause(1)
}
