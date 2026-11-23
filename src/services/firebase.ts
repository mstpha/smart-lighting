export type DeviceState = {
  pir: boolean;
  ldrOutside: number;
  ldrLamp: number;
  isNight: boolean;
  ledCommanded: boolean;
  ledOn: boolean;
  fault: boolean;
  buzzer: boolean;
  updatedAt?: number;
};

export type FirebaseSession = {
  idToken: string;
  refreshToken: string;
  expiresAt: number;
  email: string;
};

const API_KEY = process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '';
const DATABASE_URL = (process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL ?? '').replace(/\/$/, '');
const DEVICE_ID = process.env.EXPO_PUBLIC_FIREBASE_DEVICE_ID ?? 'street-light-1';

export function isFirebaseConfigured() {
  return Boolean(API_KEY && DATABASE_URL.startsWith('https://'));
}

function requireFirebaseConfig() {
  if (!isFirebaseConfigured()) {
    throw new Error('Configure Firebase in the root .env file, then restart Expo.');
  }
}

async function readJson(response: Response) {
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body?.error?.message ?? `Firebase request failed (${response.status}).`);
  }
  return body;
}

export async function signIn(email: string, password: string): Promise<FirebaseSession> {
  requireFirebaseConfig();
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const result = await readJson(response);
  return {
    idToken: result.idToken,
    refreshToken: result.refreshToken,
    expiresAt: Date.now() + Number(result.expiresIn) * 1000,
    email: result.email,
  };
}

async function refreshSession(session: FirebaseSession): Promise<FirebaseSession> {
  const response = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
      }).toString(),
    },
  );
  const result = await readJson(response);
  return {
    idToken: result.id_token,
    refreshToken: result.refresh_token,
    expiresAt: Date.now() + Number(result.expires_in) * 1000,
    email: session.email,
  };
}

export async function readDeviceState(session: FirebaseSession) {
  requireFirebaseConfig();
  let currentSession = session;
  if (currentSession.expiresAt - Date.now() < 60_000) {
    currentSession = await refreshSession(currentSession);
  }

  const url = `${DATABASE_URL}/devices/${encodeURIComponent(DEVICE_ID)}/state.json?auth=${encodeURIComponent(currentSession.idToken)}`;
  let response = await fetch(url);
  if (response.status === 401) {
    currentSession = await refreshSession(currentSession);
    response = await fetch(
      `${DATABASE_URL}/devices/${encodeURIComponent(DEVICE_ID)}/state.json?auth=${encodeURIComponent(currentSession.idToken)}`,
    );
  }
  const state = await readJson(response) as DeviceState | null;
  return { session: currentSession, state };
}
