# Engo-glasögon (ActiveLook) – design

Datum: 2026-11-30 · Storlek: liten–medel ändring · Status: utkast för godkännande

## Syfte

Löparen ska se passets siffror i sina Engo-glasögon i stället för att titta på telefonen.
Första steget: visa exakt det som Spåra-vyn visar i dag.

## Mål

- Para ihop Engo-glasögon under Inställningar, på samma sätt som pulsbandet.
- Appen ansluter automatiskt till parade glasögon och återansluter själv om kontakten bryts.
- Under passet visar glasögonen: **TID, DISTANS, TEMPO, SNITT**, och dessutom **PULS och SNITTPULS** när ett
  pulsband är parat. Enheten (km/mi) följer inställningarna.
- Glasögonen uppdateras en gång per sekund medan ett pass pågår eller är pausat.

## Icke-mål (nu)

- Gester/touch för att styra appen (glasögonen kan, men det tas i ett senare steg).
- Flera skärmvyer att bläddra mellan, kartor, bilder eller sparade layouter i glasögonen.
- Färgglasögon (`txtColor`): vi använder gråskala, som fungerar på alla modeller.
- iOS-specifik testning: koden är plattformsoberoende men verifieras på Android (S23).

## Anti-mål

- Glasögonen får aldrig störa själva spårningen: Bluetooth-fel får inte krascha appen eller pausa GPS.
- Pulsbandet får inte sluta fungera när glasögonen är anslutna samtidigt.

## Begränsningar

- ActiveLooks öppna BLE-protokoll: tjänst `0783B03E-8535-B5A0-7140-A304D2495CB7`, skrivning till RX `…CBA`,
  flödeskontroll på `…CB9` (`0x02` = vänta, `0x01` = fortsätt).
- Ramformat `FF | cmd | 00 | längd | data | AA`, längden räknar hela ramen, flerbytesvärden big-endian.
- Skärm 304×256, 16 gråskalor, typsnitt 0–3 (höjd 24/24/35/49 px).
- Rotation och origo är inte entydigt dokumenterade; de måste kontrolleras på riktiga glasögon.
- `react-native-ble-plx` rekommenderar **en** `BleManager` per app; pulsband och glasögon måste dela den.

## Tillvägagångssätt

| Alternativ | Avvägning | Val |
|---|---|---|
| **A. Rita text direkt varje sekund** (`holdFlush` → `clear` → `txt`… → `flush`) | Enkelt, ingen konfiguration i glasögonen, protokollkodningen kan enhetstestas. Några hundra byte/s. | **Valt** |
| B. Sparade layouter (`cfgWrite` + `layoutSave`, sedan bara nya siffror) | Minst trafik, men layoutformatet är dåligt dokumenterat och kräver konfigurationshantering. | Ev. senare |
| C. ActiveLooks Android-SDK som native-modul | Beprövat, men bara Android, egen native-kod och kan inte dela Bluetooth med pulsbandet. | Nej |

Användaren valde A.

## Design

**Delar (följer pulsbandets upplägg):**

- `src/utils/activelook.ts` – rena funktioner utan Bluetooth: bygga ramar (`clear`, `txt`, `holdFlush`,
  `displayPower`, `luma`), dela upp i bitar efter MTU, och `buildGlassesScreen(metrics)` som ger listan med
  kommandon för en skärm. Enhetstestas.
- `src/services/bleManager.ts` – den delade `BleManager`-instansen, `requestBluetoothPermissions` och
  `bluetoothProblem` flyttas hit från `heartRateMonitor.ts` (som fortsätter exportera dem för befintliga anrop).
- `src/services/engoGlasses.ts` – skanna efter glasögon (namn som börjar med `A.LooK`/`ENGO`, eller ActiveLook-tjänsten),
  ansluta, förhandla MTU, prenumerera på flödeskontroll, och en skrivkö som pausar vid `0x02`.
- `src/hooks/useEngoGlasses.ts` – lever i `App.tsx` precis som `useHeartRateMonitor`: håller anslutningen,
  återansluter efter 5 s, och skickar en ny skärm varje sekund när passet pågår/är pausat. När passet avslutas eller
  kastas rensas skärmen.
- `GlassesCard` i Inställningar – kopia av `HeartRateCard`: Sök, välj, Glöm, och status (Ansluten/Söker/problem).
- Inställningar: nytt fält `glassesDevice: HeartRateDevice | null` (samma form `{ id, name }`), default `null`.

**Skärmen i glasögonen (304×256):**

```
        TID
      12:34            ← stort typsnitt (3)
  DIST 2.45   TEMPO 5:12   ← typsnitt 1/2
  SNITT 5:05
  PULS 142    SNITT ♥ 138  ← bara med pulsband
```

Exakta positioner och vilket typsnitt per rad bestäms vid byggandet och justeras när du har provat på
glasögonen. Före passet visas `Run4fun – redo`.

**Felhantering:** alla Bluetooth-fel fångas i hooken och visas som status i `GlassesCard`; de når aldrig
spårningen. Uppdateringar som inte hunnit skickas ersätts av nästa sekunds skärm (ingen kö som växer).

## Lämnas åt byggaren

- Exakta koordinater, typsnitt och rotation (ska kalibreras på glasögonen).
- Om MTU-förhandlingen ger mindre än en hel ram: dela upp ramen i bitar enligt protokollet.
- Ljusstyrka: lämna glasögonens egen inställning orörd i första steget.

## Verifiering

- Enhetstester för ramkodning (mot dokumentationens exempel, t.ex. `FF 01 00 05 AA` och txt-exemplet) och för
  `buildGlassesScreen`.
- `npm test`, `typecheck`, `lint`, `expo-doctor`.
- Manuellt på S23 + Engo: parning, siffror under ett pass, återanslutning, pulsband samtidigt.
