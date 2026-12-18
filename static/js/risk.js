// risk.js (②) — 위험 3단계 판정 + 응급 확인. 규칙: docs/18_risk.md, 계약: docs/contracts.md 2장
import { on } from "./bus.js";
import { P, fill } from "./phrases.js";
import { speak, listen } from "./speech.js";
import * as store from "./store.js";

const COUNTDOWN_S = 10;
const OK_RE = /괜찮|괜챦|괜차|괜춘/;
const NOT_OK_RE = /(안|못)괜|괜[찮챦차춘][^않]{0,4}않|괜[찮챦차춘][^못]{0,4}못|아니/;   // "안 괜찮아요", "괜찮지 않아요" 등
const isOk = text => { const t = String(text || "").replace(/\s+/g, ""); return OK_RE.test(t) && !NOT_OK_RE.test(t); };

// ---- 단계 판정 --------------------------------------------------------------
// history: 이전 날짜들의 Record[] (오래된 것부터). 하루에 여러 개면 그날 마지막 기록을 대표로 쓴다.
function dailySeries(record, history) {
  const byDate = new Map();
  for (const r of [...(history || []), record].filter(Boolean)) byDate.set(r.date, r);
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(e => e[1]);
}
const medUnconfirmed = r => !!r.med && r.med.status !== "Y";

export function evaluate(record, history) {
  const reasons = [];
  let level = 0;
  const up = (lv, why) => { reasons.push(why); level = Math.max(level, lv); };
  if (!record) return { level: 0, reasons };

  const days = dailySeries(record, history);
  const last3 = days.slice(-3);
  const moods3 = last3.map(r => r.mood).filter(m => Number.isInteger(m));

  // 응급 (3)
  if (record.risk >= 3) up(3, "emergency");

  // 경고 (2)
  if (record.risk === 2) up(2, "riskTalk");
  if (last3.length === 3 && moods3.length === 3 && moods3.reduce((a, b) => a + b, 0) / 3 < 4) up(2, "mood3dLow");
  if (last3.length === 3 && last3.every(medUnconfirmed)) up(2, "medMissed3d");

  // 주의 (1)
  if (record.risk === 1) up(1, "lowMood");
  if (moods3.length === 3 && last3.length === 3 && moods3[0] > moods3[1] && moods3[1] > moods3[2]) up(1, "mood3dDown");
  if (medUnconfirmed(record)) up(1, "medMissed");
  const prev = days.length >= 2 ? days[days.length - 2] : null;
  if (prev && record.concerns && prev.concerns && [...record.concerns].some(c => prev.concerns.includes(c))) up(1, "concernRepeat");

  return { level, reasons };
}

// ---- 응급 확인 --------------------------------------------------------------
let running = null;

async function callName() {
  try { const s = await store.getSettings(); return (s && s.name) || "어르신"; } catch (e) { return "어르신"; }
}

async function run() {
  const el = document.getElementById("emergency");
  const show = msg => { if (el) { el.hidden = false; el.textContent = msg; } };
  const name = await callName();
  let answered = false;
  let remaining = COUNTDOWN_S;

  show(`${name}, 괜찮으세요?`);
  try { await speak(fill(P.emergency.check, { 호칭: name })); } catch (e) { /* 계속 */ }

  // 카운트다운 표시 (말이 끝난 시점부터 10초)
  const end = Date.now() + COUNTDOWN_S * 1000;
  const tick = setInterval(() => {
    remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    show(`${name}, 괜찮으세요? "괜찮아"라고 말씀해 주세요 · ${remaining}`);
  }, 250);
  show(`${name}, 괜찮으세요? "괜찮아"라고 말씀해 주세요 · ${COUNTDOWN_S}`);

  try {
    while (!answered && Date.now() < end) {
      const heard = await listen({ timeout: end - Date.now() });
      if (isOk(heard)) answered = true;
    }
  } catch (e) { /* 무응답 처리 */ }
  clearInterval(tick);

  if (answered) {
    if (el) el.hidden = true;
    return "ok";
  }

  show("보호자분께 연락합니다");
  try { await speak(P.emergency.noResponse); } catch (e) { /* 계속 */ }
  try {
    await store.sendAlert({
      type: "emergency", level: 3, action: "call",
      title: `${name}께 응급 상황이 의심돼요`,
      body: `쓰러짐 또는 위급 신호 뒤 ${COUNTDOWN_S}초 동안 응답이 없으셨어요. 바로 전화해 보세요.`,
    });
  } catch (e) { console.warn("응급 알림 전송 실패:", e); }
  if (el) el.hidden = true;
  return "timeout";
}

export function runEmergency() {
  if (!running) running = run().finally(() => { running = null; });
  return running;
}

// vision/demo 의 fall 이벤트 → 바로 응급 확인 (이미 진행 중이면 합쳐짐)
on("fall", () => { runEmergency(); });
