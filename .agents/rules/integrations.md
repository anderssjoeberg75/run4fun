# Riktlinjer för Externa Integrationer och OmniRoute

## REST API & Webhooks
- **Testning:** Använd lokala mock-servrar eller testmottagare (t.ex. `http://127.0.0.1:<port>`) för att verifiera anrop.
- **Säkerhet:** API-nycklar och webhook-hemligheter får aldrig hårdkodas i källkoden eller checkas in.
- **Kontrakt:** Webhook-paket (`workout.completed`, `workout.deleted`) ska strikt följa `IntegrationEventEnvelope` och `buildWorkoutPayload`.

## OmniRoute Integration (Alltid på)
- Vid behov av AI-assistans, analys av träningspass, LLM-coaching eller modell-anrop i Run4fun ska anslutning alltid ske mot OmniRoute på:
  - Base URL: `http://192.168.107.15:20128/v1` (OpenAI-kompatibel endpoint) eller port `20128` (Ollama-kompatibel).
  - Modellcombos: `auto/best-coding` för teknisk kodanalys och `auto/best-reasoning` för smart träningslogik och analys.
