# Run4fun - Development Guidelines & Rules

This is an Expo/React Native mobile application built with TypeScript, inspired by Runkeeper with external REST API and Webhook capabilities.

## graphify

This project has a local knowledge graph at `graphify-out/` with god nodes, community structure, and cross-file relationships.

Rules:
- `graphify-out/` is generated locally and is in `.gitignore`. When missing, run `graphify update .` to build it.
- For codebase questions, first run `graphify query "<question>"` when `graphify-out/graph.json` exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts.
- If `graphify-out/wiki/index.md` exists, use it for broad navigation instead of raw source browsing.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code files, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Development Commands

Always use `npx expo install <package>` instead of `npm install` when adding React Native / Expo packages.

```bash
npm test              # Run unit tests (tsx --test)
npm run typecheck     # TypeScript strict type check (tsc --noEmit)
npm run lint          # Expo ESLint check
npx expo-doctor       # Diagnose dependency and config issues
npm start             # Start Expo development server
npm run web           # Start Expo web target
```

## Quality Gates & Verification

Before committing or declaring any task done:
1. `npm test` MUST pass with 0 failures.
2. `npm run typecheck` MUST pass with 0 errors.
3. `npm run lint` MUST pass with 0 errors and 0 warnings.
4. `npx expo-doctor` MUST pass.

## Git & Secrets Workflow

- **Remote:** https://github.com/anderssjoeberg75/run4fun (`origin main`)
- Always inspect `git status` before committing.
- Pull latest changes with `git pull --rebase origin main`.
- Use Conventional Commits: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`.
- Push to GitHub with `git push origin main`.
- **Zero Secrets:** Never commit real or mock API keys, tokens, or webhook secrets.

## Ponytail Mode (Senior Pragmatism)

- Solve root causes, not symptoms.
- YAGNI: Do not add unrequested abstractions or dependencies.
- Reuse existing helpers and utilities.
- Write minimum necessary code that works cleanly.

## OmniRoute Integration

- For any LLM/AI services or external intelligent features, connect to OmniRoute at `http://192.168.107.15:20128/v1` using `auto/best-coding` or `auto/best-reasoning`.
