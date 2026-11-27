This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## graphify

This project can have a local knowledge graph at `graphify-out/` with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- `graphify-out/` is generated locally and is not in the repository (.gitignore). When it is missing, run `graphify update .` first if you want the graph.
- For codebase questions, first run `graphify query "<question>"` when `graphify-out/graph.json` exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- If `graphify-out/wiki/index.md` exists, use it for broad navigation instead of raw source browsing.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Quality Gates & Verification (Samma som HealthChat)

När kodändringar görs i Run4fun ska följande alltid köras och vara grönt:
1. `npm test` — Kör enhetstester
2. `npm run typecheck` — TypeScript typkontroll (`tsc --noEmit`)
3. `npm run lint` — Expo ESLint
4. `npx expo-doctor` — Diagnostik av beroenden och Expo SDK-kompatibilitet

CI på GitHub Actions (`.github/workflows/ci.yml`) är den auktoritativa kontrollen på varje PR och push.

## Expo Rules

- Read the major version of the `expo` package in `package.json`.
- Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
- Always use `npx expo install <package>` instead of `npm add` — resolves SDK-compatible versions.
- If `ios/` and `android/` directories do not exist, they are generated (CNG). Never edit native directories manually.
- Prefer recommended Expo modules over third-party libraries.

## Git Workflow

- Remote repository: https://github.com/anderssjoeberg75/run4fun (branch `main`).
- Kontrollera `git status` och hämta med `git pull --rebase origin main`.
- Skapa tydliga commits med Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`).
- Pusha till `origin main`.
- Inga hårdkodade hemligheter eller tokens får någonsin checkas in.

## OmniRoute Integration

- För alla LLM- eller AI-relaterade funktioner, använd OmniRoute på `http://192.168.107.15:20128/v1`.
