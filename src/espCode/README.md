# ESP32 firmware setup

## Board and pins

The defaults in `config.example.py` target the classic ESP32-WROOM-32. The exact board is not known yet, so confirm the marking on your board before wiring. GPIO 34 and 35 are ADC1 inputs on the classic ESP32; other ESP32 variants can use different pins and MicroPython APIs.

| Part | ESP32 connection |
| --- | --- |
| PIR OUT | GPIO 27 |
| Outside LDR divider midpoint | GPIO 34 |
| Lamp-feedback LDR divider midpoint | GPIO 35 |
| White LED output | GPIO 25 through a 220 Ω resistor per LED |
| Optional active 3.3 V buzzer | GPIO 26 |
| Sensor and output grounds | GND (common) |

For each LDR, wire `3V3 -> LDR -> ADC midpoint -> 10 kΩ resistor -> GND`. Connect one midpoint to GPIO 34 and the other to GPIO 35. This orientation makes the ADC reading rise with light. `NIGHT_THRESHOLD` and `LED_WORKING_THRESHOLD` in `config.py` use 12-bit ADC values (0-4095) and must be calibrated for the actual sensors and placement.

Use a PIR module whose output does not exceed 3.3 V at GPIO 27. Use GPIO 25 only for low-current LEDs; put a separate 220 Ω resistor in series with each LED. Use a transistor/driver for a higher-power lamp. The buzzer output is intended for a low-current active 3.3 V buzzer/module; use a driver if its current exceeds the ESP32 GPIO rating.

## Firebase configuration

1. Create a Firebase project with Realtime Database and enable Email/Password in Authentication.
2. Create one Firebase Authentication user for the ESP32 and one user for the app. Use a dedicated device account; its password is stored on the ESP32 flash.
3. Copy `config.example.py` to `config.py`. Fill in the Wi-Fi network, Firebase Web API key, Realtime Database URL, device ID, and device account credentials. Do not commit `config.py` or share its password.
4. Copy the repository-root `.env.example` to `.env`. Fill in the same API key, database URL, and device ID. The app login form accepts an Authentication user's email/password at runtime. Expo public environment values are bundled into the app; never put passwords in `.env`.
5. Set Realtime Database rules to allow authenticated reads and allow writes to the device state only from the device user's UID. Replace `street-light-1` and `DEVICE_USER_UID` with your configured values:

```json
{
  "rules": {
    "devices": {
      "street-light-1": {
        ".read": "auth != null",
        ".write": "auth != null && auth.uid === 'DEVICE_USER_UID'"
      }
    }
  }
}
```

The app and device use `/devices/<device-id>/state`. The device publishes `pir`, `ldrOutside`, `ldrLamp`, `isNight`, `ledCommanded`, `ledOn`, `fault`, `buzzer`, and a server-generated `updatedAt` timestamp. The PIR reports a binary state only; it cannot report a person's position or distance. In hardware mode the app reflects the one PIR/output channel across the two visual poles.

Security note: the common MicroPython `requests` package encrypts HTTPS but currently uses `CERT_NONE` by default, so it does not verify that the server is Firebase. Keep this prototype on a trusted private network and use a dedicated Firebase device account. For deployment on untrusted networks, replace that client with one configured for `CERT_REQUIRED`, a trusted CA certificate, and a valid device clock.

## Flash and upload once

1. Install the MicroPython firmware for your exact ESP32 board once. A `.py` file is not firmware for the Arduino/ESP-IDF runtime.
2. Connect the board over USB and install the MicroPython `requests` package once from its REPL: `import mip; mip.install("requests")`.
3. Copy `main.py`, `wifi.py`, `firebase_client.py`, and your local `config.py` to the board's filesystem root using Thonny or `mpremote`. `main.py` is MicroPython's boot entry point and starts automatically on every power-up.
4. Start Expo with `npx expo start` after creating `.env`, then sign in with the app Firebase user and choose **Afficher les données ESP32** after a device snapshot arrives.

The code remains stored after USB is removed, but the board still needs power. Use a suitable USB power supply or a regulated 5 V source. The controller keeps its local PIR/LDR lighting behavior while Wi-Fi is unavailable and retries the connection; Firebase publishing resumes when the network is available. If the board is moved to another Wi-Fi network, update `config.py` on the device.
