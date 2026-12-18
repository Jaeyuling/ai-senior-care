## 10. 입력값 정의

### 표정 점수 (MediaPipe blendshapes → 0~100, 코드에서 계산)

시작값입니다. 시연자 얼굴로 조정하세요.

```js
const smile = (b.mouthSmileLeft + b.mouthSmileRight) / 2;
const frown = (b.mouthFrownLeft + b.mouthFrownRight) / 2;
const browDown = (b.browDownLeft + b.browDownRight) / 2;
const eyeClose = (b.eyeBlinkLeft + b.eyeBlinkRight) / 2;
let v = 50 + 60*smile - 40*frown - 25*b.browInnerUp - 15*browDown;
v = Math.max(0, Math.min(100, v));

// LLM에 보내는 한 단어 (영어가 토큰이 적음)
const face = smile > 0.5 ? "smile" : v >= 60 ? "bright"
           : eyeClose > 0.5 ? "tired" : v < 35 ? "dark" : "neutral";
// 보내는 형태: face:dark(-15)   ← 괄호 안은 직전 대비 변화
```

### 음성 지표 (코드로만 계산, LLM에 보내지 않음)
| 지표 | 계산 |
|---|---|
| 발화량 | 한 번 답할 때 글자 수 |
| 반응 속도 | 질문 끝 ~ 말 시작까지 초 |
| 되묻기 횟수 | 못 알아들어 되물은 횟수 |
