// STUB (④가 진짜로 교체). 계약: docs/contracts.md 2장 weather.js
export function weatherLines(today) {
  const w = today?.weather;
  if (w?.umbrella === "yes") return { lines: [`오늘 오후 ${(w.rainFrom ?? 15) - 12}시쯤부터 비가 온대요. 나가실 때 우산 꼭 챙기세요.`], icon: "umbrella", goOutLine: "비 온대요, 우산 챙기셨죠?", ctx: { rain: true, snow: false, clear: false } };
  return { lines: ["오늘 날씨 괜찮아요."], icon: "sun", goOutLine: null, ctx: { rain: false, snow: false, clear: true } };
}
