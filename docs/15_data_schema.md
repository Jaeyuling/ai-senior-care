## 15. 데이터 저장 구조

구현일에는 `localStorage`(또는 IndexedDB)에 하루 한 줄씩 저장합니다. 영상·사진은 저장하지 않습니다 (마음 앨범은 동의한 사진만 별도 저장).

```json
{
  "date": "2026-12-17",
  "firstSeen": "06:40",
  "med": { "morning": "Y", "evening": null },
  "mood": 3,
  "face": { "avg": 48, "min": 30, "max": 68 },
  "concerns": "sl",
  "extended": true,
  "turns": 4,
  "risk": 1,
  "outings": [{ "out": "10:05", "in": "12:40" }],
  "noResponse": 0,
  "secret": false,
  "phrase": "c1",
  "tokens": 1528,
  "report": { "h": "...", "s": "...", "t": "..." }
}
```

설정 (보호자 입력): 호칭, 보호자 호칭·연락처, 약 이름과 시간, 가족 행사, 동네(날씨용 격자 좌표), 평소 첫 인사 시각(자동 학습).
