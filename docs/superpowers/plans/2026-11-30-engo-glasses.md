# Engo-glasögon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pair Engo (ActiveLook) glasses in Settings and show the Track screen's live metrics on them once per second.

**Architecture:** Pure protocol encoding in `src/utils/activelook.ts` (unit-tested, no Bluetooth). A shared `BleManager` module used by both the chest strap and the glasses. `src/services/engoGlasses.ts` does scan/connect/MTU/flow control; `useEngoGlasses` in `App.tsx` keeps the connection and pushes a fresh screen every second, mirroring `useHeartRateMonitor`.

**Tech Stack:** Expo 58 / React Native 0.88, TypeScript strict, `react-native-ble-plx`, tests with `tsx --test` (`node:test` + `node:assert/strict`) for `src/**/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-11-30-engo-glasses-design.md`

## Global Constraints

- ActiveLook service `0783B03E-8535-B5A0-7140-A304D2495CB7`; write to RX `0783B03E-8535-B5A0-7140-A304D2495CBA` (with response); flow control notify `0783B03E-8535-B5A0-7140-A304D2495CB9` (`0x01` = may send, `0x02` = stop until `0x01`).
- Frame: `0xFF | cmd | format | length | data | 0xAA`. Length counts the whole frame. 1-byte length (format `0x00`) when total ≤ 255, else 2-byte big-endian length with format `0x10`. Multi-byte values big-endian.
- Commands: `clear 0x01` (no data), `txt 0x37` (`s16 x, s16 y, u8 rotation, u8 font, u8 grey, ASCII string, 0x00`), `holdFlush 0x39` (`u8` 0 = hold, 1 = flush).
- Screen 304×256, grey 0–15, fonts 0–3 (heights 24/24/35/49).
- Text sent to the glasses is ASCII only (no å/ä/ö, no `–`, no `♥`).
- One `BleManager` instance for the whole app.
- Bluetooth errors must never reach the tracker; quality gates in CLAUDE.md (test, typecheck, lint 0 warnings, expo-doctor) must pass.
- User-facing app copy is Swedish.

## Review Focus

1. Non-ASCII in a value or label (e.g. unit text) → glasses show garbage or the frame is rejected. Expect: non-ASCII replaced by `?` before encoding (test in Task 1).
2. Negotiated MTU smaller than a frame (e.g. MTU 23) → frame must be split into ≤ MTU−3 byte chunks in order (test in Task 1).
3. Previous screen still being written when the next second ticks → updates must not pile up; only the newest pending screen is sent (test in Task 2).
4. Strap paired but disconnected mid-run → glasses show `--` for pulse, not a stale number (test in Task 1, `heartRate: null`).
5. Units set to miles → distance and pace on the glasses use mi, same formatting as the app (test in Task 1).

---

### Task 1: ActiveLook protocol encoding and screen builder

**Files:**
- Create: `src/utils/activelook.ts`
- Test: `src/utils/activelook.test.ts`

**Interfaces:**
- Produces:
  - `ACTIVELOOK_SERVICE_UUID`, `ACTIVELOOK_RX_UUID`, `ACTIVELOOK_FLOW_UUID: string`
  - `encodeFrame(cmd: number, data?: number[]): Uint8Array`
  - `clearFrame(): Uint8Array`, `holdFrame(): Uint8Array`, `flushFrame(): Uint8Array`
  - `textFrame(x: number, y: number, rotation: number, font: number, grey: number, text: string): Uint8Array`
  - `chunkFrame(frame: Uint8Array, mtu: number): Uint8Array[]`
  - `interface GlassesMetrics { elapsedSeconds: number; distanceMeters: number; currentPaceSecondsPerKm: number | null; avgPaceSecondsPerKm: number | null; units: DistanceUnit; heartRate?: number | null; avgHeartRate?: number | null }` (`heartRate`/`avgHeartRate` undefined = no strap paired → pulse rows omitted)
  - `buildGlassesScreen(metrics: GlassesMetrics | null): Uint8Array[]` (null = idle screen)

- [ ] **Step 1: Write failing tests** in `src/utils/activelook.test.ts`:
  - `encodeFrame(0x01)` → bytes `FF 01 00 05 AA`.
  - `textFrame(152, 128, 4, 2, 15, 'hello 4')` → hex `FF3700140098008004020F68656C6C6F203400AA`.
  - `encodeFrame(0x37, new Array(300).fill(0))` → byte[2] = `0x10`, bytes[3..4] = total length big-endian (`0x01`,`0x31` for 305), last byte `0xAA`.
  - `textFrame(0,0,4,1,15,'Löp')` contains `?` (0x3F) instead of `ö`, and every byte of the string < 0x80.
  - `chunkFrame(frame of 50 bytes, 23)` → 3 chunks of 20/20/10 whose concatenation equals the frame; `chunkFrame(frame, 247)` → 1 chunk.
  - `buildGlassesScreen(null)` → first frame = `holdFrame()`, second = `clearFrame()`, last = `flushFrame()`, and contains a text frame whose string is `Run4fun - redo`.
  - `buildGlassesScreen({ elapsedSeconds: 754, distanceMeters: 2450, currentPaceSecondsPerKm: 312, avgPaceSecondsPerKm: 305, units: 'km' })` → decoded strings include `12:34`, `2.45`, `5:12`, `5:05`; none contains `PULS`.
  - Same with `heartRate: null, avgHeartRate: 138` → a string contains `--` for pulse and one contains `138`.
  - Same with `units: 'mi'` → distance/pace strings equal `formatDistance(2450,'mi')` and `formatPaceForUnit(312,'mi')` from `src/utils/units.ts`.
  - Add a small test helper `decodeTextFrames(frames): string[]` in the test file (reads strings out of `0x37` frames).

- [ ] **Step 2: Run** `npx tsx --test src/utils/activelook.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement** `src/utils/activelook.ts`. Reuse `formatDuration` (`src/utils/geo.ts`) and `formatDistance`/`formatPaceForUnit` (`src/utils/units.ts`). Layout: `TID` label + time in font 3 centred near top; rows `DIST <v>`, `TEMPO <v>`, `SNITT <v>` in font 1/2; with strap `PULS <bpm|-->` and `SNITTPULS <avg|-->`. Rotation constant `GLASSES_ROTATION = 4` (from the doc example; calibrate on hardware). Coordinates are the builder's call within 304×256.

- [ ] **Step 4: Run** `npx tsx --test src/utils/activelook.test.ts` → PASS.

- [ ] **Step 5: Commit** `feat: add ActiveLook frame encoding and glasses screen`

### Task 2: Shared BLE manager and Engo glasses service

**Files:**
- Create: `src/services/bleManager.ts`
- Create: `src/services/engoGlasses.ts`
- Create: `src/utils/latestSender.ts`, Test: `src/utils/latestSender.test.ts`
- Modify: `src/services/heartRateMonitor.ts` (use shared manager; keep exporting `requestBluetoothPermissions`, `bluetoothProblem` for existing imports)

**Interfaces:**
- Consumes: Task 1 UUIDs, `chunkFrame`.
- Produces:
  - `getBleManager(): BleManager`, `requestBluetoothPermissions(): Promise<boolean>`, `bluetoothProblem(): Promise<string | null>` in `bleManager.ts` (moved verbatim from `heartRateMonitor.ts`).
  - `createLatestSender(send: (frames: Uint8Array[]) => Promise<void>): { push(frames: Uint8Array[]): void }` — at most one send in flight; while busy, keep only the newest pushed screen; errors from `send` are swallowed.
  - `scanGlasses(onFound: (d: HeartRateDevice) => void, onError: (msg: string) => void): () => void` — scan without service filter, accept names starting with `A.LooK`, `A.Look` or `ENGO` (case-insensitive), dedupe by id.
  - `connectGlasses(deviceId: string, handlers: { onDisconnected: () => void }): Promise<{ sendScreen(frames: Uint8Array[]): Promise<void>; close(): void }>` — connect (10 s timeout), discover, `requestMTUForDevice(id, 247)` (fall back to 23 on error), monitor flow characteristic, write each frame's chunks with response; when flow value `0x02` is seen, await `0x01` before the next write.

- [ ] **Step 1: Write failing tests** in `src/utils/latestSender.test.ts`:
  - push A, push B, push C while A's send is pending → sends are exactly [A, C].
  - a rejecting `send` does not throw from `push`, and the next `push` still sends.

- [ ] **Step 2: Run** `npx tsx --test src/utils/latestSender.test.ts` → FAIL.

- [ ] **Step 3: Implement** `latestSender.ts`, then `bleManager.ts` (move code), update `heartRateMonitor.ts` to import from it, then `engoGlasses.ts` per the interfaces above.

- [ ] **Step 4: Run** `npm test` and `npm run typecheck` → PASS / 0 errors.

- [ ] **Step 5: Commit** `feat: add Engo glasses BLE service with shared BleManager`

### Task 3: Settings, pairing card, hook and wiring

**Files:**
- Modify: `src/types/workout.ts` (add `glassesDevice: HeartRateDevice | null` to `AppSettings`, doc comment "Paired Engo/ActiveLook glasses, reconnected automatically.")
- Modify: `src/storage/workoutRepository.ts:298-312` (`glassesDevice: null` in `DEFAULT_SETTINGS`)
- Create: `src/hooks/useEngoGlasses.ts`
- Create: `src/components/GlassesCard.tsx` (modelled on `src/components/HeartRateCard.tsx`)
- Modify: `src/screens/SettingsScreen.tsx` (render `<GlassesCard glasses={glasses} />` under `HeartRateCard`; new prop `glasses: GlassesState`)
- Modify: `App.tsx` (call the hook, pass state to `SettingsScreen`)

**Interfaces:**
- Consumes: Task 1 `buildGlassesScreen`, `GlassesMetrics`; Task 2 `connectGlasses`, `scanGlasses`, `createLatestSender`, `bluetoothProblem`, `requestBluetoothPermissions`.
- Produces:
  - `type GlassesStatus = 'off' | 'searching' | 'connected'`; `interface GlassesState { status: GlassesStatus; problem: string | null }`
  - `useEngoGlasses(device: HeartRateDevice | null, metrics: GlassesMetrics | null): GlassesState` — reconnect after 5 000 ms like `useHeartRateMonitor`; every 1 000 ms while connected push `buildGlassesScreen(metrics)` through `createLatestSender`; `metrics` is `null` when `tracker.status === 'idle'`.
  - In `App.tsx`, metrics come from `tracker` plus `heartRate.bpm` and `summarizeHeartRate(tracker.route)?.avgHeartRate`, with pulse fields only set when `settings.heartRateDevice` is non-null.

- [ ] **Step 1: Implement** the settings field and default, then `useEngoGlasses`, `GlassesCard` (Swedish copy: title `Engo-glasögon`, buttons `Sök glasögon` / `Glöm`, statuses `Ansluten` / `Söker…` / problem text), Settings and App wiring.

- [ ] **Step 2: Run** `npm test`, `npm run typecheck`, `npm run lint`, `npx expo-doctor` → all pass, lint 0 warnings.

- [ ] **Step 3: Build and install on S23** (`android\gradlew.bat assembleRelease`, `adb install -r`), open Inställningar → screenshot shows the `Engo-glasögon` card; app launches without crash.

- [ ] **Step 4: Commit** `feat: pair Engo glasses and mirror live metrics`

- [ ] **Step 5: Manual check with glasses (user):** pair, start a run, numbers update every second, text orientation/position correct, unplug strap mid-run shows `--`, walk out of range and back reconnects. Calibrate `GLASSES_ROTATION` and coordinates from the result.
