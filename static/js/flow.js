// STUB (①이 진짜로 교체). 계약: docs/contracts.md 2장 flow.js
// 스텁: 모든 모듈이 연결되는지만 확인하는 최소 흐름 (인사 → 약 → 기분 → A → 한마디 → 저장)
import { on } from "./bus.js";
import { P, fill, pick, pickPhrase } from "./phrases.js";
import { classify } from "./rules.js";
import { weatherLines } from "./weather.js";
import { initSpeech, speak, listen } from "./speech.js";
import { startVision } from "./vision.js";
import { ask } from "./llm.js";
import * as store from "./store.js";
let state = "IDLE", inbox = [];
export function getState() { return state; }
export async function start() {
  await initSpeech(); await startVision(document.getElementById("video"));
  const today = await store.getToday(), set = await store.getSettings(), wx = weatherLines(today);
  const vars = { 호칭: set.name, 약이름: set.meds?.[0]?.name, 보호자: set.guardianName };
  setInterval(async () => { inbox.push(...await store.getMessages()); }, 30000); inbox.push(...await store.getMessages());
  on("tokens", t => { document.getElementById("tokens").textContent = `LLM ${t.calls}회`; });
  on("face:arrive", async () => {
    if (state !== "IDLE") return; store.seen();
    state = "GREET"; await speak(fill(pick(P.greet.morning), vars) + " " + wx.lines.join(" "));
    while (inbox.length) { const m = inbox.shift(); document.getElementById("message").textContent = `${m.from}: ${m.text}`; await speak(`${m.from} 님이 메시지를 보냈어요. ${m.text}`); }
    state = "MED"; await speak(fill(P.med.ask, vars)); const m = classify(await listen(), "MED");
    await speak(m.type === "MED_YES" ? P.med.yes : P.med.unclear);
    state = "MOOD"; await speak(pick(P.mood.ask)); const ans = await listen(); const c = classify(ans, "MOOD");
    let mood = 7; if (c.type !== "MOOD_POS") { const a = await ask("A", { face: "dark", change: -10, trendDown: false, answer: ans }); if (a) { await speak(a.r); mood = a.m; } } else await speak(pick(P.mood.pos));
    state = "PHRASE"; const ph = pickPhrase({ moodLow: mood <= 3, weather: wx.ctx }); document.getElementById("phrase").textContent = fill(ph.text, vars); await speak(fill(ph.text, vars));
    state = "CLOSE"; await speak(P.close.basic);
    await store.saveSession({ date: store.local().date, ts: Date.now(), kind: "morning", med: { name: vars.약이름, status: m.type === "MED_YES" ? "Y" : null }, mood, moodSource: "rule", face: { avg: 50, min: 50, max: 50 }, concerns: "", extended: false, turns: 0, activities: [], risk: 0, welfare: null, noResponse: 0, secret: false, phrase: ph.id, utterances: [], report: null, tokens: { in: 0, out: 0 } });
    state = "IDLE";
  });
}
