input.onButtonPressed(Button.A, function () {
    basic.showString(wifiUpdate.firmwareVersion())
})
input.onButtonPressed(Button.AB, function () {
    wifiUpdate.updateFirmware(WiFiFirmware.Recommended, SSID, WIFI_PASSWORD)
})
let WIFI_PASSWORD = ""
let SSID = ""
SSID = "SSID"
WIFI_PASSWORD = "Password"
