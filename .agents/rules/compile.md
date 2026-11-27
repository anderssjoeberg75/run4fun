# Verifiering och testning efter kodändringar

När kodändringar görs i Run4fun:
1. **Kör alltid enhetstester:**
   ```bash
   npm test
   ```
2. **Kör TypeScript typkontroll:**
   ```bash
   npm run typecheck
   ```
3. **Kör linter:**
   ```bash
   npm run lint
   ```
4. **Kontrollera Expo-miljö och beroenden:**
   ```bash
   npx expo-doctor
   ```
5. **CI är den auktoritativa kontrollen:**
   `.github/workflows/ci.yml` kör alla ovanstående steg samt gitleaks-kontroll på varje PR och push till `main`. En PR med röd CI ska inte mergas.
6. **Publicering / Git:**
   Följ reglerna i `github.md` – testa lokalt, gör `git add <filer>`, konventionell commit (`feat:`, `fix:`, etc.) och `git push origin main`.
