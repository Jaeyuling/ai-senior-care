// flow.js (①) — 상태 머신. 계약: docs/contracts.md 2장 flow.js / 명세: docs/02, docs/04
// NIGHT · IDLE · WAKE · GREET · MED · MOOD · EXTEND · PHRASE · CLOSE · EMERGENCY
// 다른 모듈의 기능(표정 점수·LLM·응급 카운트다운)은 다시 만들지 않고 그대로 부른다.
import { on } from "./bus.js";
import { P, fill, pick, pickPhrase } from "./phrases.js";
import { classify, isShortPositive } from "./rules.js";
import { weatherLines } from "./weather.js";
import { initSpeech, speak, listen, stopAll } from "./speech.js";
import { startVision, sessionSummary, markTurn, resetSession } from "./vision.js";
import { ask } from "./llm.js";
import { runEmergency } from "./risk.js";   // import 해야 risk.js 의 fall 구독이 켜짐
import * as store from "./store.js";

let state = "IDLE";
export function getState() { return state; }

const $ = id => document.getElementById(id);
const ABORT = Symbol("abort");           // "그만"·장시간 자리 비움 → 대화 정리하고 종료
const DAILY = { GO_OUT: 1, COME_BACK: 1, SLEEP: 1, SECRET: 1, AWAY: 1 };
const PAUSE_MS = 5 * 60 * 1000;          // 자리 비운 뒤 5분 안에 돌아오면 이어서

let inbox = [], vars = {}, wx = { lines: [], icon: "sun", goOutLine: null, ctx: {} };
let busy = false, listening = false, pressed = null;
let emerg = null, emergSeq = 0;
let awayTs = 0, backWaiter = null;
let lastFrame = { face: "neutral", change: 0 };
let demoTime = null, trendDown = false;
let facePresent = false;                 // 현재 얼굴 감지 여부 (face 이벤트)
let ready = false, started = false, pendingArrive = false;   // 초기화 완료 전 도착 신호 보류용
let ctxData = null;                     // 이번 대화 기록

const setState = s => { state = s; document.body.dataset.state = s; };

// ───────── 시간 ─────────
function nowHour() { return demoTime ? parseInt(demoTime, 10) : new Date().getHours(); }
const isNight = () => { const h = nowHour(); return h >= 22 || h < 6; };
function refreshNight() {
  if (busy || state === "EMERGENCY") return;
  const n = isNight();
  document.body.classList.toggle("night", n);
  if (n && state !== "NIGHT") setState("NIGHT");
  else if (!n && state === "NIGHT") { setState("IDLE"); onNightEnd(); }   // NIGHT 이 실제로 풀리는 순간에만
}

// NIGHT 해제 시점에 이미 얼굴이 있으면 (vision 은 도착 신호를 다시 보내지 않으므로) 대화를 한 번 시작
function onNightEnd() {
  const ok = ready && facePresent && !busy && !awayTs && state !== "EMERGENCY" && !store.local().greeted;
  if (ok) onArrive();   // 중복은 onArrive 의 busy 검사가 막음
}

// ───────── 소리·말하기 보조 ─────────
function chime() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.6);
    o.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.6);
  } catch { /* 소리 없이 진행 */ }
  return new Promise(r => setTimeout(r, 800));   // 알림음 → 첫 말 0.8초
}

// 응급·자리 비움 중이면 끝날 때까지 기다린다 (대화 단계 사이마다 호출)
async function gate() {
  while (emerg) await emerg;
  if (awayTs) {
    const left = PAUSE_MS - (Date.now() - awayTs);
    const r = await new Promise(res => { backWaiter = res; setTimeout(() => res("timeout"), Math.max(0, left)); });
    backWaiter = null;
    if (r === "timeout") { awayTs = 0; throw ABORT; }
    awayTs = 0;
    await speak("아까 하던 얘기 마저 할까요?");
  }
}
async function say(text) { await gate(); await speak(text); }

// 듣기: 버튼·응급 끼어들기를 함께 처리. → { text } | { btn: "med"|"ok" }
async function hear() {
  for (;;) {
    await gate();
    const seq = emergSeq;
    let text = null;
    if (!pressed) { listening = true; text = await listen(); listening = false; }
    const b = pressed; pressed = null;
    if (b) return { btn: b };
    if (text === null && seq !== emergSeq) continue;   // 응급 때문에 끊긴 것 → 다시 듣기
    return { text };
  }
}

// ───────── 응급 ─────────
function doEmergency() {
  if (emerg) return emerg;
  const prev = state; emergSeq++;
  setState("EMERGENCY"); stopAll();
  emerg = runEmergency().catch(() => "timeout").then(r => { setState(prev); emerg = null; return r; });
  return emerg;
}

// ───────── 일상 키워드 (낮 동안 언제든, LLM 0회) ─────────
async function daily(type) {
  if (type === "GO_OUT") await say(P.daily.goOut + (wx.goOutLine ? " " + wx.goOutLine : ""));
  else if (type === "COME_BACK") await say(P.daily.comeBack);
  else if (type === "SLEEP") await say(P.daily.sleep);
  else if (type === "SECRET") { store.saveLocal({ secret: true }); if (ctxData) ctxData.secret = true; await say(P.daily.secret); }
  else if (type === "AWAY") { await say(fill(P.daily.away, vars)); store.updateSettings(store.identity().seniorId, { away: true }); }
}

// 질문 1번 = 말하기 + 듣기. 무응답 1회 재질문, "다시" 반복, "그만" 종료, 일상 키워드·응급 처리.
// → { text, c } | { btn } | { text: null }(끝내 무응답)
async function turn(q, st) {
  let text = q, silent = 0;
  for (let n = 0; n < 5; n++) {
    await say(text);
    const h = await hear();
    if (h.btn) { if (h.btn === "med" && st !== "MED") { text = q; continue; } return h; }
    if (!h.text) { if (silent++ >= 1) { if (ctxData) ctxData.noResponse++; return { text: null }; } text = P.reask.again; continue; }
    const c = classify(h.text, st);
    if (c.type === "REPEAT") { text = q; continue; }
    if (c.type === "STOP") { await say(P.daily.stop); throw ABORT; }
    if (c.type === "EMERGENCY") { await doEmergency(); text = q; continue; }
    if (DAILY[c.type]) { await daily(c.type); text = q; continue; }
    if (ctxData && c.type !== "SECRET" && !(ctxData.secret)) ctxData.utterances.push(h.text);
    markTurn(h.text);
    return { text: h.text, c };
  }
  return { text: null };
}

// ───────── 아침 대화 ─────────
async function morning() {
  resetSession();
  let completed = false;                 // 끝까지 정상 진행했을 때만 true
  ctxData = { med: null, mood: null, moodSource: null, concerns: "", noResponse: 0, utterances: [], secret: !!store.local().secret, phrase: null };
  const set = await store.getSettings();
  vars = { 호칭: set?.name || "어르신", 약이름: set?.meds?.[0]?.name || "약", 보호자: set?.guardianName || "가족" };
  try { wx = weatherLines(await store.getToday()); } catch { /* 이전 값 유지 */ }
  $("weatherIcon").dataset.icon = wx.icon || "sun";

  try {
    // GREET: 알림음 → 인사 + 날씨·우산 (+ 보호자 메시지)
    setState("GREET"); await chime();
    const greet = nowHour() < 11 ? P.greet.morning : P.greet.afternoon;
    await say(fill(pick(greet), vars) + " " + (wx.lines || []).join(" "));
    while (inbox.length) {
      const m = inbox.shift(); $("message").textContent = `${m.from}: ${m.text}`;
      await say(`${m.from} 님이 메시지를 보냈어요. ${m.text}`);
    }

    // MED: 이미 버튼으로 기록했으면 건너뜀
    setState("MED");
    const done = store.local().med?.morning;
    if (done) ctxData.med = done;
    else {
      const r = await turn(fill(P.med.ask, vars), "MED");
      if (r.btn === "med" || r.c?.type === "MED_YES") { ctxData.med = "Y"; store.saveLocal({ med: { ...store.local().med, morning: "Y" } }); await say(P.med.yes); }
      else if (r.c?.type === "MED_NO") { ctxData.med = "N"; await say(P.med.no); }
      else await say(P.med.unclear);
    }

    // MOOD: 규칙 분류 → 필요할 때만 LLM A (좋은 날은 0회)
    setState("MOOD");
    const r = await turn(pick(P.mood.ask), "MOOD");
    let goExtend = false;
    if (r.btn === "ok") { ctxData.mood = 7; ctxData.moodSource = "rule"; await say(pick(P.mood.pos)); }
    else if (r.text) {
      const faceOk = lastFrame.face !== "dark" && lastFrame.face !== "tired" && lastFrame.change > -15;
      if (r.c.type === "MOOD_POS" && isShortPositive(r.text) && faceOk) { ctxData.mood = 7; ctxData.moodSource = "rule"; await say(pick(P.mood.pos)); }
      else {
        const a = await ask("A", { face: lastFrame.face, change: lastFrame.change, trendDown, answer: r.text });
        if (a) { ctxData.mood = a.m; ctxData.moodSource = "llm"; ctxData.concerns = a.c || ""; await say(a.r); goExtend = a.x === 1; }
        else await say(P.fail.llm);
      }
    }
    if (goExtend) { setState("EXTEND"); /* TODO(R4): LLM B 확장 대화 최대 4턴 + risk 연동. 지금은 건너뜀 */ }

    // PHRASE: 아침 한마디 → 키워드 한 번 듣기 ("다녀올게" 등)
    setState("PHRASE");
    const now = new Date(), s = store.local();
    const fe = (set?.familyEvents || []).find(e => e.date === store.local().date);
    const ph = pickPhrase({ moodLow: ctxData.mood !== null && ctxData.mood <= 3, weather: wx.ctx, month: now.getMonth() + 1, weekday: now.getDay(), familyEvent: fe || null, recentIds: s.phraseIds || [] });
    if (ph) {
      ctxData.phrase = ph.id; $("phrase").textContent = fill(ph.text, vars);
      store.saveLocal({ phraseIds: [...(s.phraseIds || []), ph.id].slice(-14) });
      await say(fill(ph.text, vars));
    }
    await keywordWindow();
    completed = true;
  } catch (e) { if (e !== ABORT) console.warn("flow 오류:", e); }
  await close(completed);
}

// 한마디 뒤 짧게 듣기: 일상 키워드만 응답
async function keywordWindow() {
  const h = await hear();
  if (!h.text) return;
  const c = classify(h.text, "IDLE");
  if (c.type === "EMERGENCY") await doEmergency();
  else if (DAILY[c.type]) await daily(c.type);
}

// CLOSE: 마무리 → 기록 저장(서버가 보호자 알림 생성) → IDLE
// 정상 완료(completed)일 때만 마무리·저장·greeted 기록. 중단·오류면 인사 완료로 치지 않음(기록·보호자 알림도 없음)
async function close(completed) {
  const d = ctxData; ctxData = null;
  if (!completed) { setState("IDLE"); return; }
  setState("CLOSE");
  try { await speak(d.noResponse >= 2 ? P.close.noResponse : P.close.basic); } catch { /* 계속 */ }
  const sum = sessionSummary(), t = store.local();
  const utter = d.secret ? [] : d.utterances;
  await store.saveSession({
    date: t.date, ts: Date.now(), kind: "morning",
    med: { name: vars.약이름, status: d.med }, mood: d.mood, moodSource: d.moodSource,
    face: { avg: sum.avg ?? 50, min: sum.min ?? 50, max: sum.max ?? 50 },
    concerns: d.concerns, extended: false, turns: 0, activities: [], risk: 0, welfare: null,
    noResponse: d.noResponse, secret: d.secret, phrase: d.phrase, utterances: utter, report: null, tokens: { in: 0, out: 0 },
  });
  store.saveLocal({ greeted: true });
  setState("IDLE");
}

// 대화 밖(인사 완료 후·대기 중) 버튼 반응. [도움 필요]는 doEmergency 가 따로 처리
async function idleButton(b) {
  if (b === "med") await speak(P.med.yes);          // 기록은 클릭 핸들러에서 이미 저장
  else if (b === "ok") await speak(pick(P.mood.pos));
}

// ───────── 얼굴 도착 → WAKE ─────────
async function onArrive() {
  if (!ready) { pendingArrive = true; return; }
  if (awayTs) { backWaiter?.("back"); return; }
  if (busy || state === "EMERGENCY") return;
  store.seen();
  if (isNight()) return;
  busy = true;
  try {
    setState("WAKE");
    if (!store.local().greeted) await morning();          // greeted 는 정상 완료 시 close() 에서 저장
    else {                                                // 이미 했으면 키워드 듣기만
      setState("IDLE");
      const h = await hear();
      if (h.btn) await idleButton(h.btn);
      else if (h.text) { const c = classify(h.text, "IDLE"); if (c.type === "EMERGENCY") await doEmergency(); else if (DAILY[c.type]) await daily(c.type); }
    }
  } catch (e) { if (e !== ABORT) console.warn(e); }
  finally { busy = false; ctxData = null; if (state !== "NIGHT") setState("IDLE"); refreshNight(); }
}

export async function start() {
  if (started) return; started = true;
  // 1) 이벤트 구독·버튼을 startVision 보다 먼저 등록 → 첫 face:arrive 를 놓치지 않음
  on("tokens", t => { $("tokens").textContent = `LLM ${t.calls}회`; });
  on("face", f => { lastFrame = { face: f.face, change: f.change }; facePresent = !!f.present; });
  on("face:arrive", onArrive);
  on("face:leave", d => { if (!ready) pendingArrive = false; if (busy && state !== "EMERGENCY") awayTs = d.ts; });
  on("fall", () => { if (!emerg) doEmergency(); });
  on("demo", d => {
    if (d.key === "time") { demoTime = d.value; refreshNight(); }
    else if (d.key === "moodTrend") trendDown = d.value === "down";
    else if (d.key === "reset") { store.saveLocal({ greeted: false, med: { morning: null, evening: null }, secret: false }); inbox = []; $("phrase").textContent = ""; $("message").textContent = ""; resetSession(); }
  });
  $("btnMed").onclick = () => {
    store.saveLocal({ med: { ...store.local().med, morning: "Y" } });
    if (busy) { pressed = "med"; if (listening) stopAll(); } else speak(P.med.yes);
  };
  $("btnOk").onclick = () => {
    if (state === "EMERGENCY") { const i = $("devInput"); if (i?.onkeydown) { i.value = "괜찮아"; i.onkeydown({ key: "Enter" }); } return; }
    if (busy) { pressed = "ok"; if (listening) stopAll(); } else idleButton("ok");
  };
  $("btnHelp").onclick = () => { doEmergency(); };

  // 2) 초기화: 음성 → 카메라 → 보호자 메시지 → 오늘 정보. 끝나기 전 도착 신호는 보류했다가 아래에서 처리
  await initSpeech(); await startVision($("video"));
  try { inbox.push(...await store.getMessages()); } catch { /* 메시지 없이 진행 */ }
  setInterval(async () => { inbox.push(...await store.getMessages()); }, 30000);
  try { wx = weatherLines(await store.getToday()); $("weatherIcon").dataset.icon = wx.icon || "sun"; } catch { /* 아이콘 기본값 */ }

  ready = true; refreshNight(); setInterval(refreshNight, 30000);
  if (pendingArrive) { pendingArrive = false; onArrive(); }   // 초기화 중 들어온 첫 도착 처리
}
