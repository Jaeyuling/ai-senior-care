# 마음거울 (Maum Mirror) — hackathon app

AI smart-mirror web app for elderly Koreans living alone: greets them, checks medication, reads mood from face + speech, short conversation, umbrella/weather tips, sends a summary to linked guardians (same app, guardian role).

## Rules for you (Claude Code)
- **`docs/contracts.md` is law.** Never change a function name, argument, return shape, event, DOM id, or API request/response defined there. If a change seems needed, stop and tell the user instead.
- Every module already exists as a working STUB with the right signatures. Replace the inside, keep the outside.
- Reply to the user in Korean. Keep replies short.
- Credits are limited. Read ONLY the docs file(s) the task names. Never read all of `docs/`.
- Do one task at a time. Don't refactor or add features that weren't asked.
- Plain HTML/CSS/vanilla JS (ES modules), no build tools, no frameworks, no npm.
- Never put API keys in frontend code or commit `.env`.

## Stack
- `server.py`: Python Flask. Serves `static/`, proxies APIs so keys stay server-side.
  - `POST /api/llm` body `{kind:"A"|"B"|"C", system, user}` → OpenRouter chat.completions, model from `.env` `APP_MODEL` (a cheap model, ~$0.1–0.3 per 1M tokens), `max_tokens` A60/B90/C120, `response_format={"type":"json_object"}`, timeout 8s. Use the `openai` SDK with `base_url="https://openrouter.ai/api/v1"` (app) — note Claude Code itself uses `https://openrouter.ai/api`. Returns `{text, usage:{in,out}}` or `{error, code}`. On 429/529 retry once after 1 s; on 401/402/403/404 don't retry (402 = credits gone → frontend switches to fixed sentences for the rest of the session).
  - `GET /api/today` → fetches all public data once per day (see below), caches to `data/cache/YYYYMMDD.json`, returns one compact JSON. Any source that fails falls back to its file in `data/samples/`. Never send raw public data to the LLM.
  - `GET /api/credit` → OpenRouter `GET /api/v1/key`, returns remaining USD (costs no tokens).
- `.env` (see `.env.example`): OpenRouter key, one key per public API, `APP_MODEL`, `NX`, `NY`, `AIR_STATION`, `REGION`.
- Run: `python server.py` → http://localhost:5000 (Chrome only: speech + camera need localhost/HTTPS).

## Public data (docs/22)
| source | key in .env | sample file | used for |
|---|---|---|---|
| KMA short-term forecast (기상청 단기예보) | `KMA_KEY` | `data/samples/weather.json` | umbrella, cold/heat (docs/05) |
| AirKorea real-time air quality (에어코리아) | `AIR_KEY` | `data/samples/air.json` | mask tip |
| Seoul cultural events (서울 문화행사 culturalEventInfo) | `SEOUL_KEY` | `data/samples/culture.json` | outing HINT |
| Infectious disease (감염병) | `DISEASE_KEY` | `data/samples/disease.*` | hand-washing tip |
| Local gov welfare (지자체복지) | `WELFARE_KEY` | `data/samples/welfare_local.*` | welfare HINT |
| Central gov welfare (중앙부처복지) | `WELFARE_KEY` | `data/samples/welfare_central.*` | welfare HINT |
Request URLs are in `data/sources.md`. Samples can be large: read only the first ~40 lines.

## Files (one module per file, owner in brackets)
One app, two roles: `index.html` start screen asks senior or guardian (docs/contracts.md §5). A guardian can link many seniors by 6-digit code.
| file | role | spec |
|---|---|---|
| `server.py` [③] | API, seniors/guardians/link, alerts, absence check, public data, LLM proxy | contracts §3–6, docs/22 |
| `static/index.html` [③] | start screen: role pick, senior register (shows code), guardian register | contracts §5 |
| `static/guardian.html`, `static/manifest.json` [③] | guardian mode: many seniors, cards, detail, message, away, alerts (browser notification + banner + vibrate). **Not KakaoTalk.** | contracts §5, §6 |
| `static/js/store.js` [③] | the only client→server channel + identity in localStorage | contracts §2 |
| `static/mirror.html`, `static/css/mirror.css` [①] | mirror screen for the senior | docs/03, contracts §8 |
| `static/js/speech.js` [①] | TTS/STT wrapper | docs/14 |
| `static/js/flow.js` [①] | state machine, reads guardian messages | docs/02, docs/04 |
| `static/js/vision.js` [②] | MediaPipe face → valence, people, fall | docs/10 |
| `static/js/llm.js` [②] | `/api/llm`, JSON parse, tokens, fallback | docs/09, 11–13 |
| `static/js/risk.js` [②] | 3-level risk + emergency | docs/18 |
| `static/js/phrases.js` [④] | fixed sentences + morning phrases | docs/06, 07 |
| `static/js/rules.js` [④] | keyword classification | docs/08 |
| `static/js/weather.js` [④] | forecast → umbrella/temperature sentences | docs/05 |
| `static/js/demo.js` [④] | demo panel (key `D`) | docs/16, contracts §7 |
| `static/js/bus.js` | event bus (done) | contracts §1 |
Edit only the files of the role the user tells you. If another file must change, stop and say so.

## Must-keep behaviors
- Conversation is LLM-led (kind M, max 8 turns); fixed sentences only when the LLM fails.
- Mic OFF while TTS speaks; start listening 0.3 s after TTS ends.
- Any LLM/API failure → fixed sentence from `phrases.js`, never freeze.
- Subtitles mirror every spoken sentence (large font).
- 1+ day without the mirror seeing a senior → server creates an `absence` alert shown to every guardian linked to that senior (docs/contracts.md §6).
- Polite Korean (존댓말) only.
