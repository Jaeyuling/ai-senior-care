// STUB (④가 진짜로 교체). 계약: docs/contracts.md 2장 phrases.js
export const P = {
  greet: { morning: ["{호칭}, 좋은 아침이에요!"], afternoon: ["{호칭}, 좋은 오후예요."], guest: "손님 오셨네요. 좋은 시간 보내세요." },
  med: { ask: "{약이름} 드실 시간이에요. 드셨어요?", yes: "잘하셨어요! 드신 걸로 기록해 둘게요.", no: "그럼 지금 물 한 잔이랑 같이 드셔요.", unclear: "약 드셨으면 화면의 [복용 완료]를 눌러 주세요.", recheck: "{호칭}, 아까 {약이름} 드셨어요?" },
  mood: { ask: ["오늘 기분은 어떠세요?"], pos: ["다행이에요!"] },
  aizuchi: ["음~", "그러셨구나."],
  reask: { again: "제가 잘 못 들었어요. 한 번만 더 말씀해 주시겠어요?", confirm: "\"{추측}\"라고 하신 거 맞죠?", choose: "괜찮아요. 화면에서 골라 주셔도 돼요." },
  daily: { goOut: "조심히 다녀오세요!", comeBack: "어서 오세요!", sleep: "오늘도 수고 많으셨어요. 편히 주무세요.", stop: "네, 이따 또 봬요.", secret: "네, 우리끼리 얘기로 할게요. 다만 몸이 위험할 때는 알려 드려야 해요.", camOff: "네, 한 시간 동안 카메라를 끌게요.", thanks: "저야말로 고마워요, {호칭}.", away: "네, 잘 다녀오세요. 그동안은 {보호자}께 알리지 않을게요." },
  close: { basic: "오늘도 좋은 하루 보내세요. 이따 또 봬요!", extended: "이야기 들려주셔서 고마워요.", noResponse: "괜찮아요, 이따 또 인사드릴게요." },
  fail: { llm: "오늘은 제가 목이 좀 잠겼어요. 약 챙기시고, 필요하면 빨간 버튼을 눌러 주세요." },
  emergency: { check: "{호칭}, 괜찮으세요? 괜찮으시면 '괜찮아'라고 말씀해 주세요.", noResponse: "보호자분께 바로 연락드릴게요." },
  absence: { call: "{호칭}, 오늘 얼굴을 못 뵀어요. 괜찮으시면 거울 앞에 한번 와 주세요.", back: "다시 뵈니 반가워요!" },
};
let last = null;
export function fill(text, vars = {}) { return String(text).replace(/\{([^}]+)\}/g, (m, k) => vars[k] ?? m); }
export function pick(list) { if (!Array.isArray(list)) return list; const c = list.filter(x => x !== last); last = (c.length ? c : list)[Math.floor(Math.random() * (c.length || list.length))]; return last; }
export function pickPhrase(ctx) { return ctx?.moodLow ? { id: "c1", text: "오늘은 조금 쉬어 가셔도 괜찮아요. 저는 늘 여기 있을게요." } : { id: "g1", text: "오늘도 {호칭} 얼굴 뵈니 제 아침이 환해져요." }; }
