# Run4fun API – design

Datum: 2026-11-30 · Storlek: projekt · Status: utkast för godkännande

## Syfte

Pass och inställningar ska sparas i databasen `run4fun` på `db.andrix.se`, inte bara i telefonen.
Appen kan inte prata direkt med MariaDB (lösenordet skulle ligga i appen och porten är stängd utåt),
så ett litet API på samma server som RoburformaAI står emellan.

## Mål

- Ett eget FastAPI-API för Run4fun på `app01` (192.168.101.102), driftsatt som RoburformaAI:
  systemd-tjänst, `127.0.0.1:8002`, egen nginx-sajt, egen databasanvändare.
- Appen laddar upp varje sparat, redigerat eller raderat pass och varje ändring av inställningarna.
- Pass som redan finns i telefonen laddas upp en gång (första synk).
- Inloggning med appens befintliga RoburformaAI-nyckel; ingen ny inloggning.

## Icke-mål (nu)

- Hämta pass från servern till en ny telefon (återställning). API:et har stöd för att lista och hämta,
  men appen använder det inte i första steget.
- Webbgränssnitt, statistik på servern, delning mellan användare.
- Ändringar i RoburformaAI.

## Anti-mål

- Appen får aldrig bli beroende av servern: utan nät eller utan RoburformaAI-inloggning sparas allt
  lokalt som i dag, och synken försöker igen senare.
- API:et får inte påverka RoburformaAI:s drift (egen tjänst, egen process, egen databasanvändare).
- Inga hemligheter i repot eller i appen.

## Begränsningar

- `app01`: Ubuntu 25.10, Python 3.13, nginx. RoburformaAI på `127.0.0.1:8001`, MCP på `:8090`.
- Extern trafik kommer via 192.168.101.3 (betrodd i `realip.conf`); den och publik DNS sköts av användaren.
- Databasen: MariaDB 11.8 på ext-db, schema i `db/schema.sql`. Klienten 11.8 läser inte `MYSQL_PWD`.
- RoburformaAI `GET /api/v1/external/status` (Bearer `hck_…`) returnerar `user_id` och scopes.

## Tillvägagångssätt

| Alternativ | Avvägning | Val |
|---|---|---|
| **A. Eget FastAPI-API** i Python, egen tjänst | Samma drift som RoburformaAI, oberoende uppdateringar | **Valt** |
| B. Bygga in i RoburformaAI | Färre tjänster, men två projekt kopplas ihop | Nej |
| C. Eget API i Node/TypeScript | Delar typer med appen, men ny runtime att sköta | Nej |

## Design

**Kod:** i Run4fun-repot under `api/` (FastAPI, `aiomysql` eller `PyMySQL` via en liten pool, pydantic-modeller
som speglar `src/types/workout.ts`, pytest). Driftsätts till `/opt/run4fun-api` (egen systemanvändare
`run4fun`, venv, `EnvironmentFile=/etc/run4fun/api.env` med DB-uppgifterna).

**Inloggning:** `Authorization: Bearer hck_…`. API:et frågar `http://127.0.0.1:8001/api/v1/external/status`,
tar `user_id` och skapar användaren första gången. Svaret cachas i minnet 5 minuter per nyckel (hashad).
Fel nyckel → 401. RoburformaAI nere → 503.

**Endpoints (JSON, samma fältnamn som appen):**

| Metod | Väg | Vad |
|---|---|---|
| GET | `/health` | Lever tjänsten och når databasen |
| GET | `/v1/settings` | Användarens inställningar (eller standardvärden) |
| PUT | `/v1/settings` | Spara alla inställningar |
| GET | `/v1/workouts` | Lista pass (utan rutt), nyast först |
| GET | `/v1/workouts/{id}` | Ett pass med rutt och kilometertider |
| PUT | `/v1/workouts/{id}` | Skapa eller ersätt ett pass (idempotent) |
| DELETE | `/v1/workouts/{id}` | Radera ett pass |

**Databas:** `users.email` byts mot `users.roburforma_user_id` (unik), eftersom RoburformaAI bara ger
`user_id`. Tabellerna är tomma, så ändringen görs i `db/schema.sql` och körs om.

**Appen:** en liten synkkö i telefonen. Spara/redigera/radera pass och ändra inställningar lägger en
uppgift i kön; kön skickas när appen har en RoburformaAI-nyckel och nät, och försöker igen vid nästa
start eller ändring. Första gången laddas alla lokala pass upp. Inställningar visar "Senast synkad".
API-adressen ligger i `app.json` (`extra.run4funApiUrl`).

**Nåbarhet:** nginx-sajt för `run4fun.roburformaai.app` på app01 → `127.0.0.1:8002`. Användaren lägger
till värdnamnet i DNS och i proxyn på 192.168.101.3.

## Lämnas åt byggaren

- Val mellan `aiomysql` och `PyMySQL`, poolstorlek, loggformat.
- Exakt format på "Senast synkad" i appen.

## Verifiering

- pytest för API:et mot en testdatabas (`run4fun_test` på ext-db) och med RoburformaAI mockad.
- Appens kvalitetskrav: `npm test`, `typecheck`, `lint`, `expo-doctor`.
- På servern: `/health` via `127.0.0.1:8002` och via nginx; ett riktigt pass från S23 hamnar i databasen.
