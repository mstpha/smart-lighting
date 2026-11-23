# Copy this file to config.py on the ESP32 and fill in your own values.
# These credentials are excluded from Git by the project .gitignore.
WIFI_SSID = "YOUR_WIFI_NAME"
WIFI_PASSWORD = "YOUR_WIFI_PASSWORD"

FIREBASE_API_KEY = "YOUR_FIREBASE_WEB_API_KEY"
FIREBASE_DATABASE_URL = "https://YOUR_PROJECT-default-rtdb.firebaseio.com"
FIREBASE_DEVICE_ID = "street-light-1"
FIREBASE_DEVICE_EMAIL = "esp32-device@example.com"
FIREBASE_DEVICE_PASSWORD = "YOUR_DEVICE_USER_PASSWORD"

# Classic ESP32-WROOM-32 pins. Confirm the board model before wiring.
PIR_PIN = 27
LDR_OUTSIDE_PIN = 34
LDR_LAMP_PIN = 35
LED_PIN = 25
BUZZER_PIN = 26

# ADC values are 0-4095. Calibrate these after reading your LDR values.
NIGHT_THRESHOLD = 1400
LED_WORKING_THRESHOLD = 900
PIR_HOLD_MS = 2500
PUBLISH_INTERVAL_MS = 5000
