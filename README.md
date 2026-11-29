# Run4fun 🏃‍♂️

En Runkeeper-inspirerad träningsapp byggd med **React Native + Expo + TypeScript**, som kör dina planerade pass från **RoburformaAI**.

## Skärmdumpar

| Spåra | Historik | Passdetaljer |
| :---: | :---: | :---: |
| <img src="docs/screenshots/spara.png" width="240" alt="Spåra: karta, tid, distans och tempo"> | <img src="docs/screenshots/historik.png" width="240" alt="Historik med sparade pass och mini-ruttkartor"> | <img src="docs/screenshots/passdetaljer.png" width="240" alt="Passdetaljer med karta, statistik och kilometertider"> |
| **Statistik** | **Profil** | **Inställningar** |
| <img src="docs/screenshots/statistik.png" width="240" alt="Statistik med veckomål och 7-dagarsdiagram"> | <img src="docs/screenshots/profil.png" width="240" alt="Profil med vikt, ålder, maxpuls, vilopuls och pulszoner"> | <img src="docs/screenshots/installningar.png" width="240" alt="Inställningar med RoburformaAI-inloggning och val under passet"> |

<sub>Tagna från webbversionen i mobilstorlek med exempelpass. Livepuls och stegfrekvens visas bara i mobilappen, och kartbakgrunden saknas här.</sub>

## Funktioner i grunden

- **Live GPS-spårning (`Spåra`)**: Karta med rutt i realtid, tid, distans, aktuellt tempo, snittempo, aktivitetstyp (Löpning, Trail, Promenad, Cykling) samt inbyggd **GPS-simulator** för snabb testning inomhus/i emulator/på webb.
- **Träningshistorik (`Historik`)**: Lista med mini-ruttkartor, filtrering per aktivitet, detaljvy med full karta, kilometertider (splits), redigering av titel/aktivitet/anteckningar, GPX-export och exempelpass.
- **Statistik & grafer (`Statistik`)**: Total distans, tid, kalorier, veckomål, personbästa på 1 km/5 km/10 km/halvmara, 7-dagars stapeldiagram och fördelning per aktivitet.
- **Pulsband (Bluetooth)**: Para ett pulsband under `Inställningar → Pulsband` – alla band som följer Bluetooth-standarden för puls fungerar (Polar, Garmin, Wahoo m.fl.). Pulsen visas live under passet, återansluts automatiskt om kontakten tappas, och varje pass sparar snitt- och maxpuls.
- **Stegfrekvens**: Steg per minut (SPM) mäts med telefonens inbyggda stegräknare vid löpning, trail och promenad – ingen extra utrustning behövs. Visas live bredvid pulsen och som snitt per pass.
- **Under passet**: Röstcoach (tid, distans och tempo per km/mile), auto-paus vid stillastående, skärmen hålls tänd och haptisk feedback. Allt går att slå av och på under `Inställningar`.
- **Profil (`Profil`)**: Vikt, ålder, veckomål, maxpuls och vilopuls samt dina fem pulszoner. Är du inloggad på RoburformaAI hämtas maxpuls, vilopuls och pulszoner därifrån (`GET /api/v1/external/heart-rate-zones`) – samma zoner som träningsplanen använder – och sparas för användning utan nät. Annars räknas zonerna enligt Karvonen från värdena du anger (maxpuls uppskattas från ålder om den saknas).
- **Inställningar**: Inloggning till RoburformaAI, pulsband, km eller miles, ljust/mörkt/systemtema samt export och återställning av alla pass som JSON-backup.
- **Lokal lagring**: Pass sparas lokalt via `AsyncStorage`, medan RoburformaAI-nyckeln lagras i telefonens säkra nyckelförråd (`expo-secure-store`). Allt ligger bakom ett rent `WorkoutRepository`-gränssnitt (`src/storage/workoutRepository.ts`) som enkelt kan bytas mot en egen databas senare.

## Kom igång

Appen använder egna native-moduler (Bluetooth för pulsband och stegräknare) och fungerar därför
**inte i Expo Go**. Bygg en egen app (development build) eller kör webbversionen:

```bash
npm install

# Bygg och starta på ansluten Android-enhet/emulator respektive iOS-simulator
npm run android
npm run ios

# Webbversion i webbläsaren (GPS-simulator, utan pulsband/stegräknare och RoburformaAI)
npm run web

# Expo-server för en redan installerad development build
npm start
```

### Bygga APK med EAS

```bash
eas build --platform android --profile production
```

## Utveckling och tester

| Kommando | Vad |
| --- | --- |
| `npm test` | Enhetstester (`tsx --test`, `src/**/*.test.ts`) och hook-tester (Jest, `src/**/*.spec.ts`) |
| `npm run typecheck` | TypeScript i strikt läge (`tsc --noEmit`) |
| `npm run lint` | Expo ESLint – 0 fel och 0 varningar krävs |
| `npx expo-doctor` | Kontroll av beroenden och konfiguration |
| `npx expo export --platform web --output-dir dist-web && npm run e2e` | E2E-röktest mot webbversionen med Playwright |

Logik som går att testa (GPS, splits, puls, stegfrekvens, pulszoner, RoburformaAI-tolkning) ligger som
rena funktioner i `src/utils/` och `src/services/` med tester bredvid. Inga API-nycklar eller hemligheter
checkas in.

### Android-build: Google Maps API-nyckel

Kartan på Android (`react-native-maps`) kräver en Google Maps API-nyckel. Den checkas inte in utan läses från miljövariabeln `GOOGLE_MAPS_API_KEY` i `app.config.js`, t.ex. som EAS-secret:

```bash
eas env:create --name GOOGLE_MAPS_API_KEY --value <din-nyckel> --visibility secret --environment production
```

Vid lokalt bygge: `GOOGLE_MAPS_API_KEY=<din-nyckel> npm run android`. Begränsa nyckeln i Google Cloud
Console till Android-appen `com.anderssjoeberg.run4fun` (paketnamn + SHA-1 från `eas credentials`) och
till API:t *Maps SDK for Android*.

### Bakgrundsspårning

Under ett pass används bakgrunds-GPS (Android foreground service / iOS background location) så att spårningen fortsätter när skärmen är släckt. Appen ber om platsbehörigheten "Tillåt alltid" första gången du startar ett pass. Nekar du fungerar spårningen bara när appen ligger i förgrunden.

### Puls och stegfrekvens

- **Kräver en egen build** (t.ex. `eas build` eller `npm run android`) – Bluetooth och stegräknaren fungerar inte i Expo Go. På webben visas att pulsband bara stöds i mobilappen.
- Appen ber om Bluetooth-behörighet när du parar ett band och om behörighet för fysisk aktivitet/rörelse första gången du startar ett pass.
- Pulsen fortsätter mätas med släckt skärm. Stegräknaren levererar bara data när appen är öppen, så låt **Håll skärmen tänd** vara på för att mäta stegfrekvens hela passet.
- Varje ruttpunkt sparar puls och stegfrekvens. I GPX-exporten skrivs de som Garmin TrackPointExtension (`gpxtpx:hr` och `gpxtpx:cad`, där `cad` är halva stegfrekvensen precis som Garmin), så att andra tjänster kan läsa dem.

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
| Hämta pulszoner | `GET /api/v1/external/heart-rate-zones` |
| Logga genomfört pass | `POST /api/v1/external/activities` |

### Datalagring

- **I telefonen (i dag)**: Pass, inställningar och profil sparas lokalt i appen. RoburformaAI-nyckeln ligger i telefonens säkra nyckelförråd.
- **Run4funs databas**: När Run4fun får en egen databas (via `WorkoutRepository`-gränssnittet) kommer den troligen att placeras i **Frankrike** (inom EU), så att dina pass och din profil lagras inom EU enligt GDPR.

> Webbversionen (`npm run web`) kan inte nå RoburformaAI eftersom servern inte tillåter anrop från
> andra webbadresser (CORS). Använd appen på telefonen.

## På gång: aktiv coach under passet

Pulsband, stegfrekvens och pulszoner finns nu på plats. Nästa steg är en coach som räknar direkt i
telefonen (fungerar utan nät) och anpassar sina råd efter hur kroppen svarar:

- [#8 Pulszoner med röstfeedback](https://github.com/anderssjoeberg75/run4fun/issues/8) – säger till när pulsen ligger över eller under passets målzon
- [#9 Automatisk farthållare](https://github.com/anderssjoeberg75/run4fun/issues/9) – hjälper dig hålla ett måltempo
- [#10 Virtuell hare](https://github.com/anderssjoeberg75/run4fun/issues/10) – springer i måltempot och visar om du ligger före eller efter
- [#11 Tips om stegfrekvens](https://github.com/anderssjoeberg75/run4fun/issues/11) – säger till när stegfrekvensen är låg eller sjunker
