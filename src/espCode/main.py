import _thread
import time

from machine import ADC, Pin

import config
from firebase_client import FirebaseClient
from wifi import connecter_wifi


pir = Pin(config.PIR_PIN, Pin.IN)
led = Pin(config.LED_PIN, Pin.OUT)
buzzer = Pin(config.BUZZER_PIN, Pin.OUT)
ldr_outside = ADC(Pin(config.LDR_OUTSIDE_PIN))
ldr_lamp = ADC(Pin(config.LDR_LAMP_PIN))

for sensor in (ldr_outside, ldr_lamp):
    sensor.atten(ADC.ATTN_11DB)
    sensor.width(ADC.WIDTH_12BIT)

firebase = FirebaseClient(config)
wlan = None
last_motion = time.ticks_add(time.ticks_ms(), -config.PIR_HOLD_MS)
last_wifi_attempt = time.ticks_add(time.ticks_ms(), -15000)
latest_values = None

print("Smart lighting controller started")


def publish_loop():
    last_sent = None
    last_publish = time.ticks_ms()
    last_attempt = time.ticks_add(time.ticks_ms(), -config.PUBLISH_INTERVAL_MS)

    while True:
        current_wlan = wlan
        values = latest_values
        now = time.ticks_ms()
        if current_wlan is not None and current_wlan.isconnected() and values is not None:
            changed = values != last_sent
            heartbeat_due = time.ticks_diff(now, last_publish) >= config.PUBLISH_INTERVAL_MS
            retry_due = time.ticks_diff(now, last_attempt) >= config.PUBLISH_INTERVAL_MS
            if (changed or heartbeat_due) and retry_due:
                last_attempt = now
                try:
                    firebase.publish(values)
                    last_sent = values.copy()
                    last_publish = time.ticks_ms()
                    print("Published:", values)
                except Exception as error:
                    print("Cloud publish failed:", error)
        time.sleep_ms(250)


_thread.start_new_thread(publish_loop, ())

while True:
    if (wlan is None or not wlan.isconnected()) and time.ticks_diff(
        time.ticks_ms(), last_wifi_attempt
    ) >= 15000:
        last_wifi_attempt = time.ticks_ms()
        try:
            if wlan is not None:
                wlan.disconnect()
            wlan = connecter_wifi()
        except Exception as error:
            print("Wi-Fi unavailable:", error)

    try:
        outside_value = ldr_outside.read()
        lamp_value = ldr_lamp.read()
        motion = bool(pir.value())
        if motion:
            last_motion = time.ticks_ms()

        is_night = outside_value < config.NIGHT_THRESHOLD
        within_hold = time.ticks_diff(time.ticks_ms(), last_motion) < config.PIR_HOLD_MS
        led_commanded = is_night and within_hold
        led.value(1 if led_commanded else 0)

        time.sleep_ms(100)
        lamp_value = ldr_lamp.read()
        fault = led_commanded and lamp_value < config.LED_WORKING_THRESHOLD
        buzzer.value(1 if fault else 0)

        values = {
            "pir": motion,
            "ldrOutside": outside_value,
            "ldrLamp": lamp_value,
            "isNight": is_night,
            "ledCommanded": led_commanded,
            "ledOn": led_commanded and not fault,
            "fault": fault,
            "buzzer": fault,
        }
        latest_values = values
    except Exception as error:
        print("Sensor loop error:", error)

    time.sleep_ms(100)
