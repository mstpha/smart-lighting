import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Platform,
    Pressable, ScrollView,
    StyleSheet,
    Text,
    TextInput,
    useWindowDimensions,
    View,
} from 'react-native';
import { isFirebaseConfigured, readDeviceState, signIn } from '../services/firebase';

/* ------------------------------------------------------------------ *
 *  Smart street light – ESP32 simulator (mock data only)
 *  Works with Expo / react-native-web (mouse) and on device (touch/drag)
 * ------------------------------------------------------------------ */

const C = {
  night: '#0E1A2B', day: '#9CC9E8', road: '#1B2433', walk: '#26324A',
  amber: '#F5A623', teal: '#2BA597', red: '#D64545', ink: '#E8EEF7',
  steel: '#6B7A90', panel: '#14233A',
};

const DETECT_RADIUS = 100; // px around each PIR
const HOLD_MS = 2500;      // light stays on after last movement
const NIGHT_BELOW = 300;   // LDR (outside) threshold, 0–1023
const WORKING_ABOVE = 400; // LDR (lamp) threshold, 0–1023
const WEATHER = {
  Clear: { label: 'Clair', range: 1, daylight: 860, visibility: 'Bonne' },
  Cloudy: { label: 'Nuageux', range: 0.9, daylight: 590, visibility: 'Bonne' },
  Rain: { label: 'Pluie', range: 0.78, daylight: 500, visibility: 'Réduite' },
  Fog: { label: 'Brouillard', range: 0.62, daylight: 680, visibility: 'Faible' },
};

// Mock wiring table – what lives on the breadboard
const WIRES = [
  { color: '#F5A623', from: 'PIR OUT (voie partagée)', to: 'GPIO 27' },
  { color: '#3B82F6', from: 'LDR extérieur + 10 kΩ', to: 'GPIO 34' },
  { color: '#2BA597', from: 'LDR lampe + 10 kΩ', to: 'GPIO 35' },
  { color: '#E8EEF7', from: '1–2 LED + 220 Ω chacune', to: 'GPIO 25' },
  { color: '#D64545', from: 'Buzzer actif 3,3 V (option)', to: 'GPIO 26' },
];

export default function SmartStreetLight() {
  const { width } = useWindowDimensions();
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => setHasMounted(true), []);
  const W = Math.max(280, Math.min((hasMounted ? width : 304) - 24, 920));
  const H = 520;
  const poleXs = [W * 0.27, W * 0.73];
  const roadY = 410;
  const lampY = 60;
  const pirY = 270;
  const baseRadius = Math.min(DETECT_RADIUS, W * 0.22);

  const [isNight, setNight] = useState(true);
  const [ledBroken, setBroken] = useState(false);
  const [openPole, setOpenPole] = useState(null);
  const [weather, setWeather] = useState('Clear');
  const [ptr, setPtr] = useState(null);
  const [litPoles, setLitPoles] = useState([false, false]);
  const [traveler, setTraveler] = useState(null);
  const [tick, setTick] = useState(0);
  const [log, setLog] = useState([{ t: '00:00', m: 'Système démarré' }]);
  const [firebaseEmail, setFirebaseEmail] = useState('');
  const [firebasePassword, setFirebasePassword] = useState('');
  const [firebaseSession, setFirebaseSession] = useState(null);
  const [firebaseState, setFirebaseState] = useState(null);
  const [connectionMessage, setConnectionMessage] = useState('Mode simulation');
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [displayMode, setDisplayMode] = useState('simulation');

  const sceneRef = useRef(null);
  const sceneOrigin = useRef(null);
  const holdTimers = useRef([null, null]);
  const weatherSettings = WEATHER[weather];
  const radius = baseRadius * weatherSettings.range;

  const connectFirebase = async () => {
    setConnectionBusy(true);
    try {
      const session = await signIn(firebaseEmail.trim(), firebasePassword);
      setFirebaseSession(session);
      setConnectionMessage('Authentifié; recherche de l’ESP32…');
      setFirebasePassword('');
    } catch (error) {
      setConnectionMessage(error instanceof Error ? error.message : 'Connexion Firebase impossible.');
    } finally {
      setConnectionBusy(false);
    }
  };

  const disconnectFirebase = () => {
    setFirebaseSession(null);
    setFirebaseState(null);
    setDisplayMode('simulation');
    setConnectionMessage('Mode simulation');
  };

  useEffect(() => {
    if (!firebaseSession) return undefined;
    let active = true;
    let timeout;

    const pollDevice = async () => {
      try {
        const result = await readDeviceState(firebaseSession);
        if (!active) return;
        if (result.session !== firebaseSession) setFirebaseSession(result.session);
        setFirebaseState(result.state);
        const stale = result.state?.updatedAt && Date.now() - result.state.updatedAt > 15000;
        setConnectionMessage(
          stale
            ? 'ESP32 non actualisé depuis plus de 15 s; dernière mesure conservée.'
            : result.state ? 'Données ESP32 reçues' : 'En attente de la première donnée ESP32…',
        );
      } catch (error) {
        if (active) {
          setConnectionMessage(error instanceof Error ? error.message : 'Lecture Firebase impossible.');
        }
      }
      if (active) timeout = setTimeout(pollDevice, 1800);
    };

    pollDevice();
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [firebaseSession]);

  /* ---------- pointer tracking ---------- */
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = sceneRef.current;
    const move = (e) => {
      const r = node?.getBoundingClientRect?.();
      if (!r) return;
      const x = e.clientX - r.left, y = e.clientY - r.top;
      setPtr(x >= 0 && y >= 0 && x <= r.width && y <= r.height ? { x, y } : null);
    };
    document.addEventListener('mousemove', move);
    return () => document.removeEventListener('mousemove', move);
  }, []);

  useEffect(() => () => {
    holdTimers.current.forEach(clearTimeout);
  }, []);

  const measureScene = () => {
    if (Platform.OS === 'web') return;
    sceneRef.current?.measureInWindow((x, y) => {
      sceneOrigin.current = { x, y };
    });
  };

  const trackNativeTouch = (e) => {
    const touch = e.nativeEvent.changedTouches?.[0] || e.nativeEvent;
    const { pageX, pageY } = touch;
    const origin = sceneOrigin.current;
    if (origin) {
      setPtr({ x: pageX - origin.x, y: pageY - origin.y });
      return;
    }
    sceneRef.current?.measureInWindow((x, y) => {
      sceneOrigin.current = { x, y };
      setPtr({ x: pageX - x, y: pageY - y });
    });
  };
  const releaseNativeTouch = () => setPtr(null);

  /* ---------- moving traffic / pedestrian ---------- */
  useEffect(() => {
    if (!traveler) return undefined;
    const id = setInterval(() => {
      setTraveler((current) => {
        if (!current) return null;
        const x = current.x + W / 48;
        return x > W + 36 ? null : { ...current, x };
      });
    }, 40);
    return () => clearInterval(id);
  }, [traveler?.id, W]);

  const touchNear = poleXs.map((x) =>
    !!ptr && Math.hypot(ptr.x - x, ptr.y - pirY) <= radius
  );
  const travelerNear = poleXs.map((x) =>
    !!traveler && Math.abs(traveler.x - x) <= radius
  );
  const simulatedNearPoles = poleXs.map((_, i) => touchNear[i] || travelerNear[i]);
  const useHardware = displayMode === 'hardware' && !!firebaseState;
  const nearPoles = useHardware
    ? [firebaseState.pir, firebaseState.pir]
    : simulatedNearPoles;
  const sceneIsNight = useHardware ? firebaseState.isNight : isNight;

  /* ---------- PIR hold timers ---------- */
  useEffect(() => {
    nearPoles.forEach((near, i) => {
      if (near) {
        clearTimeout(holdTimers.current[i]);
        holdTimers.current[i] = null;
        setLitPoles((current) => current.map((lit, index) => index === i ? true : lit));
      } else if (litPoles[i] && !holdTimers.current[i]) {
        holdTimers.current[i] = setTimeout(() => {
          setLitPoles((current) => current.map((lit, index) => index === i ? false : lit));
          holdTimers.current[i] = null;
        }, HOLD_MS);
      }
    });
  }, [nearPoles[0], nearPoles[1], litPoles[0], litPoles[1]]);

  /* ---------- mock sensor values ---------- */
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1200);
    return () => clearInterval(id);
  }, []);
  const jitter = useMemo(() => Math.round((Math.sin(tick * 2.1) + 1) * 18), [tick]);

  const ledCommanded = useHardware
    ? [firebaseState.ledCommanded, firebaseState.ledCommanded]
    : litPoles.map((lit) => isNight && lit);
  const ldrOutside = useHardware
    ? firebaseState.ldrOutside
    : (isNight ? 120 : weatherSettings.daylight) + jitter;
  const ldrLamp = useHardware
    ? [firebaseState.ldrLamp, firebaseState.ldrLamp]
    : ledCommanded.map((commanded) => commanded && !ledBroken ? 760 + jitter : 70 + jitter);
  const faults = useHardware
    ? [firebaseState.fault, firebaseState.fault]
    : ledCommanded.map((commanded, i) => commanded && ldrLamp[i] < WORKING_ABOVE);
  const lightOn = useHardware
    ? [firebaseState.ledOn, firebaseState.ledOn]
    : ledCommanded.map((commanded) => commanded && !ledBroken);

  /* ---------- event log ---------- */
  const stamp = () => new Date().toLocaleTimeString('fr-FR', { hour12: false });
  const push = (m) => setLog((l) => [{ t: stamp(), m }, ...l].slice(0, 6));
  useEffect(() => {
    const night = useHardware ? firebaseState.isNight : isNight;
    push(night ? 'LDR extérieur : il fait nuit' : 'LDR extérieur : il fait jour');
  }, [isNight, useHardware, firebaseState?.isNight]);
  useEffect(() => { push(`Météo : ${weatherSettings.label} (portée PIR ${Math.round(weatherSettings.range * 100)} %)`); }, [weather]);
  useEffect(() => {
    nearPoles.forEach((near, i) => {
      if (near && (!useHardware || i === 0)) push('PIR : mouvement détecté');
    });
  }, [nearPoles[0], nearPoles[1], useHardware]);
  useEffect(() => {
    faults.forEach((fault, i) => {
      if (fault && (!useHardware || i === 0)) push('Défaut : LED commandée mais LDR lampe sombre');
    });
  }, [faults[0], faults[1], useHardware]);
  /* ---------- render ---------- */
  const sceneProps = Platform.OS === 'web'
    ? {}
    : {
      onTouchStart: trackNativeTouch,
      onTouchMove: trackNativeTouch,
      onTouchEnd: releaseNativeTouch,
      onTouchCancel: releaseNativeTouch,
    };

  return (
    <ScrollView style={s.page} contentContainerStyle={s.content} onScroll={measureScene}>
      <Text style={s.title}>Lampadaire intelligent</Text>
      <Text style={s.sub}>
        {useHardware
          ? 'Mode matériel : les mesures de l’ESP32 pilotent la scène.'
          : 'Mode simulation : touchez près d’un capteur PIR ou faites glisser un voyageur.'}
      </Text>

      <View style={[s.card, { width: W }]}>
        <Text style={s.h2}>Connexion ESP32</Text>
        {!firebaseSession ? (
          <>
            <TextInput
              value={firebaseEmail}
              onChangeText={setFirebaseEmail}
              placeholder="E-mail Firebase"
              placeholderTextColor={C.steel}
              autoCapitalize="none"
              keyboardType="email-address"
              style={s.input}
            />
            <TextInput
              value={firebasePassword}
              onChangeText={setFirebasePassword}
              placeholder="Mot de passe Firebase"
              placeholderTextColor={C.steel}
              autoCapitalize="none"
              secureTextEntry
              style={s.input}
            />
            <Btn
              label={connectionBusy ? 'Connexion…' : 'Se connecter'}
              onPress={connectFirebase}
              disabled={connectionBusy || !firebaseEmail || !firebasePassword}
            />
          </>
        ) : (
          <View style={s.row}>
            <Btn
              label={displayMode === 'hardware' ? 'Afficher la simulation' : 'Afficher les données ESP32'}
              tone={displayMode === 'hardware' ? 'ok' : undefined}
              onPress={() => setDisplayMode((mode) => mode === 'hardware' ? 'simulation' : 'hardware')}
              disabled={!firebaseState && displayMode !== 'hardware'}
            />
            <Btn label="Déconnexion" tone="warn" onPress={disconnectFirebase} />
          </View>
        )}
        <Text style={s.note}>{connectionMessage}</Text>
        {!isFirebaseConfigured() && (
          <Text style={s.note}>Configurez .env à partir de .env.example avec l’API key et l’URL Realtime Database, puis redémarrez Expo.</Text>
        )}
        {useHardware && (
          <Text style={s.note}>Le PIR est binaire. Les deux lampadaires dessinés reflètent la même voie physique; la portée affichée reste indicative.</Text>
        )}
      </View>

      {/* ============ SCENE ============ */}
      <View
        ref={sceneRef}
        onLayout={measureScene}
        {...sceneProps}
        style={[s.scene, { width: W, height: H, backgroundColor: sceneIsNight ? C.night : weather === 'Cloudy' || weather === 'Rain' ? '#73869A' : C.day }]}
      >
        {/* stars / sun */}
        {sceneIsNight
          ? [[40, 30], [120, 60], [W - 90, 40], [W - 180, 90], [70, 120], [W - 50, 140]].map(([x, y], i) => (
              <View key={i} style={[s.star, { left: x, top: y }]} />
            ))
          : <View style={[s.sun, { left: W - 110, top: 28 }]} />}

        {/* ground + road */}
        <View style={[s.walk, { top: roadY - 20, height: 30 }]} />
        <View style={[s.road, { top: roadY + 10, height: H - roadY - 10 }]} />
        {Array.from({ length: Math.floor(W / 70) }).map((_, i) => (
          <View key={i} style={[s.dash, { left: i * 70 + 14, top: roadY + 62 }]} />
        ))}

        {/* two independent lamp posts and PIR fields */}
        {poleXs.map((x, i) => (
          <React.Fragment key={i}>
            {[220, 160, 100].map((d, glowIndex) => (
              <View
                key={d}
                style={[s.glow, {
                  width: d * 1.5, height: d, borderRadius: d,
                  left: x - d * 0.75, top: lampY + 12,
                  opacity: lightOn[i] ? (0.08 + glowIndex * 0.06) * (weather === 'Fog' ? 0.55 : weather === 'Rain' ? 0.75 : 1) : 0,
                }]}
              />
            ))}
            <View style={[s.zone, {
              width: radius * 2, height: radius * 2,
              left: x - radius, top: pirY - radius,
              borderColor: nearPoles[i] ? C.teal : 'rgba(232,238,247,0.25)',
              backgroundColor: nearPoles[i] ? 'rgba(43,165,151,0.12)' : 'transparent',
            }]} />
            <View style={[s.pole, { left: x - 9, top: lampY + 8, height: roadY - lampY - 2, opacity: openPole === i ? 0.35 : 1 }]} />
            <View style={[s.arm, { left: x - 44, top: lampY - 6 }]} />
            <View style={[s.head, { left: x - 44, top: lampY - 2 }]}>
              {[0, 1].map((led) => (
                <View key={led} style={[s.led, lightOn[i] ? s.ledOn : ledBroken ? s.ledBroken : s.ledOff]} />
              ))}
            </View>
            <View style={[s.ldr, { left: x + 52, top: lampY + 4 }]} />
            <Text style={[s.tag, { left: x + 40, top: lampY + 22 }]}>LDR lampe</Text>
            <View style={[s.pir, { left: x - 17, top: pirY - 17, borderColor: nearPoles[i] ? C.teal : C.steel }]}>
              <View style={[s.pirLens, { backgroundColor: nearPoles[i] ? C.teal : '#9AA7BA' }]} />
            </View>
            <Text style={[s.tag, { left: x + 24, top: pirY - 8 }]}>{useHardware ? (i === 0 ? 'PIR partagé' : 'Voie commune') : `PIR ${i + 1}`}</Text>
            <View style={[s.buzzer, { left: x + 64, top: roadY - 52, backgroundColor: faults[i] ? C.red : '#3A4660' }]}>
              <Text style={s.buzzTxt}>{faults[i] ? '♪' : '·'}</Text>
            </View>
            {openPole === i && WIRES.map((wire, wireIndex) => (
              <View key={wire.to} style={[s.wire, {
                backgroundColor: wire.color, left: x - 6 + wireIndex * 3,
                top: lampY + 14, height: roadY - lampY - 14,
              }]} />
            ))}
            <Pressable
              onPress={() => setOpenPole((current) => current === i ? null : i)}
              style={[s.hatch, { left: x - 14, top: roadY - 30, borderColor: openPole === i ? C.amber : C.steel }]}
              accessibilityLabel={`${openPole === i ? 'Fermer' : 'Ouvrir'} la trappe du lampadaire ${i + 1}`}
            >
              <Text style={s.hatchTxt}>{openPole === i ? '×' : '⌁'}</Text>
            </Pressable>
          </React.Fragment>
        ))}

        {/* LDR outside */}
        <View style={[s.ldr, { left: 40, top: roadY - 60 }]} />
        <Text style={[s.tag, { left: 20, top: roadY - 40 }]}>LDR extérieur</Text>

        {/* pointer / moving traveler */}
        {ptr && (
          <View style={[s.touchDot, { left: ptr.x - 8, top: ptr.y - 8, borderColor: touchNear.some(Boolean) ? C.teal : C.ink }]} />
        )}
        {traveler && (
          <Text style={[s.traveler, {
            left: traveler.x - 12,
            top: traveler.type === 'car' ? roadY + 14 : roadY - 40,
            transform: [{ scaleX: -1 }],
          }]}>{traveler.type === 'car' ? '🚗' : '🚶'}</Text>
        )}

        {(weather === 'Fog' || weather === 'Rain') && (
          <View pointerEvents="none" style={[s.weatherVeil, { backgroundColor: weather === 'Fog' ? 'rgba(210,220,230,0.18)' : 'rgba(65,110,150,0.12)' }]} />
        )}
        {weather === 'Rain' && Array.from({ length: 18 }).map((_, i) => (
          <View key={i} pointerEvents="none" style={[s.raindrop, { left: (i * 47 + 19) % W, top: (i * 71 + 38) % (roadY - 30) }]} />
        ))}

        {/* state banner */}
        <View style={[s.banner, { backgroundColor: faults.some(Boolean) ? C.red : nearPoles.some(Boolean) ? C.teal : 'rgba(0,0,0,0.45)' }]}>
          <Text style={s.bannerTxt}>
            {faults.some(Boolean) ? 'Défaut LED – buzzer actif' : nearPoles.some(Boolean) ? useHardware ? 'Mouvement détecté – voie partagée' : `Mouvement détecté – lampadaire ${nearPoles.findIndex(Boolean) + 1}` : 'Aucun mouvement'}
          </Text>
        </View>
      </View>

      {/* ============ CONTROLS ============ */}
      {!useHardware && (
        <View style={[s.row, { width: W }]}>
          <Btn label={isNight ? 'Passer au jour' : 'Passer à la nuit'} onPress={() => setNight((n) => !n)} />
          <Btn label="🚶 Faire passer un piéton" onPress={() => setTraveler({ id: Date.now(), type: 'person', x: -24 })} />
          <Btn label="🚗 Faire passer une voiture" onPress={() => setTraveler({ id: Date.now(), type: 'car', x: -24 })} />
          <Btn
            label={ledBroken ? 'Réparer la LED' : 'Casser la LED'}
            tone={ledBroken ? 'ok' : 'warn'}
            onPress={() => setBroken((b) => !b)}
          />
        </View>
      )}

      {!useHardware && (
        <View style={[s.weatherRow, { width: W }]}>
          <Text style={s.weatherTitle}>Météo</Text>
          {Object.entries(WEATHER).map(([key, value]) => (
            <Btn key={key} label={value.label} tone={weather === key ? 'ok' : undefined} onPress={() => setWeather(key)} />
          ))}
          <Text style={s.note}>Portée PIR : {Math.round(weatherSettings.range * 100)} % · Visibilité : {weatherSettings.visibility}</Text>
          <Text style={s.note}>Nuages : LDR extérieur plus faible le jour. Pluie/brouillard : portée PIR et visibilité des lampes réduites.</Text>
        </View>
      )}

      {/* ============ LIVE DATA ============ */}
      <View style={[s.grid, { width: W }]}>
        <Stat k="LDR extérieur" v={`${ldrOutside}`} note={sceneIsNight ? 'Nuit' : 'Jour'} />
        {useHardware ? (
          <>
            <Stat k="PIR partagé" v={firebaseState.pir ? '1' : '0'} note={firebaseState.pir ? 'Présence' : 'Libre'} />
            <Stat k="LED partagées" v={firebaseState.ledCommanded ? 'ON' : 'OFF'} note={firebaseState.fault ? 'Défaut LDR' : firebaseState.ledOn ? 'Éclairées' : 'Éteintes'} />
          </>
        ) : poleXs.map((_, i) => (
          <React.Fragment key={i}>
            <Stat k={`PIR ${i + 1}`} v={nearPoles[i] ? '1' : '0'} note={nearPoles[i] ? 'Présence' : 'Libre'} />
            <Stat k={`LED ${i + 1}`} v={ledCommanded[i] ? 'ON' : 'OFF'} note={faults[i] ? 'Défaut LDR' : lightOn[i] ? 'Éclairée' : 'Éteinte'} />
          </React.Fragment>
        ))}
        <Stat k="Buzzer" v={faults.some(Boolean) ? 'ON' : 'OFF'} note={faults.some(Boolean) ? 'Alarme' : 'Silencieux'} alert={faults.some(Boolean)} />
      </View>

      {/* ============ WIRING + LOG ============ */}
      <View style={[s.card, { width: W }]}>
        <Text style={s.h2}>Câblage de la voie partagée</Text>
        {WIRES.map((w) => (
          <View key={w.to} style={s.wireRow}>
            <View style={[s.chip, { backgroundColor: w.color }]} />
            <Text style={s.wireFrom}>{w.from}</Text>
            <Text style={s.wireTo}>{w.to}</Text>
          </View>
        ))}
        <Text style={s.note}>Un PIR commande les deux lampadaires dessinés. Chaque LED doit avoir sa propre résistance de 220 Ω. Le code reste dans la mémoire flash; une alimentation reste nécessaire après le transfert USB.</Text>
      </View>

      <View style={[s.card, { width: W }]}>
        <Text style={s.h2}>Journal</Text>
        {log.map((e, i) => (
          <Text key={i} style={s.logLine}>{e.t}  {e.m}</Text>
        ))}
      </View>
    </ScrollView>
  );
}

/* ---------- small pieces ---------- */
const Btn = ({ label, onPress, tone, disabled }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={({ pressed }) => [
      s.btn,
      tone === 'warn' && { borderColor: C.red },
      tone === 'ok' && { borderColor: C.teal },
      pressed && { opacity: 0.7 },
      disabled && { opacity: 0.45 },
    ]}
  >
    <Text style={s.btnTxt}>{label}</Text>
  </Pressable>
);

const Stat = ({ k, v, note, alert }) => (
  <View style={[s.stat, alert && { borderColor: C.red }]}>
    <Text style={s.statK}>{k}</Text>
    <Text style={[s.statV, alert && { color: C.red }]}>{v}</Text>
    <Text style={s.statN}>{note}</Text>
  </View>
);

/* ---------- styles ---------- */
const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Cambria, Georgia, serif' });

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#0A1220' },
  content: { alignItems: 'center', padding: 12, paddingBottom: 48 },
  title: { fontFamily: serif, fontSize: 32, fontWeight: '700', color: C.ink, marginTop: 12 },
  sub: { color: C.steel, fontSize: 14, marginTop: 4, marginBottom: 14, textAlign: 'center' },

  scene: { borderRadius: 18, overflow: 'hidden', ...(Platform.OS === 'web' ? { cursor: 'crosshair', userSelect: 'none' } : {}) },
  star: { position: 'absolute', width: 3, height: 3, borderRadius: 2, backgroundColor: '#fff', opacity: 0.8 },
  sun: { position: 'absolute', width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFE27A' },
  walk: { position: 'absolute', left: 0, right: 0, backgroundColor: C.walk },
  road: { position: 'absolute', left: 0, right: 0, backgroundColor: C.road },
  dash: { position: 'absolute', width: 36, height: 5, borderRadius: 3, backgroundColor: '#C9D2E0', opacity: 0.55 },
  glow: { position: 'absolute', backgroundColor: C.amber },
  zone: { position: 'absolute', borderRadius: 999, borderWidth: 1.5, borderStyle: 'dashed' },
  weatherVeil: { ...StyleSheet.absoluteFillObject },
  raindrop: { position: 'absolute', width: 2, height: 12, borderRadius: 1, backgroundColor: 'rgba(190,220,255,0.65)', transform: [{ rotate: '18deg' }] },

  pole: { position: 'absolute', width: 18, borderRadius: 6, backgroundColor: '#3A4660' },
  arm: { position: 'absolute', width: 54, height: 8, borderRadius: 4, backgroundColor: '#3A4660' },
  head: { position: 'absolute', width: 56, height: 18, borderRadius: 9, backgroundColor: '#2A3550', flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' },
  led: { width: 14, height: 10, borderRadius: 5 },
  ledOn: { backgroundColor: '#FFF3C4', ...(Platform.OS === 'web' ? { boxShadow: '0 0 18px 8px rgba(245,166,35,0.8)' } : { shadowColor: C.amber, shadowRadius: 12, shadowOpacity: 1, elevation: 8 }) },
  ledOff: { backgroundColor: '#55627B' },
  ledBroken: { backgroundColor: '#3B2326', borderWidth: 1, borderColor: C.red },

  ldr: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: C.amber, borderWidth: 2, borderColor: '#7A5410' },
  pir: { position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: '#E8EEF7', borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  pirLens: { width: 16, height: 16, borderRadius: 8 },
  tag: { position: 'absolute', color: C.ink, fontSize: 11, opacity: 0.75 },
  buzzer: { position: 'absolute', width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  buzzTxt: { color: '#fff', fontSize: 14 },

  wire: { position: 'absolute', width: 2, borderRadius: 1 },
  hatch: { position: 'absolute', width: 28, height: 22, borderRadius: 5, backgroundColor: '#1F2A40', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  hatchTxt: { color: C.ink, fontSize: 13 },
  touchDot: { position: 'absolute', width: 16, height: 16, borderRadius: 8, borderWidth: 2, backgroundColor: 'rgba(20,35,58,0.55)' },
  traveler: { position: 'absolute', fontSize: 24 },
  banner: { position: 'absolute', left: 12, top: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  bannerTxt: { color: '#fff', fontSize: 13, fontWeight: '600' },

  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  weatherRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 14 },
  weatherTitle: { color: C.ink, fontSize: 15, fontWeight: '700', marginRight: 4 },
  btn: { borderWidth: 1.5, borderColor: C.steel, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14 },
  btnTxt: { color: C.ink, fontSize: 14, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: C.steel, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, color: C.ink, backgroundColor: C.night },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  stat: { flexGrow: 1, flexBasis: 120, backgroundColor: C.panel, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: 'transparent' },
  statK: { color: C.steel, fontSize: 12 },
  statV: { color: C.ink, fontSize: 26, fontWeight: '700', marginVertical: 2 },
  statN: { color: C.ink, fontSize: 12, opacity: 0.7 },

  card: { backgroundColor: C.panel, borderRadius: 14, padding: 16, marginTop: 14 },
  h2: { fontFamily: serif, color: C.ink, fontSize: 20, fontWeight: '700', marginBottom: 10 },
  wireRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  chip: { width: 22, height: 6, borderRadius: 3 },
  wireFrom: { color: C.ink, flex: 1, fontSize: 14 },
  wireTo: { color: C.amber, fontSize: 14, fontWeight: '600' },
  note: { color: C.steel, fontSize: 13, marginTop: 10 },
  logLine: { color: C.ink, fontSize: 13, paddingVertical: 3, opacity: 0.85 },
});