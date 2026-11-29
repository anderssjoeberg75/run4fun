# Run4fun 🏃‍♂️

En Runkeeper-inspirerad träningsapp byggd med **React Native + Expo + TypeScript**, förberedd för att enkelt kopplas mot externa system via **REST API** och **Webhooks**.

## Funktioner i grunden

- **Live GPS-spårning (`Spåra`)**: Karta med rutt i realtid, tid, distans, aktuellt tempo, snittempo, aktivitetstyp (Löpning, Trail, Promenad, Cykling) samt inbyggd **GPS-simulator** för snabb testning inomhus/i emulator/på webb.
- **Träningshistorik (`Historik`)**: Lista med mini-ruttkartor, filtrering per aktivitet, detaljvy med full karta, kilometertider (splits), redigering av titel/aktivitet/anteckningar, GPX-export och exempelpass.
- **Statistik & grafer (`Statistik`)**: Total distans, tid, kalorier, veckomål, personbästa på 1 km/5 km/10 km/halvmara, 7-dagars stapeldiagram och fördelning per aktivitet.
- **Under passet**: Röstcoach (tid, distans och tempo per km/mile), auto-paus vid stillastående, skärmen hålls tänd och haptisk feedback. Allt går att slå av och på under `Inställningar`.
- **Inställningar**: Vikt (för kaloriberäkning), km eller miles, veckomål, ljust/mörkt/systemtema samt export och återställning av alla pass som JSON-backup.
- **Integrationer (`API / Hooks`)**:
  - **REST API-synk**: Skickar automatiskt `POST <baseUrl>/workouts` med valfri `Authorization: Bearer <nyckel>`.
  - **Webhooks**: Konfigurera valfritt antal mottagare för `workout.completed` och `workout.deleted`, med `X-Run4fun-Event`, `X-Run4fun-Delivery` och, om en hemlighet är angiven, `X-Run4fun-Signature` (HMAC-SHA256).
  - **Test-ping & Leveranslogg**: Verifiera kopplingen direkt i appen och se statuskoder/felmeddelanden.
- **Lokal lagring**: Pass sparas lokalt via `AsyncStorage`, medan API-nycklar, Strava-tokens och webhook-hemligheter lagras i telefonens säkra nyckelförråd (`expo-secure-store`). Allt ligger bakom ett rent `WorkoutRepository`-gränssnitt (`src/storage/workoutRepository.ts`) som enkelt kan bytas mot en egen databas senare.

## Kom igång

```bash
# Starta Expo utvecklingsserver (skanna QR-kod med Expo Go i mobilen)
npm start

# Eller starta direkt för Android / iOS / Web
npm run android
npm run ios
npm run web
```

### Android-build: Google Maps API-nyckel

Kartan på Android (`react-native-maps`) kräver en Google Maps API-nyckel. Den checkas inte in utan läses från miljövariabeln `GOOGLE_MAPS_API_KEY` i `app.config.js`, t.ex. som EAS-secret:

```bash
eas env:create --name GOOGLE_MAPS_API_KEY --value <din-nyckel> --visibility secret
```

### Bakgrundsspårning

Under ett pass används bakgrunds-GPS (Android foreground service / iOS background location) så att spårningen fortsätter när skärmen är släckt. Appen ber om platsbehörigheten "Tillåt alltid" första gången du startar ett pass. Nekar du fungerar spårningen bara när appen ligger i förgrunden.

## Webhook-kontrakt (`workout.completed`)

När ett pass avslutas skickas följande JSON-paket (POST) till dina aktiva webhooks:

```json
{
  "id": "evt_1732690000000_a1b2c3",
  "event": "workout.completed",
  "source": "run4fun",
  "version": "1.0",
  "timestamp": "2026-11-27T08:30:00.000Z",
  "data": {
    "id": "w_1732688000000_x9y8z",
    "title": "Morgonlöpning",
    "activityType": "run",
    "startedAt": "2026-11-27T08:00:00.000Z",
    "endedAt": "2026-11-27T08:30:00.000Z",
    "durationSeconds": 1800,
    "distanceMeters": 5420,
    "distanceKm": 5.42,
    "avgPaceSecondsPerKm": 332,
    "avgSpeedKmh": 10.84,
    "caloriesEstimate": 368,
    "elevationGainMeters": 42,
    "splits": [
      { "kilometer": 1, "durationSeconds": 330, "paceSecondsPerKm": 330 }
    ],
    "routePointsCount": 145,
    "route": [
      { "lat": 59.3275, "lng": 18.1155, "alt": 14.2, "ts": 1732688000000 }
    ],
    "notes": null
  }
}
```

### Verifiera webhook-signaturen

Om en hemlighet är angiven för webhooken skickas den **aldrig** i klartext. I stället skickas

```
X-Run4fun-Signature: t=<unix-sekunder>,sha256=<hex>
```

där `<hex>` är HMAC-SHA256 av strängen `"<t>.<rå request-body>"` med hemligheten som nyckel.
Tidsstämpeln gör att mottagaren kan avvisa gamla anrop som spelas upp igen (replay):

```js
const crypto = require('crypto');

function verify(rawBody, header, secret, toleranceSeconds = 300) {
  const { t, sha256 } = Object.fromEntries(header.split(',').map((p) => p.split('=')));
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSeconds) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sha256));
}
```

### Leveransgarantier

- Varje webhook-anrop har `X-Run4fun-Delivery` och `Idempotency-Key` (samma värde vid omförsök).
- REST-anrop har `Idempotency-Key: <workoutId>:<event>` så att servern kan ignorera dubbletter.
- Leveranser som misslyckas tillfälligt (ingen uppkoppling, timeout, 408, 429, 5xx) köas och försöks
  igen automatiskt med exponentiell backoff (30 s → 6 h, upp till 8 försök). Det gäller även Strava-uppladdningar.
