import json
import time

import requests


class FirebaseClient:
    def __init__(self, config):
        self.api_key = config.FIREBASE_API_KEY
        self.database_url = config.FIREBASE_DATABASE_URL.rstrip("/")
        self.device_id = config.FIREBASE_DEVICE_ID
        self.email = config.FIREBASE_DEVICE_EMAIL
        self.password = config.FIREBASE_DEVICE_PASSWORD
        self.id_token = None
        self.token_expires_at = 0

    def _sign_in(self):
        url = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={}".format(
            self.api_key
        )
        payload = {
            "email": self.email,
            "password": self.password,
            "returnSecureToken": True,
        }
        response = requests.post(
            url,
            data=json.dumps(payload),
            headers={"Content-Type": "application/json"},
            timeout=5,
        )
        try:
            if response.status_code != 200:
                raise RuntimeError("Firebase sign-in failed: {}".format(response.text))
            result = response.json()
        finally:
            response.close()

        self.id_token = result["idToken"]
        lifetime = int(result.get("expiresIn", 3600))
        self.token_expires_at = time.ticks_add(
            time.ticks_ms(), max(60, lifetime - 120) * 1000
        )

    def publish(self, state):
        if self.id_token is None or time.ticks_diff(
            self.token_expires_at, time.ticks_ms()
        ) <= 0:
            self._sign_in()

        url = "{}/devices/{}/state.json?auth={}".format(
            self.database_url, self.device_id, self.id_token
        )
        payload = dict(state)
        payload["updatedAt"] = {".sv": "timestamp"}
        response = requests.put(
            url,
            data=json.dumps(payload),
            headers={"Content-Type": "application/json"},
            timeout=5,
        )
        try:
            if response.status_code == 401:
                self._sign_in()
                url = "{}/devices/{}/state.json?auth={}".format(
                    self.database_url, self.device_id, self.id_token
                )
                response.close()
                response = requests.put(
                    url,
                    data=json.dumps(payload),
                    headers={"Content-Type": "application/json"},
                    timeout=5,
                )
            if response.status_code not in (200, 204):
                raise RuntimeError("Firebase write failed: {}".format(response.text))
        finally:
            response.close()
