// STUB (④가 진짜로 교체). 계약: docs/contracts.md 2장 rules.js
export function classify(text, state) {
  const t = text || "";
  if (/살려|쓰러|숨이 안/.test(t)) return { type: "EMERGENCY" };
  if (/그만|됐어/.test(t)) return { type: "STOP" };
  if (/다시|뭐라고/.test(t)) return { type: "REPEAT" };
  if (/다녀올게/.test(t)) return { type: "GO_OUT" };
  if (state === "MED") return { type: /먹었|응/.test(t) ? "MED_YES" : /아직/.test(t) ? "MED_NO" : "OTHER" };
  if (state === "MOOD") return { type: /좋아|괜찮/.test(t) ? "MOOD_POS" : /못|안 좋|그냥/.test(t) ? "MOOD_NEG" : "OTHER" };
  return { type: "OTHER" };
}
export function isShortPositive(text) { return classify(text, "MOOD").type === "MOOD_POS" && (text || "").length < 20; }
