// STUB (①이 진짜로 교체). 계약: docs/contracts.md 2장 speech.js
// 스텁: 말은 자막+콘솔로, 듣기는 #devInput 입력창(Enter)으로 대신함 → 마이크 없이 통합 테스트 가능
import { emit } from "./bus.js";
export async function initSpeech() { return true; }
export async function speak(text, opts = {}) {
  emit("speak:start", { text }); const el = document.getElementById("subtitle"); if (el) el.textContent = text;
  console.log("[마음이]", text); await new Promise(r => setTimeout(r, 400 + text.length * 40)); emit("speak:end", { text });
}
export async function listen(opts = {}) {
  const input = document.getElementById("devInput"); if (!input) return null;
  input.value = ""; input.focus();
  return new Promise(resolve => {
    const timer = setTimeout(() => { input.onkeydown = null; resolve(null); }, opts.timeout ?? 8000);
    input.onkeydown = e => { if (e.key === "Enter") { clearTimeout(timer); input.onkeydown = null; resolve(input.value.trim() || null); } };
  });
}
export function stopAll() {}
