# Run4fun 🏃‍♂️

En Runkeeper-inspirerad träningsapp byggd med **React Native + Expo + TypeScript**, som kör dina planerade pass från **RoburformaAI**.

## Funktioner i grunden

- **Live GPS-spårning (`Spåra`)**: Karta med rutt i realtid, tid, distans, aktuellt tempo, snittempo, aktivitetstyp (Löpning, Trail, Promenad, Cykling) samt inbyggd **GPS-simulator** för snabb testning inomhus/i emulator/på webb.
- **Träningshistorik (`Historik`)**: Lista med mini-ruttkartor, filtrering per aktivitet, detaljvy med full karta, kilometertider (splits), redigering av titel/aktivitet/anteckningar, GPX-export och exempelpass.
- **Statistik & grafer (`Statistik`)**: Total distans, tid, kalorier, veckomål, personbästa på 1 km/5 km/10 km/halvmara, 7-dagars stapeldiagram och fördelning per aktivitet.
- **Under passet**: Röstcoach (tid, distans och tempo per km/mile), auto-paus vid stillastående, skärmen hålls tänd och haptisk feedback. Allt går att slå av och på under `Inställningar`.
- **Inställningar**: Inloggning till RoburformaAI, Vikt (för kaloriberäkning), km eller miles, veckomål, ljust/mörkt/systemtema samt export och återställning av alla pass som JSON-backup.
- **Lokal lagring**: Pass sparas lokalt via `AsyncStorage`, medan RoburformaAI-nyckeln lagras i telefonens säkra nyckelförråd (`expo-secure-store`). Allt ligger bakom ett rent `WorkoutRepository`-gränssnitt (`src/storage/workoutRepository.ts`) som enkelt kan bytas mot en egen databas senare.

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

## RoburformaAI – planerade pass

Logga in med samma e-post och lösenord som på [app.roburformaai.app](https://app.roburformaai.app)
under `Inställningar → RoburformaAI`. Mer behövs inte.

- **Planerade pass**: Löp-, trail-, promenad- och cykelpass för de närmaste 7 dagarna visas under
  `Spåra`. Tryck på ett pass och sedan **Kör** – appen guidar steg för steg (uppvärmning, intervaller,
  vila, nedvarvning) med nedräkning och röstcoach.
- **Loggning tillbaka**: Avslutade pass skickas automatiskt till RoburformaAI (går att slå av), eller
  manuellt med **Logga i RoburformaAI** i passets detaljvy.
- **Säkerhet**: Lösenordet sparas aldrig. Vid inloggning skapar appen en personlig API-nyckel (läs +
  skriv, giltig i 365 dagar) via RoburformaAI:s externa API och loggar sedan ut den tillfälliga
  sessionen. Nyckeln lagras i telefonens säkra nyckelförråd (`expo-secure-store`). Har kontot
  tvåfaktorsinloggning ber appen om koden.

| Steg | Anrop |
| --- | --- |
| Inloggning | `POST /api/auth/login` (+ `POST /api/auth/mfa/verify` vid 2FA) |
| Skapa nyckel | `POST /api/v1/external/keys` |
| Hämta planerade pass | `GET /api/v1/external/training-plan?days=7` |
| Logga genomfört pass | `POST /api/v1/external/activities` |

> Webbversionen (`npm run web`) kan inte nå RoburformaAI eftersom servern inte tillåter anrop från
> andra webbadresser (CORS). Använd appen på telefonen.
