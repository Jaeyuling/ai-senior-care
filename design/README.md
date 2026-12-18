# Stitch 디자인 시안 (참고용)

이 폴더는 Google Stitch로 만든 **참고용 시안**입니다. 실제 화면은 `static/` 에 있고, 적용 규칙은 루트의 `DESIGN.md` 를 따릅니다.
시안을 그대로 배포하지 않습니다. 시안의 인라인 스크립트, 외부 CDN, 가짜 데이터는 가져오지 않습니다.

## 파일과 대응 화면

| 시안 | 대응 화면 | 담당 | 메모 |
|---|---|---|---|
| `role_selection.html` | `static/index.html` (시작 화면) | ③ | 역할 선택 1화면. 이름 입력·코드 화면은 시안에 없음 |
| `smart_mirror.html` | `static/mirror.html` (거울) | ① | 계약 8장 id 가 시안에 없음. 시안의 `answerMedication()` 등은 쓰지 않음 |
| `caregiver_dashboard.html` | `static/guardian.html` (보호자) | ③ | 시안은 어르신 2명 고정 화면. 실제는 목록→상세 구조라 시각 언어만 가져옴 |

## 외부 의존성 점검

| 시안 | Tailwind CDN | Google Fonts | 외부 이미지 (`lh3.googleusercontent.com`) | 처리 |
|---|---|---|---|---|
| `role_selection.html` | 1 | 3 (Noto Sans KR, JetBrains Mono, Material Symbols) | 0 | CDN·폰트 제외, 아이콘은 인라인 SVG |
| `smart_mirror.html` | 1 | 3 | 1 (배경 사진) | 제외, CSS 그라디언트로 대체 |
| `caregiver_dashboard.html` | 1 | 3 | 2 (가족 사진) | 제외, 이니셜 아바타로 대체 |

- **외부 이미지 3개**는 가짜 인물 사진이고 링크가 만료될 수 있어서 쓰지 않습니다.
- **Tailwind CDN**은 빌드 도구가 없는 프로젝트 규칙과 맞지 않습니다. 시안의 클래스 값은 `static/css/theme.css` 변수로 옮깁니다.
- **Google Fonts** 는 시연장 네트워크에서 실패할 수 있어 쓰지 않습니다.

## 시안 파일 자체에 대한 메모
- 시안의 `<a href="../…">` 링크는 저장소에 없는 경로입니다. 이 링크는 그대로 두고, 실제 화면에서는 링크를 쓰지 않습니다.
- `caregiver_dashboard.html` 의 인라인 `onclick` 속성 값의 HTML 엔티티(`&#39;`)는 수정했습니다. 그 밖의 시안 파일은 원본 그대로입니다.
- `role_selection copy.html` 은 과거에 있던 사본입니다. `role_selection.html` 과 내용이 같았습니다. 현재 폴더에는 없습니다.

## 이 폴더를 고치지 않는 이유
시안은 **디자인 기준**입니다. 실제 적용은 `static/` 에서 하고, 시안 원본은 나중에 비교할 수 있게 둡니다. 시안을 고치면 기준이 흐려집니다.

## 참고 순서
1. `DESIGN.md` (적용 규칙, 유지할 id, 제외할 요소)
2. `static/css/theme.css` (색·글꼴·버튼·카드 토큰)
3. 해당 시안 HTML (레이아웃과 구조 참고)
