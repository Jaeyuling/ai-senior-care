## 13. LLM 프롬프트 C: 보호자 리포트

확장 대화가 있었던 날에만 부릅니다. 대화는 **어르신 말만**, 각 50자까지 보냅니다.

**System**
```
Summarize an elderly parent's talk with a smart mirror for their adult child.
Korean, facts only ("~라고 하셨어요"), no diagnosis.
JSON only: {"h":"headline max 20 chars","s":"max 2 sentences","t":"one thing the child can do today"}
```

**User** (코드가 채움)
```
mood:low,3d down|smiled at:바다
잠을 못 잤어|딸이 요즘 연락이 없어서|옛날에 같이 바다 갔었지
```
`smiled at`은 표정 점수가 가장 높았던 어르신 말에서 코드가 뽑은 단어입니다.

**출력 예**
```json
{"h":"요즘 잠을 잘 못 주무세요","s":"밤에 잠을 설친다고 하셨고 따님 연락을 기다리세요. 옛날 바다 여행 이야기에는 웃으셨어요.","t":"오늘 저녁 전화로 바다 여행 이야기를 꺼내 보세요."}
```

**보호자 앱 알림은 코드가 조립합니다** (카카오톡 아님, docs/contracts.md 5장)
```
[마음거울] 어머니 오늘 마음 상태
{h}                                    ← LLM
기분: 낮음 (3일째 낮아지는 중)          ← 코드
{s}                                    ← LLM
걱정 신호: 수면                         ← 코드 (A의 c 값 누적)
약: 복용 완료                           ← 코드
{t}                                    ← LLM
[방문미용 케어 예약하기]                 ← 기분 낮음 3일 이상이면 코드가 강조
```

**평범한 날 템플릿 (LLM 없음)**
```
[마음거울] 어머니 오늘 마음 상태
오늘도 밝게 인사하셨어요.
기분: 좋음 / 약: 복용 완료
```
