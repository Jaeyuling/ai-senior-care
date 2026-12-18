// STUB (②가 진짜로 교체). 계약: docs/contracts.md 2장 risk.js
export function evaluate(record, history) { return { level: record?.risk >= 2 ? 2 : 0, reasons: [] }; }
export async function runEmergency() {
  const el = document.getElementById("emergency"); if (el) { el.hidden = false; el.textContent = "괜찮으세요? (스텁: 3초 뒤 무응답 처리)"; }
  await new Promise(r => setTimeout(r, 3000)); if (el) el.hidden = true; return "timeout";
}
