# 마음거울 (Maum Mirror)

독거 어르신이 거울 앞에서 안부를 나누고, 그 결과를 멀리 사는 보호자가 확인하는 AI 스마트 거울 웹앱입니다.
거울이 인사하고, 약 드셨는지 묻고, 표정과 말투로 기분을 살피고, 날씨·복지 정보를 곁들여 짧게 대화합니다. 보호자는 같은 앱의 보호자 모드에서 여러 어르신의 상태와 알림을 봅니다.

> 해커톤 프로젝트입니다. 완료된 것과 아직 아닌 것은 맨 아래 "구현 상태"에 구분해 적었습니다.

---

## 주요 기능

| 영역 | 내용 |
|---|---|
| 인사 · 호출 | 얼굴이 보이면 시간대에 맞춰 인사. 대기 중 "마음아"라고 부르거나 대화 시작 버튼으로 대화를 다시 시작. 밤에는 조용 모드 |
| 복약 확인 | 약 드셨는지 묻고 "먹었다 / 아직"을 규칙으로 분류 |
| LLM 주도 대화 | 최대 8턴의 짧은 대화(kind M). LLM이 실패할 때만 고정 문장 사용. 이전 대화는 `/api/memory`로 기억 |
| 표정 · 음성 | MediaPipe Face Landmarker로 표정(valence)·사람 수·쓰러짐 감지, 음성 인식(STT)·합성(TTS) |
| 음성 출력 | ElevenLabs TTS(`/api/tts`, 캐시). 키가 없으면 브라우저 TTS. 말하는 동안 마이크 OFF, 끝나고 0.3초 뒤 듣기 시작 |
| 자막 | 말하는 모든 문장을 큰 글씨 자막으로 표시. LLM 응답 대기 중에는 "…" 깜빡임, 2.5초 넘으면 "잠깐만요~" |
| 날씨 · 공공데이터 | 기상청 예보로 우산·추위·더위, 에어코리아로 마스크, 문화행사·감염병·복지 정보를 힌트로 사용 |
| 위험 판단 | 3단계 위험 판정 + 응급("살려", "쓰러" 등 / 쓰러짐 감지) 화면 |
| 보호자 모드 | 여러 어르신 카드(6자리 코드로 연결), 상세 기록, 안부 메시지 전송, 외출(부재) 설정, 알림(브라우저 알림 + 배너 + 진동), PWA manifest |
| 미사용 알림 | 1일 이상 거울이 어르신을 못 보면 서버가 `absence` 알림을 만들어 연결된 모든 보호자에게 표시 |
| 시연 모드 | `D` 키로 패널을 열어 시각·날씨·표정·쓰러짐·+24시간 등을 재현 (시뮬레이션) |

---

## 기술 스택

- **서버:** Python 3, Flask (`server.py`) — 정적 파일 서빙, API 프록시(키는 서버에만), 저장(`data/db.json`)
- **프런트엔드:** 순수 HTML / CSS / JavaScript (ES 모듈). 빌드 도구·프레임워크·npm 없음
- **LLM:** OpenRouter (`openai` SDK, `base_url=https://openrouter.ai/api/v1`), 저가 모델 1개(`APP_MODEL`), JSON 출력
- **브라우저 기능:** Web Speech, 카메라 + MediaPipe(CDN). **Chrome 전용**, localhost 또는 HTTPS 필요
- **공공데이터:** 기상청, 에어코리아, 서울 문화행사, 감염병, 지자체·중앙부처 복지

---

## 설치 및 실행

요구 사항: Python 3.11 이상, Chrome.

```bash
git clone https://github.com/Jaeyuling/ai-senior-care.git
cd ai-senior-care

python3 -m venv .venv
source .venv/bin/activate
pip install flask requests openai python-dotenv

cp .env.example .env     # 열어서 값 채우기 (아래 참고)
python server.py
```

Chrome에서 http://localhost:5000 을 엽니다.

1. 시작 화면에서 **어르신** 또는 **보호자**를 고릅니다.
2. 어르신 등록 시 6자리 코드가 나옵니다. 보호자 화면에서 이 코드로 연결합니다 (보호자 한 명이 여러 어르신 연결 가능).
3. 거울 화면은 `/mirror.html`, 보호자 화면은 `/guardian.html` 입니다.

> macOS에서 5000번 포트를 AirPlay 수신이 쓰고 있으면 403이 날 수 있습니다. AirPlay 수신을 끄거나 `server.py`의 포트를 바꾸세요.

---

## .env 설정

`.env.example`을 복사해 `.env`로 만듭니다. **`.env`는 절대 커밋하지 않습니다** (`.gitignore`에 있음).

| 변수 | 설명 |
|---|---|
| `OPENROUTER_API_KEY` | OpenRouter 키 (서버 전용) |
| `APP_MODEL` | 대화에 쓸 저가 모델 ID |
| `LLM_MOCK` | `1`이면 LLM을 부르지 않고 가짜 답 (크레딧 0). 실제 대화는 `0`. 값이 없으면 `1`로 봄 |
| `KMA_KEY` | 기상청 단기예보 |
| `AIR_KEY` | 에어코리아 |
| `SEOUL_KEY` | 서울 문화행사 |
| `DISEASE_KEY` | 감염병 |
| `WELFARE_KEY` | 복지(지자체·중앙부처) |
| `NX`, `NY` | 기상청 격자 좌표 (기본: 종로구 `60`, `127`) |
| `AIR_STATION`, `REGION` | 에어코리아 측정소, 지역명 (기본: 종로구) |
| `ELEVEN_KEY`, `ELEVEN_VOICE` | (선택) ElevenLabs TTS 키와 목소리 ID. 없으면 브라우저 TTS. `.env.example` 참고 |

---

## API 요약

요청·응답 형식의 기준은 `docs/contracts.md` 입니다.

| 경로 | 용도 |
|---|---|
| `POST /api/seniors`, `/api/guardians`, `/api/link` | 어르신·보호자 등록, 6자리 코드로 연결 |
| `GET /api/guardians/<id>/seniors` | 보호자에 연결된 어르신 목록 |
| `POST /api/llm` | LLM 프록시. `kind` A/B/C/M, 최대 출력 토큰 A60 / B90 / C300 / M300. 402(크레딧 소진)면 프런트가 고정 문장으로 전환 |
| `GET /api/today` | 공공데이터를 하루 1번 받아 `data/cache/`에 저장하고 요약 JSON 반환. 실패한 소스는 샘플로 대체 |
| `GET /api/credit`, `/api/status` | 남은 크레딧(토큰 소모 없음), mock·모델 상태 |
| `POST /api/tts` | ElevenLabs 음성 합성 (`data/tts_cache/` 캐시) |
| `GET /api/memory` | 이전 대화 기억 |
| `/api/settings`, `/api/seen`, `/api/record`, `/api/history` | 어르신 설정·감지·일일 기록·이력 |
| `/api/messages`, `/api/alerts` | 보호자 안부 메시지, 알림 |
| `POST /api/demo` | 시연 모드 조작 |

---

## 공공데이터

원본은 LLM에 보내지 않습니다. 서버가 하루 한 번 받아 필요한 값만 정리해 `GET /api/today`로 줍니다. 요청 주소는 `data/sources.md`에 있습니다.

| 데이터 | 용도 | 키 | 비고 |
|---|---|---|---|
| 기상청 단기예보 | 우산, 추위·더위 | `KMA_KEY` | 실데이터 연동. 3시간마다 갱신 |
| 에어코리아 | 마스크 | `AIR_KEY` | 연동 코드 있음 |
| 서울 문화행사 | 외출 힌트 | `SEOUL_KEY` | 연동 코드 있음 |
| 감염병 | 손 씻기 | `DISEASE_KEY` | 연동 코드 있음 |
| 복지 | 복지 힌트(연금·돌봄 위주, 노년 대상) | `WELFARE_KEY` | 중앙부처 실데이터. 지자체는 실패 시 샘플 |

- 어떤 소스든 실패하면 `data/samples/` 샘플, 그것도 없으면 내장 스텁으로 대체합니다. 현재 저장소에 있는 샘플은 `weather.json` 하나입니다.
- 샘플 날씨는 "비 온다"고 말하지 않도록 비 정보를 비웁니다.
- 응답의 `source` 필드로 소스별 `live` / `sample`을 확인할 수 있습니다.

---

## 비용 절감 설계

1. **규칙이 먼저** (`rules.js`): 응급, 제어 말(그만·다시·카메라 끄기), 위험 말, 복약·기분 답은 키워드로 분류합니다. "안 아파" 같은 부정의 부정은 긍정으로 봅니다.
2. **짧은 출력:** 용도별 최대 출력 토큰을 제한합니다.
3. **실패 시 고정 문장** (`phrases.js`): LLM·API가 실패하거나 크레딧이 소진되면(402) 세션 끝까지 고정 문장으로 응답하고 절대 멈추지 않습니다. 최근 14일에 쓴 문장은 피합니다.
4. **사용량 확인:** 화면의 토큰 카운터와 `/api/credit`.

> 토큰 절감 비율은 아직 실측하지 않았습니다 (`docs/21_token_compare.md` 참고).

---

## 팀 역할

담당 구분은 `CLAUDE.md`와 `docs/contracts.md`를 따릅니다.

| 역할 | 담당 파일 |
|---|---|
| ① 거울 화면 · 흐름 | `static/mirror.html`, `static/css/mirror.css`, `static/js/speech.js`, `static/js/flow.js`, `static/js/bus.js` |
| ② 인식 · LLM · 위험 | `static/js/vision.js`, `static/js/llm.js`, `static/js/risk.js` |
| ③ 서버 · 보호자 · 저장 | `server.py`, `static/index.html`, `static/guardian.html`, `static/manifest.json`, `static/js/store.js` |
| ④ 문장 · 규칙 · 날씨 · 시연 | `static/js/phrases.js`, `static/js/rules.js`, `static/js/weather.js`, `static/js/demo.js`, `static/test.html` |

계약(함수 이름, 이벤트, DOM id, API 형식)은 `docs/contracts.md`가 기준입니다. 바꾸려면 먼저 팀과 합의합니다.

---

## 시연 방법

1. 서버 실행 후 Chrome에서 `/mirror.html`을 열고 카메라·마이크를 허용합니다.
2. 다른 창이나 휴대폰에서 `/guardian.html`을 엽니다.
3. 거울 화면에서 **`D` 키**로 시연 패널을 엽니다 (모든 조작은 **시뮬레이션**).
   - 시각(아침·오후·밤), 날씨(맑음·비·눈·미세먼지), 표정, 쓰러짐, LLM 끄기, 토큰 카운터, 오늘 기록 초기화, +24시간(미사용 알림), 부재 모드 등
4. 시연 전 `docs/20_test_checklist.md`를 확인합니다. 시연 스크립트는 `docs/19_demo_script.md`입니다.
5. 단위 테스트: http://localhost:5000/test.html (규칙·날씨·문장 PASS/FAIL 표시)
6. LLM 연결 확인: `python tests/ping_llm.py` (호출 1번, 크레딧 소량 사용)

---

## 구현 상태

### 구현됨
- 거울 흐름(`flow.js`): 인사 → 복약 → LLM 주도 대화(최대 8턴), "마음아" 호출어, 대화 시작 버튼, 자연 종료 인식, 밤 조용 모드
- 음성(`speech.js`): STT·TTS, 마이크·TTS 타이밍 규칙, ElevenLabs 연동
- 얼굴 인식(`vision.js`): MediaPipe 표정·사람 수·쓰러짐
- LLM(`llm.js` + `/api/llm`): 파싱, 토큰 집계, 실패 시 고정 문장, 대기 중 자막
- 위험 판단(`risk.js`), 규칙(`rules.js`), 날씨 문장(`weather.js`), 고정 문장(`phrases.js`), 시연 패널(`demo.js`)
- 서버: 등록·연결, 기록·이력, 메시지, 알림, 1일 미사용 알림, 대화 기억, 공공데이터 일 1회 캐시
- 보호자 화면: 여러 어르신 카드, 상세, 메시지, 부재 설정, 알림

### 한계 · 미검증
- 공공데이터 중 날씨·중앙부처 복지 외(에어코리아·문화행사·감염병·지자체 복지)는 키·응답 상태에 따라 샘플/스텁으로 떨어질 수 있습니다. `/api/today`의 `source`로 확인하세요.
- `data/samples/`에는 `weather.json`만 있습니다.
- 토큰 절감 비율은 실측 전입니다.
- Chrome 외 브라우저는 음성·카메라가 동작하지 않을 수 있습니다.
- 데이터는 `data/db.json`(git 제외)에 저장하는 해커톤용 구조입니다.

---

## 폴더 구조

```
server.py            Flask 서버 (API, 정적 파일, LLM·TTS 프록시, 공공데이터)
.env.example         환경 변수 예시 (실제 키 없음)
CLAUDE.md            개발 규칙·역할 분담
DESIGN.md, design/   디자인 가이드와 시안
docs/                설계 문서, 계약 (contracts.md)
data/                db.json(저장소), sources.md, samples/, cache/, tts_cache/
tests/               ping_llm.py (LLM 연결 확인)
static/
  index.html         시작 화면 (어르신 / 보호자)
  mirror.html        거울 화면
  guardian.html      보호자 화면, manifest.json
  test.html          단위 테스트 페이지
  css/mirror.css
  js/                bus, flow, speech, vision, llm, risk, rules, phrases, weather, demo, store
```
