# Automatisk uppladdning till GitHub

Koden ligger i det privata repot https://github.com/anderssjoeberg75/run4fun (remote `origin`).

När ändringar har gjorts, testats och verifierats i projektet:
1. Gör alltid `git status` för att kontrollera alla ändrade och nya filer.
2. Hämta eventuella nya ändringar med `git pull --rebase origin main`.
3. Lägg till alla relevanta filer med `git add <filer>`.
4. Skapa en tydlig commit med konventionellt format (`feat:`, `fix:`, `refactor:`, `test:`, `chore:`).
5. Pusha ändringarna till GitHub med `git push origin main`.
6. Skriv eller checka ALDRIG in riktiga API-nycklar, lösenord eller webhook-secrets i koden.
