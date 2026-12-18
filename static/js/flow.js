// flow.js (①) — 상태 머신. 계약: docs/contracts.md 2장 flow.js / 명세: docs/02, docs/04
// NIGHT · IDLE · WAKE · GREET · MED · MOOD · EXTEND · PHRASE · CLOSE · EMERGENCY
// 다른 모듈의 기능(표정 점수·LLM·응급 카운트다운)은 다시 만들지 않고 그대로 부른다.
import { on } from "./bus.js";
import { P, fill, pick, pickPhrase } from "./phrases.js";
import { classify } from "./rules.js";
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
let todayData = null;                   // /api/today 응답 (M 의 ctx 재료)
let aiLabel = "", tokenCalls = 0;       // #tokens 옆 "AI 실제/가짜" 표시용
const MAX_TURNS = 8;                    // M 대화 최대 턴

const setState = s => { state = s; document.body.dataset.state = s; console.log("[flow] 상태", s); };

function renderTokens() { $("tokens").textContent = `LLM ${tokenCalls}회` + (aiLabel ? ` · ${aiLabel}` : ""); }

// ───────── 시간 ─────────
// ?day=1 또는 localStorage "maum.forceDay"="1" → 밤(NIGHT 조용 모드) 건너뛰기 + 오늘 이미 인사했어도 다시 대화 (개발·시연용)
function forceDay() {
  try { return new URLSearchParams(location.search).get("day") === "1" || localStorage.getItem("maum.forceDay") === "1"; }
  catch { return false; }
}
function nowHour() { return demoTime ? parseInt(demoTime, 10) : new Date().getHours(); }
const isNight = () => { if (forceDay()) return false; const h = nowHour(); return h >= 22 || h < 6; };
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
    if (h.btn) return h;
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

// ───────── M 대화 (LLM 주도) ─────────
const faceCtx = f => (f === "smile" || f === "bright") ? "smile" : (f === "dark" || f === "tired") ? "dark" : "neutral";
const AIR = { 1: "미세먼지 좋음", 2: "미세먼지 보통", 3: "미세먼지 나쁨", 4: "미세먼지 매우 나쁨" };
const drop = (todo, k) => { const i = todo.indexOf(k); if (i >= 0) todo.splice(i, 1); };

// ctx 는 /api/today 에서 뽑은 짧은 값만 (원본 공공데이터는 넣지 않음)
function buildCtx(n, todo, message) {
  const t = todayData || {}, d = new Date(), w = t.welfare && t.welfare[0];
  return {
    name: vars.호칭, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
    weather: wx.lines || [], umbrella: !!(wx.ctx && wx.ctx.rain),
    med: vars.약이름, medDone: ctxData.med === "Y", message: message || null,
    face: faceCtx(lastFrame.face), turn: n,
    todo: [...todo], urgent: todo.length > 0 && n >= 3,   // 3턴째부터는 남은 필수 일을 꼭 말하게 함
    air: AIR[t.air && t.air.grade] || null,
    event: t.event && t.event.name ? { name: t.event.name, place: t.event.place || "" } : null,
    welfare: w ? { name: w.name, summary: w.summary || "" } : null,
  };
}

function applyM(m, todo) {
  if (m.m !== null) { ctxData.mood = m.m; ctxData.moodSource = "llm"; }
  if (m.med) {
    ctxData.med = m.med;
    if (m.med === "Y") store.saveLocal({ med: { ...store.local().med, morning: "Y" } });
    drop(todo, "med");
  }
  for (const k of m.did) drop(todo, k);
  ctxData.risk = Math.max(ctxData.risk, m.risk);
}

// 고정 인사 → (어르신 말 → ask("M") → 마음이 말) 최대 MAX_TURNS 턴. history 는 최근 6개만 전달.
async function converse(todo) {
  const hist = [];
  let message = null;
  if (inbox.length) {
    message = inbox.splice(0).map(m => `${m.from}: ${m.text}`).join(" / ");
    $("message").textContent = message;
  }
  let line = fill(pick(nowHour() < 11 ? P.greet.morning : P.greet.afternoon), vars);
  hist.push({ who: "me", text: line });
  for (let n = 1; n <= MAX_TURNS; n++) {
    const r = await turn(line, "MOOD");                  // line 을 말하고 어르신 말을 듣는다 (그만·반복·일상 키워드·응급 처리 포함)
    let said;
    if (r.btn === "med") { said = "(복용 완료 버튼을 눌렀어요)"; ctxData.med = "Y"; drop(todo, "med"); }
    else if (r.btn === "ok") said = "괜찮아요";
    else if (r.text) said = r.text;
    else return;                                          // 끝내 무응답 → 대화 중단
    hist.push({ who: "user", text: said });
    const m = await ask("M", { history: hist.slice(-6), ctx: buildCtx(n, todo, message) });
    message = null;                                       // 보호자 메시지는 첫 호출에만
    if (!m) { await say(P.fail.llm); return; }            // LLM 실패 → 고정 문장
    ctxData.turns = n; applyM(m, todo);
    hist.push({ who: "me", text: m.r });
    if (m.risk >= 3) { ctxData.emergency = true; await say(m.r); await doEmergency(); return; }
    if (n === MAX_TURNS || (m.end === 1 && !todo.length)) { await say(m.r); return; }
    line = m.r;                                           // 다음 턴에서 말하고 듣는다
  }
}

// M 이 끝내 못 한 필수 일(weather, med)은 고정 문장으로 마무리
async function finishTodo(todo) {
  if (todo.includes("weather")) { await say((wx.lines || []).join(" ")); drop(todo, "weather"); }
  if (todo.includes("med") && ctxData.noResponse < 2) {
    const r = await turn(fill(P.med.ask, vars), "MED");
    if (r.btn === "med" || r.c?.type === "MED_YES") { ctxData.med = "Y"; store.saveLocal({ med: { ...store.local().med, morning: "Y" } }); await say(P.med.yes); }
    else if (r.c?.type === "MED_NO") { ctxData.med = "N"; await say(P.med.no); }
    else await say(P.med.unclear);
    drop(todo, "med");
  }
}

// ───────── 아침 대화 ─────────
async function morning() {
  resetSession();
  let completed = false;                 // 끝까지 정상 진행했을 때만 true
  ctxData = { med: null, mood: null, moodSource: null, concerns: "", noResponse: 0, utterances: [], secret: !!store.local().secret, phrase: null, turns: 0, risk: 0, emergency: false };
  const set = await store.getSettings();
  vars = { 호칭: set?.name || "어르신", 약이름: set?.meds?.[0]?.name || "약", 보호자: set?.guardianName || "가족" };
  try { todayData = await store.getToday(); wx = weatherLines(todayData); } catch { /* 이전 값 유지 */ }
  $("weatherIcon").dataset.icon = wx.icon || "sun";

  try {
    // GREET: 알림음 → 고정 인사 한 줄. 이후 대화는 처음부터 끝까지 ask("M") (A·B 는 부르지 않음)
    setState("GREET"); await chime();
    const todo = ["weather"];                              // 안전장치: 끝나기 전에 꼭 해야 할 일
    const doneMed = store.local().med?.morning;
    if (doneMed) ctxData.med = doneMed; else todo.push("med");

    setState("MOOD");
    await converse(todo);
    if (!ctxData.emergency) await finishTodo(todo);        // M 이 못 한 필수 일은 고정 문장으로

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
  // 끝나면 ask("C") 로 보호자용 리포트 (비밀 모드이거나 말이 없으면 건너뜀 → 서버가 템플릿 리포트 생성)
  let report = null;
  if (utter.length) {
    const moodLabel = d.mood === null ? "ok" : d.mood <= 3 ? "low" : d.mood >= 7 ? "good" : "ok";
    report = await ask("C", { moodLabel, trendDown, smiledAt: sum.smiledAt || null, utterances: utter.slice(-6) });
  }
  await store.saveSession({
    date: t.date, ts: Date.now(), kind: "morning",
    med: { name: vars.약이름, status: d.med }, mood: d.mood, moodSource: d.moodSource,
    face: { avg: sum.avg ?? 50, min: sum.min ?? 50, max: sum.max ?? 50 },
    concerns: d.concerns, extended: d.turns >= 3, turns: d.turns, activities: [], risk: d.risk, welfare: null,
    noResponse: d.noResponse, secret: d.secret, phrase: d.phrase, utterances: utter, report, tokens: { in: 0, out: 0 },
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
    if (forceDay() || !store.local().greeted) await morning();   // greeted 는 정상 완료 시 close() 에서 저장 (?day=1 이면 매번 새로 시작)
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
  renderTokens();
  fetch("/api/status").then(r => r.json()).then(s => { aiLabel = s.mock ? "AI 가짜" : "AI 실제"; renderTokens(); }).catch(() => { /* 표시만 생략 */ });   // 시작 시 한 번
  on("tokens", t => { tokenCalls = t.calls; renderTokens(); });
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
