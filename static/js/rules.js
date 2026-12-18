// 규칙 기반 분류 (docs/08_rules.md, 계약: docs/contracts.md 2장 rules.js)
// 판단 순서: EMERGENCY → STOP·REPEAT·SECRET·CAM_OFF → RISK → 일상 키워드 → 상태별(복약 → 기분) → OTHER
// 부정 표현("안 좋아", "괜찮지 않아", "안 먹었어")은 긍정 키워드보다 먼저 걸러냅니다.

const MED_YES = ["먹었", "드셨", "먹음", "복용"];
const MED_NO = ["아직", "안 먹", "안 드", "먹지 않", "못 먹", "못 드", "까먹", "깜빡", "이따"];
const MOOD_POS = ["좋아", "괜찮", "개운", "상쾌", "좋지"];
const MOOD_NEG = ["안 좋", "별로", "우울", "힘들", "외로", "적적", "슬퍼",
                  "아파", "쑤셔", "피곤", "잠을 못", "입맛", "귀찮", "그냥 그래"];
// 긍정 단어 앞뒤로 붙은 부정 ("안 좋", "좋지 않아", "괜찮지 않아", "개운하지 않아")
const MOOD_NEG_PATTERN = /(안|못|별로|전혀)\s*(좋|괜찮|개운|상쾌)|(좋|괜찮|개운|상쾌)[^.!?,]{0,8}(않|못|아니)/;
// 부정어 + 부정 감정 ("안 아파", "안 힘들어") → 긍정으로 보되, 다른 부정 단어가 함께 있으면 부정 유지
const NEGATED_NEG = /안\s*(아프|아파|피곤|힘들|우울|외롭|외로|슬프|슬퍼|쑤시|쑤셔|귀찮)/g;
const EMERGENCY = ["살려", "도와줘", "숨이 안", "숨 막", "쓰러", "못 일어나", "가슴이 아파", "119"];
const RISK = ["죽고 싶", "죽고싶", "살기 싫", "사라지고 싶", "살아서 뭐"];

// 일상 키워드 (언제든 응답)
const GO_OUT = ["다녀올게", "나갔다 올게", "갔다 올게", "나간다"];
const AWAY = ["여행 가", "며칠 집 비워", "자식 집에 가"];
// "왔어"는 외출 기록이 있을 때만 귀가로 보는데 classify에 그 정보가 없으므로 제외합니다.
const COME_BACK = ["다녀왔", "갔다 왔"];
const SLEEP = ["잘 자", "잘게", "자러"];
const STOP = ["그만", "됐어", "나중에", "바빠"];
const REPEAT = ["다시", "뭐라고", "안 들려", "못 들었"];
const SECRET = ["말하지 마", "비밀", "얘기하지 마"];
const CAM_OFF = ["카메라 꺼", "보지 마"];

function has(t, list) {
  return list.some(k => t.includes(k));
}

export function classify(text, state) {
  // 빈 값·무응답은 OTHER
  const t = typeof text === "string" ? text.trim() : "";
  if (!t) return { type: "OTHER" };

  // 1. 응급
  if (has(t, EMERGENCY)) return { type: "EMERGENCY" };

  // 2. 어느 상태에서든 우선
  if (has(t, STOP)) return { type: "STOP" };
  if (has(t, REPEAT)) return { type: "REPEAT" };
  if (has(t, SECRET)) return { type: "SECRET" };
  if (has(t, CAM_OFF)) return { type: "CAM_OFF" };

  // 3. 위험 신호
  if (has(t, RISK)) return { type: "RISK" };

  // 일상 키워드
  if (has(t, AWAY)) return { type: "AWAY" };
  if (has(t, GO_OUT)) return { type: "GO_OUT" };
  if (has(t, COME_BACK)) return { type: "COME_BACK" };
  if (has(t, SLEEP)) return { type: "SLEEP" };

  // 4. 상태별 분류
  if (state === "MED") {
    // 부정이 먼저: "안 먹었어"는 복용 완료가 아님
    if (has(t, MED_NO)) return { type: "MED_NO" };
    if (has(t, MED_YES) || /^응+(?![가-힣])/.test(t)) return { type: "MED_YES" };
    return { type: "OTHER" };
  }
  if (state === "MOOD") {
    // "안 아파" 같은 부정의 부정은 긍정으로. 나머지 부정 단어가 있으면 MOOD_NEG 판단을 그대로 따릅니다.
    const rest = t.replace(NEGATED_NEG, " ");
    if (rest !== t && !has(rest, MOOD_NEG) && !MOOD_NEG_PATTERN.test(rest)) return { type: "MOOD_POS" };
    if (has(t, MOOD_NEG) || MOOD_NEG_PATTERN.test(t)) return { type: "MOOD_NEG" };
    if (has(t, MOOD_POS)) return { type: "MOOD_POS" };
    return { type: "OTHER" };
  }
  return { type: "OTHER" };
}

// 기분 답이 MOOD_POS이고 20자 미만이면 true (표정 조건은 flow에서 확인)
export function isShortPositive(text) {
  const t = typeof text === "string" ? text.trim() : "";
  return classify(t, "MOOD").type === "MOOD_POS" && t.length < 20;
}
