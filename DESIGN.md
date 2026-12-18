# 마음거울 디자인 적용 규칙

이 문서는 Stitch 시안(`design/`)을 실제 화면(`static/`)에 적용할 때의 규칙입니다.
공용 토큰은 `static/css/theme.css`에 있고, 이 파일이 정한 값을 따릅니다.

## 0. 공통 원칙

- **기능이 먼저, 스타일은 나중에.** 화면 id, 이벤트, API, JavaScript 함수는 바꾸지 않고 스타일만 입힙니다.
- **계약 우선.** `docs/contracts.md` 의 id·이벤트·함수 이름·응답 모양은 바꾸지 않습니다. 바꿔야 하면 멈추고 보고합니다.
- **Tailwind CDN 금지.** 빌드 도구와 런타임 CDN을 쓰지 않습니다. 일반 CSS와 `theme.css` 변수로 씁니다.
- **외부 요청 0개.** 웹폰트, 아이콘 폰트, 외부 이미지를 쓰지 않습니다. 아이콘은 인라인 SVG, 글꼴은 기기 한글 글꼴을 씁니다.
- **가짜 데이터·가짜 기능 금지.** 시안의 인물 이름, 사진, 혈압약·비타민 D 같은 예시 값, "연결됨" 같은 고정 문구는 가져오지 않습니다.
- **인라인 로직 금지.** 시안의 `<script>` 와 `onclick="함수()"` 는 가져오지 않습니다. 동작은 기존 모듈(`flow.js`, `store.js` 등)이 담당합니다.

## 1. 공용 토큰 (`static/css/theme.css`)

| 종류 | 토큰 | 값 |
|---|---|---|
| 주조색 | `--primary` / `--primary-strong` | `#4678F3` / `#2E60DE` (밝은 바탕 버튼·글씨) |
| 네이비 | `--navy` | `#17243A` (밝은 화면 글자) |
| 아이보리 | `--ivory` / `--surface` | `#FAF8F4` |
| 복숭아 | `--peach` | `#FFD8BD` (따뜻한 보조) |
| 민트 | `--mint` | `#CDEDE2` (정상 상태) |
| 위험 | `--danger` | `#E5484D` (경고·응급) |
| 주의 | `--warning` | `#A65E14` (노랑 대신 진한 호박색, 글씨 대비 확보) |
| 어두운 바탕 | `--dark-surface` | `#0D1626` (거울) |

- **글꼴:** `--font-body` (Apple SD Gothic Neo → Malgun Gothic → Noto Sans KR → sans-serif). 웹폰트는 받지 않습니다.
- **글자 크기:** 거울 자막 최대 48px, 시계 최대 72px, 대형 버튼 32px 이상, 정보 글씨 28px, 본문 18px, 보조 글씨 최소 14px.
- **여백:** 4 · 8 · 16 · 24 · 32 · 40px. 화면 가장자리 20px.
- **모서리:** 8 · 12 · 16 · 20 · 24px, 알약 모양은 9999px.
- **그림자:** 카드용, 버튼 강조용, 거울 글로우 3종.
- **포커스:** 모든 상호작용 요소에 4px 실선 아웃라인 (`:focus-visible`).
- **움직임:** `prefers-reduced-motion` 이면 전환 효과를 끕니다.

### 사용 방법
```html
<link rel="stylesheet" href="css/theme.css">
<body class="theme-light">        <!-- 시작·보호자 화면 -->
<body class="theme-dark">         <!-- 거울 화면 -->
<button class="btn btn-large btn-primary">…</button>
```

### 버튼 종류
| 클래스 | 용도 | 최소 높이 |
|---|---|---|
| `.btn` | 일반 버튼 (보호자 화면) | 56px |
| `.btn-large` | 거울 응답 버튼 (`btnMed`, `btnOk`, `btnHelp`) | 96px |
| `.btn-xl` | 시작 화면 역할 선택 | 160px |
| `.btn-primary` / `.btn-secondary` / `.btn-warm` / `.btn-danger` / `.btn-ghost` | 의미별 색 | — |

### 카드·상태
- `.card`, `.card-selected`, `.card-dark`
- 상태 0~3(계약 2장 `risk.js`): `.status-0` 민트 · `.status-1` 호박 · `.status-2`·`.status-3` 빨강. 배지는 `.badge-status-N`.
- 알림: `.alert-warning` / `.alert-danger` / `.alert-info`

## 2. 화면별 적용 방침

### 2-1. 시작 화면 — `static/index.html` (담당: ③)
- **시안:** `design/role_selection.html`
- **배경:** 밝은 아이보리(`theme-light`). 시안의 은은한 하늘색·복숭아 블러는 CSS 그라디언트로 옮깁니다.
- **로고:** 거울+오브 SVG (인라인, 96px).
- **역할 버튼:** `.btn-xl`. 어르신은 `.btn-primary`, 보호자는 `.btn-secondary`. 부제목(`<small>`) 유지.
- **유지할 id (13개):** `pick`, `toSenior`, `toGuardian`, `demoG`, `senior`, `sName`, `sGo`, `senior2`, `code`, `sStart`, `guardian`, `gName`, `gGo`
- **유지할 로직:** 역할 판별 후 리다이렉트, `registerSenior`, `registerGuardian`, `show()` 화면 전환, 시연 보호자 버튼.
- **제외:** 시안의 "가족과 연결됨" 하단 문구(실제 연결 상태가 아님), 시안의 `../…html` 링크(존재하지 않는 경로), 시안의 인라인 스크립트.
- **새로 디자인:** 이름 입력, 6자리 코드 화면, "역할 바꾸기".

### 2-2. 거울 화면 — `static/mirror.html`, `static/css/mirror.css` (담당: ①)
- **시안:** `design/smart_mirror.html`
- **배경:** 다크(`theme-dark`). 시안의 사진 배경은 쓰지 않고 `--dark-surface` 위에 은은한 원형 블러만 둡니다.
- **유지할 id (15개, 계약 8장):** `startBtn`, `clock`, `weatherIcon`(`data-icon`), `video`, `faceScore`, `subtitle`, `phrase`, `choices`, `btnMed`, `btnOk`, `btnHelp`, `tokens`, `emergency`, `message`, `devInput`
- **시안 요소 → 계약 id 매핑:** 시안의 `mirror-subtitle` → `subtitle`. 시안의 시계 `<time>` → `clock`. 시안의 날씨 아이콘 → `weatherIcon`.
- **버튼 3개:** `btnMed`(복용), `btnOk`(괜찮아요), `btnHelp`(도움) 에 `.btn-large` 적용. 문구는 아래 4절 결정 전까지 현행 문구 유지.
- **마음이:** `.maum-orb` 와 `.caption-pill`. 파형 애니메이션은 선택 사항.
- **제외:** 시안의 `answerMedication()`, `answerWellbeing()`, `requestHelp()`, 시안의 고정 자막("어르신, 오늘 아침 약 드셨어요?"), 시안의 "09:42", "8°C 맑음" 같은 값.
- **날씨 표시:** `weatherLines()` 결과와 `data-icon` 값으로 그립니다. 시안의 온도 값은 쓰지 않습니다.
- **자막:** 48px 이상. 데스크톱 기준이며 화면 폭에 따라 줄어듭니다.

### 2-3. 보호자 화면 — `static/guardian.html` (담당: ③)
- **시안:** `design/caregiver_dashboard.html`. 단, 시안의 구조(어르신 2명 고정, 한 화면)는 가져오지 않고 시각 언어만 씁니다.
- **배경:** 밝은 아이보리(`theme-light`), 최대 폭 480px 단일 열.
- **카드:** `#cards` 안의 카드 템플릿에 `.card` 와 `.status-N` 적용. 이니셜 아바타 원형 (사진 없음).
- **상태 라벨:** 0 안정 · 1 주의 · 2 경고 · 3 응급 (`.badge-status-N`).
- **알림:** `#banner` 와 `#dAlerts` 카드에 `.alert-warning` / `.alert-danger`.
- **유지할 id (21개):** `who`, `switch`, `notify`, `banner`, `home`, `cards`, `add`, `detail`, `back`, `dName`, `bars`, `barsNone`, `msg`, `send`, `dAlerts`, `setName`, `medList`, `addMed`, `awayBtn`, `saveSet`, `call`
- **유지할 API·함수:** `mySeniors`, `getAlerts(since)`, `getHistory`, `getSettingsOf`, `updateSettings`, `sendMessage`, `link`, `forget`, 5초 폴링, 브라우저 알림과 진동.
- **제외:** 시안의 "새 코드 발급" (발급 API 없음, 방향이 반대), `regenerateCode()`·`copyCode()`·`toggleMessageBox()`·`sendCareMessage()`, 시안의 "84점"·"6시간 전"·"혈압약" 같은 값, 시안의 사진 URL.
- **메시지 입력:** `#msg` 와 `#send` 를 시안의 메시지 패널 스타일로 꾸밈. 기능은 기존 `send.onclick` 유지.

## 3. 어르신 화면 기준 (거울·시작)
- 버튼 높이 96px 이상 (시작 화면은 160px), 글씨 32px 이상.
- 자막 모바일 28px 이상, 데스크톱 48px.
- 글자색 대비: 흰 글씨는 `--primary-strong`(#2E60DE) 위에서 쓰고, 밝은 바탕에서는 `--navy` 를 씁니다.
- 포커스 링 4px, 터치 영역 사이 간격 16px 이상.
- 고대비 설정(`prefers-contrast: more`)을 `theme.css`가 반영합니다.

## 4. 결정 대기 사항
1. 거울 버튼 "약 먹었어요 / 아직 안 먹었어요" 2개 구성: 계약 `btnMed` 는 1개. `choices` 로 처리할지 ① 결정.
2. 버튼 문구: 시안("약 먹었어요", "네, 괜찮아요", "도움이 필요해요") 과 현행("복용 완료", "괜찮아요", "도움 필요") 중 선택. `docs/03`, `docs/07` 기준으로 정함.
3. 보호자 "안녕감 점수"·"AI 요약" 표시: 실제 데이터가 있을 때만 표시. 계산식은 ③ 결정.

## 5. 체크리스트 (화면 적용 후)
- [ ] `static/test.html` 의 "HTML 필수 id" 검사 모두 PASS
- [ ] `grep -r "tailwindcss\|fonts.googleapis\|googleusercontent" static/` 결과 0건
- [ ] `grep -r "https://" static/*.html` 결과에 외부 리소스 없음 (SVG 네임스페이스 제외)
- [ ] 시안의 인라인 `onclick` 과 `<script>` 가 들어가지 않음
- [ ] `docs/contracts.md` 변경 없음
- [ ] 헤드리스 Chrome에서 화면 3개 열림 확인 (거울은 카메라 권한 없이도 레이아웃 확인 가능)

## 6. 관련 파일
- 시안: `design/` (`role_selection.html`, `smart_mirror.html`, `caregiver_dashboard.html`, 시안 사용 안내는 `design/README.md`)
- 토큰: `static/css/theme.css`
- 테스트: `static/test.html`
- 계약: `docs/contracts.md`
