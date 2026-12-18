// STUB (②가 진짜로 교체). 계약: docs/contracts.md 2장 vision.js
// 스텁: 스페이스바 = 얼굴 도착, F = 쓰러짐. 표정은 override 값으로 가짜 프레임 발행
import { emit } from "./bus.js";
let mode = "real", base = 50;
const V = { real: 50, smile: 80, dark: 30 };
export async function startVision(videoEl) {
  document.addEventListener("keydown", e => {
    if (e.target.id === "devInput") return;
    if (e.code === "Space") emit("face:arrive", { ts: Date.now() });
    if (e.key === "f") emit("fall", { ts: Date.now() });
  });
  setInterval(() => { const v = V[mode]; emit("face", { v, face: v >= 75 ? "smile" : v < 35 ? "dark" : "neutral", change: v - base, people: 1, present: true, ts: Date.now() }); }, 200);
  return true;
}
export function sessionSummary() { return { avg: 48, min: 30, max: 68, smiledAt: null }; }
export function markTurn(text) { base = V[mode]; }
export function resetSession() { base = 50; }
export function setOverride(m) { mode = m; }
