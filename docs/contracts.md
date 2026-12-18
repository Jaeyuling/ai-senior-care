# 마음거울 통합 계약서 (Interface Contract)

**이 문서가 유일한 기준입니다.** 함수 이름, 인자, 반환값, 데이터 형식, API 요청·응답을 여기서 확정하고 시작합니다.
- 각 모듈은 처음부터 **스텁(가짜 데이터를 돌려주는 껍데기)** 으로 저장소에 들어 있습니다. 모두가 0분부터 남의 모듈을 부를 수 있습니다.
- 담당자는 **겉(이름·인자·반환 형식)은 그대로 두고 속만** 진짜로 바꿉니다.
- 계약을 바꿔야 하면: 단톡방에 제안 → 영향받는 담당자 동의 → 이 문서 먼저 수정 → 코드 수정. 혼자 바꾸지 않기.

---

## 0. 공통 규칙

| 항목 | 규칙 |
|---|---|
| 모듈 | `static/js/*.js`, ES module, **named export만** (`export function ...`) |
| 시각 | 저장·전송은 **epoch 밀리초 숫자** `ts` (예: `1766012345678`). 화면 표시만 "오전 7시 12분" |
| 날짜 | 문자열 `"YYYYMMDD"` (예: `"20261218"`) |
| 표정 점수 `v` | 정수 0~100 (높을수록 밝음) |
| 기분 `mood` | 정수 0~9 (LLM `m` 값 그대로). 대시보드 표시는 `mood*11` |
| 위험 단계 `level` | 0 정상 · 1 주의 · 2 경고 · 3 응급 |
| 없는 값 | `null` (빈 문자열·undefined 쓰지 않기) |
| 비동기 | 네트워크·음성은 모두 `Promise`. **절대 throw 하지 않고** 실패는 `null` 또는 `{error}`로 반환 |
| 서버 응답 | 항상 HTTP 200 + JSON. 실패는 `{"error": "...", "code": 숫자}` |

---

## 1. 이벤트 버스 — `bus.js` (① 소유, 이미 완성)
모듈끼리 직접 부르지 않고 이벤트로 알립니다.

```js
export function on(name, fn)      // 구독
export function off(name, fn)
export function emit(name, data)  // 발행
```

| 이벤트 | 보내는 쪽 | data | 받는 쪽 |
|---|---|---|---|
| `face` | vision ② | `FaceFrame` (아래) · 초당 5회 | flow ①, 화면 |
| `face:arrive` | vision ② | `{ts}` · 1.5초 이상 정면 유지 시 1번 | flow ① |
| `face:leave` | vision ② | `{ts}` · 15초 이상 안 보일 때 1번 | flow ① |
| `fall` | vision ② / demo ④ | `{ts}` | flow ① → risk ② |
| `speak:start` / `speak:end` | speech ① | `{text}` | 화면 자막, vision(말하는 중 표정 무시) |
| `tokens` | llm ② | `{in, out, calls}` (누적) | 화면 토큰 카운터 |
| `thinking` | llm.js ② | `true` \| `false` | LLM 응답 대기 중. true 동안 llm.js 가 `#subtitle` 에 '…' 를 깜빡이고, 답이 오면 false 와 함께 '…' 일 때만 지움 |
| `demo` | demo ④ | `{key, value}` (아래 7장) | flow ①, vision ②, weather ③ |

```js
// FaceFrame
{ v: 48, face: "dark", change: -15, people: 1, present: true, ts: 1766012345678 }
// face: "smile" | "bright" | "neutral" | "tired" | "dark"
// change: 직전 대화 턴 시작 시점 대비 v 변화 (정수)
```

---

## 2. 프론트 모듈

### phrases.js (④)
```js
export const P = { ... }               // 문장 사전 (키 목록은 아래)
export function fill(text, vars)       // "{호칭}" 등 치환 → string
export function pick(list)             // 배열에서 무작위 1개(직전과 다른 것) → string
export function pickPhrase(ctx)        // 아침 한마디 → { id: "g3", text: "..." }
```
`P`의 키 (값은 string 또는 string[]):
```
greet.morning[] greet.afternoon[] greet.guest
med.ask med.yes med.no med.unclear med.recheck
mood.ask[] mood.pos[]
aizuchi[]
reask.again reask.confirm reask.choose
daily.goOut daily.comeBack daily.sleep daily.stop daily.secret daily.camOff daily.thanks daily.away
close.basic close.extended close.noResponse
fail.llm
emergency.check emergency.noResponse
absence.call absence.back
```
`pickPhrase(ctx)`의 ctx:
```js
{ moodLow: false, weather: { rain: true, snow: false, clear: false },
  month: 12, weekday: 4,              // 0=일
  familyEvent: null,                  // 또는 { name: "민지", type: "birthday" | "visit" }
  stats: { med7: true, faceUp10: false, out3: false, streak: 12, smiles: 3 },
  recentIds: ["g1", "w2"] }           // 최근 14일 사용 id
```

### rules.js (④)
```js
export function classify(text, state) // → { type: string }
// state: "MED" | "MOOD" | "EXTEND" | "IDLE"
// type:  "EMERGENCY" | "STOP" | "REPEAT" | "SECRET" | "CAM_OFF" | "AWAY"
//      | "GO_OUT" | "COME_BACK" | "SLEEP" | "RISK"
//      | "MED_YES" | "MED_NO" | "MOOD_POS" | "MOOD_NEG" | "OTHER"
export function isShortPositive(text) // MOOD_POS 이고 20자 미만 → boolean
```
`AWAY` = "여행 가", "며칠 집 비워", "자식 집에 가" (부재 모드).

### weather.js (④)
```js
export function weatherLines(today)   // today = /api/today 응답
// → { lines: ["오늘 오후 3시쯤부터 비가 온대요. 나가실 때 우산 꼭 챙기세요."],   // 최대 2개
//     icon: "umbrella" | "umbrella-small" | "snow" | "cold" | "hot" | "mask" | "sun" | "cloud",
//     goOutLine: "비 온대요, 우산 챙기셨죠?" | null,
//     ctx: { rain: true, snow: false, clear: false } }       // pickPhrase 에 그대로 전달
```

### speech.js (①)
```js
export async function initSpeech()             // [켜기] 클릭 안에서 호출 → true | false
export async function speak(text, opts = {})   // opts.rate 기본 0.85 → 끝나면 resolve (값 없음)
export async function listen(opts = {})        // opts.timeout 기본 8000 → "인식된 글" | null(무응답·오류)
export function stopAll()
```

### vision.js (②)
```js
export async function startVision(videoEl)     // → true | false (카메라 거부·모델 실패 시 false, 앱은 계속)
export function sessionSummary()               // → { avg: 48, min: 30, max: 68, smiledAt: "바다" | null }
export function markTurn(text)                 // 대화 턴마다 호출: change 기준점 갱신 + 가장 웃은 발화 기록
export function resetSession()
export function setOverride(mode)              // "real" | "smile" | "dark" (시연용)
```

### llm.js (②) — 프롬프트 문자열은 llm.js 안에만 둡니다
```js
export async function ask(kind, input)  // → 아래 출력 객체 | null (실패·8초 초과·크레딧 소진)
export function tokens()                // → { in: 0, out: 0, calls: 0 }
export function isDisabled()            // 402 받은 뒤 true
```
맞장구 소리는 2.5초 넘게 걸릴 때만 '잠깐만요~' 한 번 (phrases.js 의 aizuchi 는 더 이상 쓰지 않음).
| kind | input (flow가 넘김) | 출력 |
|---|---|---|
| `"A"` | `{ face: "dark", change: -15, trendDown: true, answer: "그냥 그래 잠을 못 잤어" }` | `{ r: "...", m: 3, x: 1, c: "s" }` |
| `"B"` | `{ face: "dark", change: -12, hint: "회상-자녀와 갔던 곳" \| null, history: [{ who: "M" \| "A", text: "..." }], answer: "..." }` | `{ r: "...", m: 3, k: 1, e: 0 }` |
| `"C"` | `{ moodLabel: "low", trendDown: true, smiledAt: "바다" \| null, utterances: ["...", "..."] }` | `{ h: "...", s: "...", t: "..." }` |
| `"M"` | `{ history: [{ who: "me" \| "user", text: "..." }] (최근 6개), ctx: { name, time, weather: ["..."], umbrella: bool, med: "약 이름", medDone: bool, message: "..." \| null, face: "dark" \| "neutral" \| "smile", turn: 숫자, todo: ["weather" \| "med"], urgent: bool, air: "..." \| null, event: { name, place } \| null, welfare: { name, summary } \| null } }` | `{ r: "...", m: 0~9 \| null, med: "Y" \| "N" \| null, end: 0 \| 1, risk: 0~3, did: ["weather" \| "med"] }` |
- `M`(대화 주도): 최대 8턴. 실패 시 `null` → 고정 문장(phrases.js)으로 대체. `r` 은 말할 문장, `m` 은 기분 점수, `med` 는 복용 여부 답, `end` 1 이면 대화 종료, `risk` 는 0 없음 ~ 3 응급.
- `M` ctx 추가 필드 (모두 `/api/today` 값에서 만든 것, 원본 공공데이터는 넣지 않음):
  - `todo`: 아직 말하지 않은 필수 할 일 배열 (`"weather"` | `"med"`). 비면 `[]`.
  - `urgent`: `true` 면 이번 턴 `r` 에서 `todo` 를 꼭 말해야 함.
  - `air`: 미세먼지 등급 문장 또는 `null`.
  - `event`: `{ name, place }` 문화행사 1개 또는 `null` (외출 힌트용).
  - `welfare`: `{ name, summary }` 복지 1개(이름 + 한 줄 요약) 또는 `null` (힌트용).
- `M` 출력 `did`: 이번 턴 `r` 에서 실제로 한 필수 할 일 배열 (예: `["weather"]`). 없으면 `[]`. flow 가 이 값으로 `todo` 를 줄임.
- `c`: 걱정 코드 문자열 (`s` 수면 · `e` 식욕 · `p` 통증 · `l` 외로움 · `f` 피곤), 없으면 `""`
- `k`: 0 없음 · 1 기분 낮음 · 2 자해 표현 · 3 응급 증상 / `x`, `e`: 0 또는 1
- llm.js가 출력 키와 타입을 검사하고, 틀리면 `null`.

### risk.js (②)
```js
export function evaluate(record, history)   // → { level: 0~3, reasons: ["mood3dDown", ...] }
export async function runEmergency()        // 화면 #emergency 에 10초 카운트다운 + 음성 확인
                                            // → "ok"(괜찮아) | "timeout"(무응답)
```
reasons 값: `"mood3dDown" | "medMissed" | "concernRepeat" | "lowMood" | "riskTalk" | "mood3dLow" | "medMissed3d" | "emergency" | "fall"`

### store.js (③) — 서버와 통신하는 유일한 창구. seniorId·guardianId 는 store 가 알아서 붙임
```js
// 신원 (localStorage "maum.senior" / "maum.guardian" / "maum.lastRole")
export function identity()                 // → { role: "senior" | "guardian" | null, seniorId: "s1" | null, guardianId: "g1" | null }
export async function registerSenior(name)  // POST /api/seniors → { seniorId, code } (저장까지)
export async function registerGuardian(name)// POST /api/guardians → { guardianId } (저장까지)
export async function link(code)            // POST /api/link → { ok, seniorId, name } | { error }
export function forget(role)                // 역할 바꾸기 (시연용)
// 어르신(거울) 쪽
export async function getToday()            // GET /api/today?seniorId= → Today
export async function getSettings()         // GET /api/settings?seniorId= → Settings (메모리 캐시)
export async function saveSession(record)   // POST /api/record → { ok, level }
export async function seen()                // POST /api/seen (1분에 1번까지 내부 제한)
export async function sendAlert(alert)      // POST /api/alerts
export async function getMessages()         // GET /api/messages?seniorId=&since= → Message[] (새 것만)
export function local()                     // 오늘 상태: { date, greeted, med: {morning, evening}, phraseIds: [], secret: false }
export function saveLocal(patch)
// 보호자 쪽 (seniorId 를 인자로)
export async function mySeniors()           // GET /api/guardians/<gid>/seniors → SeniorCard[]
export async function getAlerts(since)      // GET /api/alerts?guardianId=&since= → Alert[] (내 어르신 전부)
export async function getHistory(seniorId, days)       // GET /api/history → Record[]
export async function getSettingsOf(seniorId)          // GET /api/settings → Settings
export async function updateSettings(seniorId, patch)  // POST /api/settings → { ok }
export async function sendMessage(seniorId, text)      // POST /api/messages → { ok }
```

### flow.js (①) — 위 모듈을 조립하는 곳, 외부로 내보내는 것
```js
export async function start()               // [켜기] 후 호출
export function getState()                  // → "NIGHT" | "IDLE" | "WAKE" | "GREET" | "MED" | "MOOD" | "EXTEND" | "PHRASE" | "CLOSE" | "EMERGENCY"
```

### demo.js (④)
`D` 키 패널. 직접 다른 모듈을 고치지 않고 **`emit("demo", {key, value})` 와 서버 `/api/demo` 만** 사용 (7장).

---

## 3. 서버 API (③)

모든 응답은 JSON, HTTP 200. 실패는 `{"error": "<종류>", "code": <숫자>}`. **어르신 관련 API는 모두 `seniorId` 필요.**

### 계정 · 연결
| 요청 | 응답 |
|---|---|
| `POST /api/seniors` `{ "name": "순자" }` | `{ "seniorId": "s3", "code": "482913" }` (6자리 연결 코드) |
| `POST /api/guardians` `{ "name": "민지" }` | `{ "guardianId": "g2" }` |
| `POST /api/link` `{ "guardianId": "g2", "code": "482913" }` | `{ "ok": true, "seniorId": "s3", "name": "순자" }` · 틀리면 `{ "error": "code", "code": 404 }` |
| `GET /api/guardians/<gid>/seniors` | `{ "seniors": [ SeniorCard ] }` |

```json
// SeniorCard
{ "seniorId": "s1", "name": "순자 님", "level": 1, "lastSeen": 1766012345678,
  "todayMood": 3, "medToday": "Y" | "N" | null, "unread": 2, "away": false }
```
**시연용 기본 데이터**: 서버를 처음 켜면 어르신 `s1 순자 님(코드 111111)`, `s2 영수 님(코드 222222, 최근 14일 기록 있음)`, 보호자 `g1 민지(s1·s2 연결)`가 들어 있음.

### GET /api/today?seniorId=s1
```json
{
  "date": "20261218",
  "weather": { "umbrella": "yes", "rainFrom": 15, "rainNow": false, "snow": false,
               "tmin": -3, "tmax": 4, "sky": "cloudy" },
  "air": { "grade": 3 },
  "event": { "name": "종로 어르신 노래교실", "place": "종로노인복지관", "date": "20261218", "free": true },
  "disease": { "name": "인플루엔자" },
  "welfare": [ { "id": "w1", "name": "기초연금", "target": "만 65세 이상",
                 "summary": "소득 기준에 맞으면 매달 연금 지급", "contact": "주민센터",
                 "tags": ["money"] } ],
  "source": { "weather": "live", "air": "sample", "event": "live", "disease": "sample", "welfare": "sample" }
}
```
- `umbrella`: `"yes" | "maybe" | "no"` · `rainFrom`: 시(0~23) 또는 `null` · `sky`: `"clear" | "cloudy" | "overcast"`
- `air.grade`: PM10·PM2.5 중 나쁜 쪽 (1 좋음 · 2 보통 · 3 나쁨 · 4 매우나쁨)
- `event`, `disease`: 없으면 `null` · `welfare`: 노년 대상만 최대 5개, `tags`: `"money" | "lonely" | "work" | "safety" | "health"`
- 공공데이터는 지역(`settings.region`)별로 하루 1번 캐시

### POST /api/llm
요청 `{ "kind": "A", "system": "...", "user": "..." }`
응답 `{ "text": "{\"r\":\"...\",\"m\":3,\"x\":1,\"c\":\"s\"}", "usage": { "in": 152, "out": 31 } }`
실패 `{ "error": "credit", "code": 402 }` — error: `"auth"(401) | "credit"(402) | "forbidden"(403) | "model"(404) | "rate"(429) | "overload"(529) | "timeout" | "unknown"`
`.env` 의 `LLM_MOCK=1` 이면 OpenRouter 를 부르지 않고 가짜 답 (크레딧 0)

### POST /api/tts
`{ "text": "..." }` → `audio/mpeg` (ElevenLabs, data/tts_cache 재사용). 실패하면 `{ error, code }` + 같은 상태코드 → speech.js 가 브라우저 음성으로 대체.

### GET /api/credit
`{ "remaining": 31.42, "limit": 35 }`

### GET /api/status
`{ "mock": true, "model": "모델명" }` — `mock` 은 `.env` 의 `LLM_MOCK=1` 여부. 화면의 "AI 실제/가짜" 표시용 (크레딧 0).

### GET /api/settings?seniorId= · POST /api/settings?seniorId=
```json
{ "name": "순자 님", "guardianName": "따님",
  "meds": [ { "name": "혈압약", "time": "08:00" }, { "name": "혈압약", "time": "19:00" } ],
  "region": "종로구", "usualFirstSeen": "06:40",
  "familyEvents": [ { "date": "20261220", "name": "민지", "type": "birthday" } ],
  "away": false }
```
POST는 바꿀 키만 (예: `{ "away": true }`) → `{ "ok": true }`. 보호자 모드에서 약·호칭·부재 모드를 바꿀 때 사용.

### POST /api/seen
`{ "seniorId": "s1", "ts": 1766012345678 }` → `{ "ok": true }`

### POST /api/record
`{ "seniorId": "s1", "record": Record }` → `{ "ok": true, "level": 1 }`

### GET /api/memory?seniorId=s1
`{ "items": [ { "date": "20261218", "text": "리포트 h + s (60자 이내)" } ] }` 최근 리포트 최대 3개, 최신순. store.memory() → 실패하면 `[]`, flow 가 `ctx.memory`(문자열 배열)로 `ask("M")` 에 전달.

### GET /api/history?seniorId=s1&days=14
`{ "records": [ Record, ... ] }` (오래된 것부터)

### GET /api/alerts?guardianId=g1&since=<ts> · POST /api/alerts
```json
{ "alerts": [ { "id": "a17", "seniorId": "s1", "seniorName": "순자 님", "ts": 1766012345678,
                "level": 2, "type": "absence",
                "title": "순자 님이 하루 동안 마음거울을 쓰지 않으셨어요",
                "body": "마지막 확인: 12월 17일 07시 12분. 전화 한 통 드려 보세요.",
                "action": "call", "read": false } ] }
```
- `type`: `"report" | "mood" | "med" | "absence" | "back" | "risk" | "emergency"` · `action`: `"call" | "care" | null`
- POST 요청 `{ seniorId, type, level, title, body, action }` → `{ "ok": true, "id": "a18" }`

### 안부 메시지 (보호자 → 거울)
| 요청 | 응답 |
|---|---|
| `POST /api/messages` `{ "seniorId": "s1", "from": "민지", "text": "엄마 저녁에 전화할게요" }` | `{ "ok": true }` |
| `GET /api/messages?seniorId=s1&since=<ts>` | `{ "messages": [ { "id": "m3", "ts": ..., "from": "민지", "text": "..." } ] }` |
거울은 대기 중일 때 30초마다 확인 → 새 메시지가 있으면 다음 얼굴 감지 때 "민지 님이 메시지를 보냈어요. '엄마 저녁에 전화할게요'" (LLM 0회)

### POST /api/demo (시연용)
`{ "key": "timeOffsetHours", "value": 24 }` · `{ "key": "weather", "value": "rain" | "snow" | "clear" | "dust" }` · `{ "key": "reset" }` → `{ "ok": true }`

---

## 4. 데이터 형식

### Record (대화 1회 = 1개, 하루 여러 개 가능)
```json
{
  "date": "20261218", "ts": 1766012345678, "kind": "morning" | "extra",   // POST 할 때는 { seniorId, record } 로 감쌈
  "med": { "name": "혈압약", "status": "Y" | "N" | null },
  "mood": 3, "moodSource": "rule" | "llm" | null,
  "face": { "avg": 48, "min": 30, "max": 68 },
  "concerns": "sl",
  "extended": true, "turns": 4, "activities": ["공감", "회상"],
  "risk": 1, "welfare": "기초연금" | null,
  "noResponse": 0, "secret": false,
  "phrase": "c1",
  "utterances": ["잠을 못 잤어", "딸이 요즘 연락이 없어서"],
  "report": { "h": "...", "s": "...", "t": "..." } | null,
  "tokens": { "in": 1300, "out": 228 }
}
```
- `secret: true`인 발화는 `utterances`에서 빼고 보냅니다 (flow ① 책임).
- 서버는 `report`가 있으면 `type:"report"` 알림을 만들고, 없으면 템플릿 리포트를 만들어 알림을 만듭니다.

### 서버 저장소 (③ 전용)
`data/db.json` 하나:
```
{ seniors: { s1: { settings, code, lastSeen, absenceAlerted, records: [], messages: [] } },
  guardians: { g1: { name, seniorIds: ["s1", "s2"] } },
  alerts: [ Alert ], demo: { timeOffsetHours } }
```

---

## 5. 하나의 앱, 두 가지 역할

보호자 앱을 따로 만들지 않습니다. **같은 앱(같은 주소)** 을 처음 열 때 역할을 고릅니다.

```
index.html (시작 화면, ③)
  ├─ 처음: "누가 쓰시나요?"  [어르신 · 마음거울로 쓰기]  [보호자 · 가족/생활지원사]
  ├─ 어르신 → 부르는 이름 입력 → registerSenior → 6자리 연결 코드 크게 표시 → [시작] → mirror.html
  ├─ 보호자 → 이름 입력 → registerGuardian → guardian.html
  └─ 다음부터: maum.lastRole 로 바로 이동. 화면 맨 아래 작은 [역할 바꾸기]
mirror.html  (어르신 거울, ①)     신원: localStorage "maum.senior"   = { seniorId, code, name }
guardian.html (보호자 모드, ③)    신원: localStorage "maum.guardian" = { guardianId, name }
```
- 두 신원을 다른 키에 저장하므로 **같은 노트북의 창 두 개**(거울 창, 보호자 창)로 동시에 시연할 수 있습니다.
- `manifest.json`의 `start_url`은 `/` → 휴대폰 홈 화면에 설치하면 시작 화면이 역할에 맞게 이동.

### 보호자 모드 (여러 어르신)
| 화면 | 내용 |
|---|---|
| **내 어르신 목록** | SeniorCard 카드들: 이름, 상태 색(0 초록 · 1 노랑 · 2·3 빨강), 마지막 확인 시각, 오늘 기분·약, 안 읽은 알림 수. 맨 아래 **[+ 어르신 연결]** (6자리 코드 입력) |
| **어르신 상세** | 알림 목록 · 최근 14일 기분 막대 · 오늘 약·외출 · **[안부 메시지 보내기]** · 설정(호칭, 약 이름·시간, 부재 모드) · [전화하기] |
| **알림** | 5초마다 `getAlerts(since)` → 새 알림이면 브라우저 알림 + 상단 배너(어르신 이름 포함) + 진동. 배너를 누르면 그 어르신 상세로 |
- 시연: 보호자 창은 `localhost:5000/guardian.html`. 휴대폰에서 `http://` 로 열면 브라우저 알림은 막히고 배너만 뜸.
- 실서비스: 웹 푸시(서비스 워커) — 계획서에만.

## 6. 1일 이상 미사용 알림 (서버 ③)

서버가 `GET /api/alerts` 를 받을 때마다 **그 보호자에게 연결된 어르신마다** 판단합니다 (거울 기기가 꺼져 있어도 보호자 쪽에서 계속 확인됨). 알림은 그 어르신에게 연결된 **모든 보호자**에게 보입니다.
```
now = 현재시각 + demo.timeOffsetHours
if not settings.away and now - lastSeen >= 24시간 and 아직 이 lastSeen 으로 경고 안 보냄:
    alert(type="absence", level=2, action="call",
          title="{어르신 이름}이 하루 동안 마음거울을 쓰지 않으셨어요",
          body="마지막 확인: {lastSeen 표시}. 전화 한 통 드려 보세요.")
if now - lastSeen >= 3시간 (평소 첫 인사 시각 기준) and 오늘 아직 안 보임:
    alert(type="absence", level=1, action=null, title="아직 오늘 거울 인사 전이에요")   # 하루 1번
POST /api/seen 이 오면: lastSeen 갱신, 경고 상태였다면 alert(type="back", level=0, title="다시 확인됐어요")
```
- 거울 쪽(① flow): 마지막으로 보인 지 20시간이 지나면 30분마다 알림음 + `P.absence.call` (조용 모드 시간 제외).
- 부재 모드: 거울에서 `AWAY` 키워드 또는 보호자 앱 토글 → `POST /api/settings {"away": true}`. 얼굴이 다시 보이면 서버가 `away:false`.

## 7. 시연 모드 이벤트 (`demo` 이벤트의 key)
| key | value | 받는 쪽이 할 일 |
|---|---|---|
| `time` | `"07:00"` \| `"14:00"` \| `"23:00"` | flow: 시계·조용 모드 판단에 이 시각 사용 |
| `weather` | `"rain"` \| `"snow"` \| `"clear"` \| `"dust"` | store/weather: today 덮어쓰기 (+ 서버 `/api/demo`) |
| `moodTrend` | `"normal"` \| `"down"` | flow: trendDown 값 강제 |
| `face` | `"real"` \| `"smile"` \| `"dark"` | vision: `setOverride` |
| `reset` | `null` | flow·store: 오늘 기록 초기화 (+ 서버 `/api/demo`) |
| `llmOff` | `true` \| `false` | llm: 강제 비활성화 |
| `absence24h` | `null` | 서버 `/api/demo {timeOffsetHours: 24}` |
| `fall` | `null` | `emit("fall")` |

## 8. 거울 화면 요소 id (`mirror.html`, ① 소유 — 다른 모듈은 이 id로만 접근)
| id | 용도 | 쓰는 모듈 |
|---|---|---|
| `startBtn` | [마음거울 켜기] | flow |
| `talkBtn` | [대화 시작] — 대기(IDLE) 중에만 보임, 누르면 "마음아" 호출과 같이 대화 시작 | flow |
| `clock` | 시계·날짜 | flow |
| `weatherIcon` | 날씨 아이콘 (`data-icon` 속성에 weather.icon 값) | flow |
| `video` | 카메라 영상 (좌우 반전) | vision |
| `faceScore` | 표정 점수 작은 표시 | vision |
| `subtitle` | 큰 자막 | speech |
| `phrase` | 오늘의 한마디 | flow |
| `choices` | [맞아요][아니에요] 등 선택 버튼 자리 | flow |
| `btnMed` `btnOk` `btnHelp` | 하단 버튼 3개 | flow |
| `tokens` | 토큰 카운터 | llm (`tokens` 이벤트) |
| `emergency` | 응급 카운트다운 오버레이 | risk |
| `message` | 보호자 안부 메시지 표시 | flow |
| `devInput` | 개발용 글 입력창 (마이크 없이 대화 테스트, 시연 땐 숨김) | speech 스텁 |
