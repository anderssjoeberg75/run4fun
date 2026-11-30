# Run4fun 🏃‍♂️

En Runkeeper-inspirerad träningsapp byggd med **React Native + Expo + TypeScript**, som kör dina planerade pass från **RoburformaAI**.

## Skärmdumpar

| Spåra | Historik | Passdetaljer |
| :---: | :---: | :---: |
| <img src="docs/screenshots/spara.png" width="240" alt="Spåra under ett pass: karta med rutt, tid, distans, tempo och knapparna Pausa och Avsluta"> | <img src="docs/screenshots/historik.png" width="240" alt="Historik med sparade pass och mini-ruttkartor"> | <img src="docs/screenshots/passdetaljer.png" width="240" alt="Passdetaljer med karta, statistik och kilometertider"> |
| **Statistik** | **Profil** | **Inställningar** |
| <img src="docs/screenshots/statistik.png" width="240" alt="Statistik med veckomål och 7-dagarsdiagram"> | <img src="docs/screenshots/profil.png" width="240" alt="Profil med vikt, ålder, maxpuls, vilopuls och pulszoner"> | <img src="docs/screenshots/installningar.png" width="240" alt="Inställningar med val under passet, pulsband, Engo-glasögon, tema och backup"> |

<sub>Tagna från webbversionen i mobilstorlek (390×844) med exempelpass och GPS-simulatorn. Livepuls, snittpuls, stegfrekvens, pulsband och Engo-glasögon finns bara i mobilappen, så de syns inte här.</sub>

## Funktioner i grunden

- **Live GPS-spårning (`Spåra`)**: Karta med rutt i realtid, tid, distans, aktuellt tempo, snittempo och aktivitetstyp (Löpning, Trail, Promenad, Cykling). Hela vyn ryms på skärmen utan att scrolla, och knapparna för start, paus och spara ligger alltid synliga ovanför flikraden. Med pulsband visas aktuell puls och snittpuls direkt under tiden. Webbversionen använder en inbyggd GPS-simulator.
- **Träningshistorik (`Historik`)**: Lista med mini-ruttkartor, filtrering per aktivitet, detaljvy med full karta, kilometertider (splits), redigering av titel/aktivitet/anteckningar, GPX-export och exempelpass.
- **Statistik & grafer (`Statistik`)**: Total distans, tid, kalorier, veckomål, personbästa på 1 km/5 km/10 km/halvmara, 7-dagars stapeldiagram och fördelning per aktivitet.
- **Pulsband (Bluetooth)**: Para ett pulsband under `Inställningar → Pulsband` – alla band som följer Bluetooth-standarden för puls fungerar (Polar, Garmin, Wahoo m.fl.). Pulsen och snittpulsen visas live under passet, bandet återansluts automatiskt om kontakten tappas, och varje pass sparar snitt- och maxpuls.
- **Engo-glasögon (Bluetooth)**: Para Engo-glasögon (ActiveLook) under `Inställningar → Engo-glasögon`. Under passet visas tid, distans, tempo och snittempo i glasögonen – och puls och snittpuls om ett pulsband är parat – uppdaterat varje sekund. Se [Engo-glasögon](#engo-glasögon) nedan.
- **Stegfrekvens**: Steg per minut (SPM) mäts med telefonens inbyggda stegräknare vid löpning, trail och promenad – ingen extra utrustning behövs. Visas live bredvid pulsen och som snitt per pass.
- **Under passet**: Röstcoach (tid, distans och tempo per km/mile), auto-paus vid stillastående, skärmen hålls tänd och haptisk feedback. Allt går att slå av och på under `Inställningar`.
- **Profil (`Profil`)**: Vikt, ålder, veckomål, maxpuls och vilopuls samt dina fem pulszoner. Är du inloggad på RoburformaAI hämtas maxpuls, vilopuls och pulszoner därifrån (`GET /api/v1/external/heart-rate-zones`) – samma zoner som träningsplanen använder – och sparas för användning utan nät. Annars räknas zonerna enligt Karvonen från värdena du anger (maxpuls uppskattas från ålder om den saknas).
- **Inställningar**: Inloggning till RoburformaAI, pulsband, Engo-glasögon, km eller miles, ljust/mörkt/systemtema samt export och återställning av alla pass som JSON-backup.
- **Lokal lagring**: Pass sparas lokalt via `AsyncStorage`, medan RoburformaAI-nyckeln lagras i telefonens säkra nyckelförråd (`expo-secure-store`). Allt ligger bakom ett rent `WorkoutRepository`-gränssnitt (`src/storage/workoutRepository.ts`) som enkelt kan bytas mot en egen databas senare.

## Kom igång

Appen använder egna native-moduler (Bluetooth för pulsband och Engo-glasögon samt stegräknare) och fungerar därför
**inte i Expo Go**. Bygg en egen app (development build) eller kör webbversionen:

```bash
npm install

# Bygg och starta på ansluten Android-enhet/emulator respektive iOS-simulator
npm run android
npm run ios

# Webbversion i webbläsaren (GPS-simulator, utan pulsband/glasögon/stegräknare och RoburformaAI)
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

Logik som går att testa (GPS, splits, puls, stegfrekvens, pulszoner, RoburformaAI-tolkning, glasögonprotokollet) ligger som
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

### Android-build: R8 och Room

Release-byggen minifieras med R8 (`android.enableMinifyInReleaseBuilds`). R8 i "full mode" tar annars
bort den tomma konstruktorn i WorkManagers databasklass (`WorkDatabase_Impl`), som Room skapar via
reflektion – appen kraschar då direkt vid start. Därför lägger `expo-build-properties` i `app.json` till
regeln `-keep class * extends androidx.room.RoomDatabase { <init>(); }`. Den hamnar i
`android/app/proguard-rules.pro` vid `expo prebuild`; ta inte bort den.

### Bakgrundsspårning

Under ett pass används bakgrunds-GPS (Android foreground service / iOS background location) så att spårningen fortsätter när skärmen är släckt. Appen ber om platsbehörigheten "Tillåt alltid" första gången du startar ett pass. Nekar du fungerar spårningen bara när appen ligger i förgrunden.

### Puls och stegfrekvens

- **Kräver en egen build** (t.ex. `eas build` eller `npm run android`) – Bluetooth och stegräknaren fungerar inte i Expo Go. På webben visas att pulsband och glasögon bara stöds i mobilappen.
- Appen ber om Bluetooth-behörighet när du parar ett band och om behörighet för fysisk aktivitet/rörelse första gången du startar ett pass.
- Pulsen fortsätter mätas med släckt skärm. Stegräknaren levererar bara data när appen är öppen, så låt **Håll skärmen tänd** vara på för att mäta stegfrekvens hela passet.
- Varje ruttpunkt sparar puls och stegfrekvens. I GPX-exporten skrivs de som Garmin TrackPointExtension (`gpxtpx:hr` och `gpxtpx:cad`, där `cad` är halva stegfrekvensen precis som Garmin), så att andra tjänster kan läsa dem.

## Engo-glasögon

Run4fun kan visa passet i Engo-glasögon (och andra glasögon på ActiveLook-plattformen) via Bluetooth.

- **Para**: Slå på glasögonen och tryck på **Sök glasögon** under `Inställningar → Engo-glasögon`.
  Appen ansluter sedan automatiskt och återansluter själv om kontakten bryts.
- **I glasögonen**: Tid (stort), distans, tempo och snittempo. Med parat pulsband även puls och
  snittpuls (`--` när bandet saknar kontakt). Före passet visas "Run4fun - redo". Värdena följer
  inställningen km/miles.
- **Samtidigt som pulsband**: Pulsband och glasögon delar samma Bluetooth-hanterare och kan vara
  anslutna samtidigt. Bara en sökning körs åt gången.
- **Hur det fungerar**: Appen pratar ActiveLooks öppna BLE-protokoll direkt – ingen extra SDK. Varje
  sekund skickas en hel skärm (nollställ, håll, rensa, text, visa), anpassad till förhandlad MTU och
  glasögonens flödeskontroll. Glasögonen visar bara ASCII, så å/ä/ö blir `?`.
  Protokollet finns i `src/utils/activelook.ts`, anslutningen i `src/services/engoGlasses.ts` och
  `src/hooks/useEngoGlasses.ts`.
- **Inte provat på riktiga glasögon än**: Textens rotation och placering (`GLASSES_ROTATION` och
  koordinaterna i `activelook.ts`) kan behöva justeras. Android pausar appens timers när telefonen
  är låst, så glasögonen kan visa gamla siffror med telefonen i fickan – kontrollera det vid första
  provet.

Design och plan: [`docs/superpowers/specs/2026-11-30-engo-glasses-design.md`](docs/superpowers/specs/2026-11-30-engo-glasses-design.md)
och [`docs/superpowers/plans/2026-11-30-engo-glasses.md`](docs/superpowers/plans/2026-11-30-engo-glasses.md).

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
