// 고정 문장 사전 (④). 계약: docs/contracts.md 2장 / 문장 출처: docs/07_fixed_sentences.md, docs/06_morning_phrase.md
export const P = {
  greet: { morning: ["{호칭}, 좋은 아침이에요!", "{호칭}, 잘 주무셨어요?"], afternoon: ["{호칭}, 좋은 오후예요. 점심은 드셨어요?"], guest: "손님 오셨네요. 좋은 시간 보내세요." },
  med: { ask: "{약이름} 드실 시간이에요. 드셨어요?", yes: "잘하셨어요! 드신 걸로 기록해 둘게요.", no: "그럼 지금 물 한 잔이랑 같이 드셔요.", unclear: "약 드셨으면 화면의 [복용 완료]를 눌러 주세요.", recheck: "{호칭}, 아까 {약이름} 드셨어요?" },
  mood: { ask: ["오늘 기분은 어떠세요?", "오늘 몸은 좀 어떠세요?"], pos: ["다행이에요!", "좋으시다니 저도 기뻐요!", "얼굴이 밝으셔서 저도 좋네요."] },
  aizuchi: ["음~", "그러셨구나.", "아이고, 그러셨어요.", "네네."],
  reask: { again: "제가 잘 못 들었어요. 한 번만 더 말씀해 주시겠어요?", confirm: "\"{추측}\"라고 하신 거 맞죠?", choose: "괜찮아요. 화면에서 골라 주셔도 돼요." },
  daily: { goOut: "조심히 다녀오세요!", comeBack: "어서 오세요!", sleep: "오늘도 수고 많으셨어요. 편히 주무세요.", stop: "네, 이따 또 봬요.", secret: "네, 우리끼리 얘기로 할게요. 다만 몸이 위험할 때는 알려 드려야 해요.", camOff: "네, 한 시간 동안 카메라를 끌게요.", thanks: "저야말로 고마워요, {호칭}.", away: "네, 잘 다녀오세요. 그동안은 {보호자}께 알리지 않을게요." },
  close: { basic: "오늘도 좋은 하루 보내세요. 이따 또 봬요!", extended: "이야기 들려주셔서 고마워요.", noResponse: "괜찮아요, 이따 또 인사드릴게요." },
  fail: { llm: "오늘은 제가 목이 좀 잠겼어요. 약 챙기시고, 필요하면 빨간 버튼을 눌러 주세요." },
  emergency: { check: "{호칭}, 괜찮으세요? 괜찮으시면 '괜찮아'라고 말씀해 주세요.", noResponse: "보호자분께 바로 연락드릴게요." },
  absence: { call: "{호칭}, 오늘 얼굴을 못 뵀어요. 괜찮으시면 거울 앞에 한번 와 주세요.", back: "다시 뵈니 반가워요!" },
};

// 아침 한마디 후보 (docs/06). when(ctx) 가 true 인 것만 후보가 됨.
const GENERAL = [
  { id: "g1", text: "오늘도 {호칭} 얼굴 뵈니 제 아침이 환해져요." },
  { id: "g2", text: "서두르지 않으셔도 돼요. 오늘 하루도 {호칭} 속도대로 가요." },
  { id: "g3", text: "오늘 웃을 일 하나쯤은 꼭 생길 거예요. 이따 저한테도 들려주세요." },
  { id: "g4", text: "살아오신 세월만큼 {호칭}은 단단한 분이세요." },
  { id: "g5", text: "물 한 잔 드시고 창문 한 번 열어 보세요. 상쾌한 하루의 시작이에요." },
  { id: "g6", text: "오늘도 이렇게 거울 앞에 서 주셔서 고마워요." },
  { id: "g7", text: "좋아하시는 노래 한 곡 흥얼거리면서 하루 시작해 봐요." },
  { id: "g8", text: "{호칭} 웃는 얼굴이 제일 보기 좋아요. 오늘도 많이 웃으세요." },
  { id: "g9", text: "오늘은 반가운 소식이 올지도 몰라요." },
  { id: "g10", text: "가볍게 기지개 한 번 켜 볼까요? 몸이 깨어나면 마음도 따라와요." },
  { id: "g11", text: "하루하루 이렇게 잘 지내시는 게 제일 큰 일이에요." },
  { id: "g12", text: "오늘 점심은 좋아하시는 걸로 맛있게 드세요." },
];
const WEATHER = [
  { id: "w1", text: "빗소리 들으면서 따뜻한 차 한 잔 어떠세요? 비 오는 날만의 운치가 있잖아요.", when: c => !!c.weather?.rain },
  { id: "w2", text: "비 오는 날은 쉬어 가는 날이에요. 옛날 사진 한번 꺼내 보시는 것도 좋아요.", when: c => !!c.weather?.rain },
  { id: "w3", text: "오늘은 햇볕이 좋아요. 잠깐이라도 햇볕 쬐며 걸으시면 몸이 한결 개운하실 거예요.", when: c => !!c.weather?.clear },
  { id: "w4", text: "창밖 눈 구경하시면서 오늘은 따뜻하게 보내세요.", when: c => !!c.weather?.snow },
  { id: "w5", text: "꽃 피는 계절이에요. 동네 한 바퀴 꽃구경 어떠세요?", when: c => c.month >= 3 && c.month <= 5 },
  { id: "w6", text: "추운 날일수록 따뜻한 국물 한 그릇이 보약이에요.", when: c => c.month === 12 || c.month <= 2 },
];
const WEEKDAY = [
  { id: "d1", text: "새로운 한 주가 시작됐어요. 이번 주도 좋은 일이 하나씩 찾아올 거예요.", when: c => c.weekday === 1 },
  { id: "d2", text: "벌써 금요일이에요. 이번 주도 정말 잘 지내셨어요.", when: c => c.weekday === 5 },
  { id: "d3", text: "일요일이에요. 가족분들께 안부 전화 한 통 어떠세요?", when: c => c.weekday === 0 },
];
// 기록 칭찬 (docs/06 r1~r5). 조건이 맞을 때만. 주 2회 제한은 ctx에 주간 횟수가 없어 여기서 막지 않음.
const RECORD = [
  { id: "r1", text: "이번 주 약을 하루도 안 빠뜨리셨어요. 정말 꼼꼼하세요.", when: s => !!s.med7 },
  { id: "r2", text: "어제보다 얼굴이 훨씬 밝아 보이세요.", when: s => !!s.faceUp10 },
  { id: "r3", text: "요즘 매일 바깥바람 쐬시네요. 그게 건강 비결이에요.", when: s => !!s.out3 },
  { id: "r4", text: "저랑 아침 인사한 지 벌써 {N}일째예요. 늘 반가워요.", when: s => [7, 30, 100].includes(s.streak) },
  { id: "r5", text: "이번 달에 {N}번이나 활짝 웃으셨어요.", when: s => s.smiles >= 5 },
];
// 가족 행사 (docs/06, 보호자가 등록)
const FAMILY = { birthday: { id: "f1", text: "오늘은 {이름} 생일이에요. 전화 한 통 해 주시면 정말 좋아할 거예요." }, visit: { id: "f2", text: "오늘 {이름}가 온대요! 기다려지시죠?" } };
// 위로하는 말 (기분 낮은 날)
const COMFORT = [
  { id: "c1", text: "오늘은 조금 쉬어 가셔도 괜찮아요. 저는 늘 여기 있을게요." },
  { id: "c2", text: "힘든 날도 지나가요. 따뜻한 물 한 잔 드시고 천천히 하세요." },
  { id: "c3", text: "기운 없는 날은 무리하지 않는 게 제일이에요. 이따 또 인사드릴게요." },
  { id: "c4", text: "마음이 무거우실 땐 언제든 저한테 말씀해 주세요." },
];

let last = null;
export function fill(text, vars = {}) { return String(text).replace(/\{([^}]+)\}/g, (m, k) => vars[k] ?? m); }
export function pick(list) { if (!Array.isArray(list)) return list; const c = list.filter(x => x !== last); last = (c.length ? c : list)[Math.floor(Math.random() * (c.length || list.length))]; return last; }

// 선택 순서 (docs/06): 기분 낮음 → 가족 행사 → 기록 칭찬 → 날씨·요일·일반. 최근 14일 사용 id 는 제외.
export function pickPhrase(ctx = {}) {
  const recent = new Set(ctx.recentIds || []);
  const choose = (list) => {
    const fresh = list.filter(p => !recent.has(p.id));
    const pool = fresh.length ? fresh : list;
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  };
  const pickOut = (p) => p && { id: p.id, text: p.text };

  if (ctx.moodLow) return pickOut(choose(COMFORT));
  if (ctx.familyEvent && FAMILY[ctx.familyEvent.type]) return pickOut(FAMILY[ctx.familyEvent.type]);

  const s = ctx.stats || {};
  const praise = choose(RECORD.filter(p => p.when(s)));
  if (praise) return pickOut(praise);

  const rest = [...WEATHER, ...WEEKDAY, ...GENERAL].filter(p => !p.when || p.when(ctx));
  return pickOut(choose(rest));
}
