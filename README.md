# pxt-wifi

A MakeCode extension for the **Calliope mini** that drives the **Calliope WiFi Module** (ESP AT-firmware based). Supports exchanging data with **ThingSpeak**, **IFTTT**, and **Adafruit IO**, as well as sending raw TCP/UDP messages.

## Hardware

- [Calliope mini](https://calliope.cc/)
- [Grove - UART WiFi V2](https://wiki.seeedstudio.com/Grove-UART_Wifi_V2/)

Default wiring:

| Module | Calliope mini pin |
|--------|-------------------|
| TX     | C16               |
| RX     | C17               |

## Blocks

### Setup WiFi

Connect to a WiFi network. Call this once at startup.

```blocks
WiFi.setupWifi("MySSID", "MyPassword")
```

TX/RX pins default to C17/C16; expand the block to change them. While connecting the
LEDs show an animation, followed by a checkmark (connected) or an X (failed).

### Check connection

```blocks
if (WiFi.wifiOK()) {
    basic.showString("OK")
}
```

### Send to ThingSpeak

```blocks
WiFi.sendToThingSpeak("YOUR_WRITE_API_KEY", 23.5)
```

### Send to IFTTT

```blocks
WiFi.sendToIFTTT("my_event", "YOUR_KEY", "Hello", "Calliope", "mini")
```

### Adafruit IO – setup

Run after "Setup Wifi": the block checks the username and AIO Key with Adafruit IO.

```blocks
WiFi.setupAdafruitIO("username", "YOUR_AIO_KEY")
if (WiFi.adafruitIOOK()) {
    basic.showIcon(IconNames.Yes)
}
```

### Adafruit IO – POST a value

The value can be a number or a text.

```blocks
WiFi.adafruitIOPost(42, "feed-name")
```

### Adafruit IO – GET the latest value

Returns a number if the feed's value is a number, otherwise the text (0 if nothing could be read).

```typescript
let val = WiFi.adafruitIOGetValue("feed-name")
basic.showNumber(val)
```

### Send to Thingsboard

"connect to thingsboard server" sets the server and checks that it can be reached: the
display fills up row by row while it connects and ends with a check mark (or an X).
"Thingsboard connected?" tells you whether that worked (and later, whether the last send went through).
Put `https://` in front of the server address for an encrypted connection. The port is hidden
behind the plus; without it the default is used (443 for https, 80 otherwise).

```blocks
WiFi.setThingsboardServer("https://thingsboard.umwelt-campus.de")
if (WiFi.thingsboardConnected()) {
    WiFi.sendToThingsboard("YOUR_DEVICE_TOKEN", 23.5, 60)
}
```

Encryption (https) needs a WiFi module with ESP-AT firmware (version 2 or newer, e.g. the
Calliope WiFi module with ESP32-C3, or a Grove UART WiFi V2 flashed with ESP-AT 2.3).
Modules with AT firmware 1.x (e.g. 1.6, as shipped on the Grove UART WiFi V2) cannot talk to
current https servers; for them the block sends the same
request via plain http (port 80) instead. The server's certificate is not checked.

### Send a raw TCP / UDP message

```blocks
WiFi.sendMessage(MessageType.TCP, "192.168.1.10", 1234, "hello")
```

## License

MIT

## Supported targets

* [Calliope mini](https://calliope.cc/) (`calliope`)
