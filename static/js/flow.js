// flow.js (①) — 상태 머신. 계약: docs/contracts.md 2장 flow.js / 명세: docs/02, docs/04
// NIGHT · IDLE · WAKE · GREET · MED · MOOD · EXTEND · PHRASE · CLOSE · EMERGENCY
// 다른 모듈의 기능(표정 점수·LLM·응급 카운트다운)은 다시 만들지 않고 그대로 부른다.
import { on } from "./bus.js";
import { P, fill, pick, pickPhrase } from "./phrases.js";
import { classify } from "./rules.js";
import { weatherLines } from "./weather.js";
import { initSpeech, speak, listen, stopAll, startWake, stopWake } from "./speech.js";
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
let noMedCtx = false;                   // true 면 LLM 에 약 정보 안 넘김 (호출어·버튼으로 시작한 자유 대화)
let todayData = null;                   // /api/today 응답 (M 의 ctx 재료)
let aiLabel = "", tokenCalls = 0;       // #tokens 옆 "AI 실제/가짜" 표시용
const MAX_TURNS = 8;                    // M 대화 최대 턴

const setState = s => {
  state = s; document.body.dataset.state = s; console.log("[flow] 상태", s);
  const tb = $("talkBtn"); if (tb) tb.hidden = s !== "IDLE" && s !== "NIGHT";   // 대화 시작 버튼은 대기·밤 모드에서만 보임 (누르는 건 사람이 직접 하는 일)
};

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
// chat=true(M 대화 중): 짧은 명령("다시", "그만")만 키워드로 처리하고, 나머지 말은 전부 LLM 에 넘긴다.
// ("잠을 못 잤어" 가 SLEEP 으로, "아파" 가 응급 후 같은 질문 반복으로 빠지던 문제 방지)
async function turn(q, st, chat = false) {
  let text = q, silent = 0;
  for (let n = 0; n < 5; n++) {
    await say(text);
    const h = await hear();
    if (h.btn) return h;
    if (!h.text) { if (silent++ >= 1) { if (ctxData) ctxData.noResponse++; return { text: null }; } text = P.reask.again; continue; }
    const c = classify(h.text, st);
    const short = h.text.replace(/\s/g, "").length <= 8;
    if (c.type === "REPEAT" && (!chat || short)) { text = q; continue; }
    if (c.type === "STOP" && (!chat || short)) { await say(P.daily.stop); throw ABORT; }
    if (c.type === "EMERGENCY") {
      await doEmergency();
      if (!chat) { text = q; continue; }
      if (ctxData) ctxData.emergencyDone = true;          // 대화 중이면 응급 확인 후 그 말에 이어서 대화
    } else if (chat) {
      if (c.type === "SECRET") { store.saveLocal({ secret: true }); if (ctxData) ctxData.secret = true; }
    } else if (DAILY[c.type]) { await daily(c.type); text = q; continue; }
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
    med: noMedCtx ? null : vars.약이름, medDone: ctxData.med === "Y", message: message || null,   // 호출어 대화(noMedCtx)에서는 약 이름을 LLM 에 주지 않음 → 이미 확인한 약을 또 묻지 않음
    face: faceCtx(lastFrame.face), turn: n,
    todo: [...todo], urgent: todo.length > 0 && n >= 3,   // 3턴째부터는 남은 필수 일을 꼭 말하게 함
    air: AIR[t.air && t.air.grade] || null,
    event: t.event && t.event.name ? { name: t.event.name, place: t.event.place || "" } : null,
    welfare: w ? { name: w.name, summary: w.summary || "" } : null,
  };
}

// M 의 did·med 는 참고만 (로그). todo 제거와 약 기록은 아래 코드 판정(날씨 정규식, 약 질문, classify)으로만 한다.
function applyM(m) {
  if (m.m !== null) { ctxData.mood = m.m; ctxData.moodSource = "llm"; }
  console.log("[flow] M 참고값 (적용 안 함) did=", m.did, "med=", m.med);
  ctxData.risk = Math.max(ctxData.risk, m.risk);
}

const MED_Q_RE = /[?？]|셨어요|셨나요|으셨/;
const same = (a, b) => { const x = String(a).trim(), y = String(b).trim(); return x === y || x.slice(0, 15) === y.slice(0, 15); };
const markMed = (todo, v) => {
  ctxData.med = v; drop(todo, "med");
  if (v === "Y") store.saveLocal({ med: { ...store.local().med, morning: "Y" } });
};
// 약을 물었는가: 약 이름이 있거나 "약 + 드셨/챙기/먹" (약속·약간 같은 말은 제외)
const asksMed = t => (vars.약이름 && vars.약이름 !== "약" && t.includes(vars.약이름)) || /약\s*(을|은|는)?\s*(드셨|챙기|드실|먹)/.test(t);
// LLM 이 실패하거나 같은 말을 반복할 때 쓰는 중립 문장 (슬픈 얘기에 "다행이에요" 가 나오지 않게)
const CHAT_FALLBACK = ["그러셨구나. 조금만 더 얘기해 주실래요?", "네, 듣고 있어요. 천천히 말씀해 주세요.", "그 얘기 조금 더 들려주세요."];
const fallbackLine = prev => CHAT_FALLBACK.find(s => !prev.some(p => same(p, s))) || CHAT_FALLBACK[0];

// 대화 순서 (필수 일은 코드가 보장)
//  ① 첫 인사 = 고정 인사 + 오늘 날씨 문장(weatherLines 그대로) + 보호자 메시지  → 날씨는 무조건 정확히 한 번
//  ② 첫 대답 → ask("M") 이 반응 + 약 질문. 약 질문이 빠졌으면 코드가 "{약} 드셨어요?" 를 붙임
//  ③ 다음 대답은 rules.classify(MED) 로 판정. 애매하면 한 번 더 물음
//  ④ 그 뒤 자유 대화 (최대 MAX_TURNS). LLM 실패는 1번 재시도 → 중립 문장으로 계속
async function converse(todo, opener) {
  const hist = [];
  const msgs = inbox.splice(0);
  const message = msgs.length ? msgs.map(m => `${m.from}: ${m.text}`).join(" / ") : null;
  if (message) $("message").textContent = message;

  let line = opener ?? fill(pick(nowHour() < 11 ? P.greet.morning : P.greet.afternoon), vars);
  if (todo.includes("weather") && (wx.lines || []).length) { line += " " + wx.lines.join(" "); drop(todo, "weather"); console.log("[flow] 날씨: 첫 인사에 포함"); }
  for (const m of msgs) line += ` 그리고 ${m.from} 님이 "${m.text}" 하고 메시지 보내셨어요.`;
  hist.push({ who: "me", text: line });
  console.log("[flow] 대화 시작 todo=", [...todo]);

  let memory = [];
  try { memory = (await store.memory()).map(m => m.text); } catch { /* 기억 없이 진행 */ }
  console.log("[flow] 기억", memory.length);
  const askM = async (n, avoid) => {
    const ctx = buildCtx(n, todo, message);
    ctx.memory = memory;
    ctx.weatherTold = true;
    ctx.urgent = todo.includes("med");
    if (avoid) ctx.avoid = avoid;
    console.log("[flow] history", hist.length);
    return (await ask("M", { history: hist.slice(-6), ctx })) || (await ask("M", { history: hist.slice(-6), ctx }));   // 실패 시 1번 재시도
  };
  let medTries = 0, awaitMed = false, fails = 0;

  for (let n = 1; n <= MAX_TURNS; n++) {
    const r = await turn(line, "MOOD", true);
    let said;
    if (r.btn === "med") { said = "(복용 완료 버튼을 눌렀어요)"; markMed(todo, "Y"); console.log("[flow] 약: 버튼으로 복용 기록"); }
    else if (r.btn === "ok") said = "괜찮아요";
    else if (r.text) said = r.text;
    else { console.log("[flow] 무응답으로 대화 중단"); return; }

    if (awaitMed && r.text && todo.includes("med")) {
      const t = classify(r.text, "MED").type;
      console.log("[flow] 약 답 판정", t, "←", r.text);
      if (t === "MED_YES") markMed(todo, "Y"); else if (t === "MED_NO") markMed(todo, "N");
    }
    awaitMed = false;
    hist.push({ who: "user", text: said });

    const prev = hist.filter(h => h.who === "me").slice(-2).map(h => h.text);
    let m = await askM(n, null);
    if (m && prev.some(p => same(p, m.r))) {
      console.log("[flow] 반복 감지 → avoid 로 재질문");
      const m2 = await askM(n, prev);
      m = m2 && !prev.some(p => same(p, m2.r)) ? m2 : { ...m, r: fallbackLine(prev), end: 0 };
    }
    if (!m) {
      fails++;
      console.log("[flow] M 실패", fails, "→ 중립 문장");
      if (fails >= 2) { await say(P.fail.llm); return; }
      m = { r: fallbackLine(prev), m: null, med: null, did: [], end: 0, risk: 0 };
    } else fails = 0;
    console.log("[flow] M 응답", n, "r=", m.r);
    ctxData.turns = n; applyM(m);
    let text = m.r;

    // 약 보장: 아직 확인 전이면 이번 말에 약 질문이 있어야 함. 없으면 코드가 붙임 (최대 2번)
    if (m.end !== 1 && todo.includes("med") && medTries < 2) {   // 끝낼 땐 약 질문을 붙이지 않음 → finishTodo 가 고정 문장으로 묻고 답을 들음
      if (!asksMed(text)) { text += ` ${vars.약이름} 드셨어요?`; console.log("[flow] 약: 질문 덧붙임"); }
      medTries++; awaitMed = true;
    }
    console.log("[flow] todo 남음", [...todo]);

    hist.push({ who: "me", text });
    if (m.risk >= 3 && !ctxData.emergencyDone) { ctxData.emergency = true; await say(text); await doEmergency(); return; }
    if (n === MAX_TURNS || m.end === 1) { await say(text); return; }   // 남은 할 일은 finishTodo 가 처리
    line = text;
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
  try { todayData = await store.getToday(); wx = weatherLines(todayData); console.log("[flow] 날씨 출처", todayData?.weather?.source, "비?", todayData?.weather?.umbrella); } catch { /* 이전 값 유지 */ }
  $("weatherIcon").dataset.icon = wx.icon || "sun";

  try {
    // GREET: 알림음 → 고정 인사 한 줄. 이후 대화는 처음부터 끝까지 ask("M") (A·B 는 부르지 않음)
    setState("GREET"); await chime();
    const todo = ["weather"];                              // 안전장치: 끝나기 전에 꼭 해야 할 일
    const doneMed = forceDay() ? null : store.local().med?.morning;   // ?day=1 테스트 중에는 매번 약을 다시 물음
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

// ───────── 호출어 "마음아" → 대화 다시 시작 (대기 중 + 얼굴이 보일 때만) ─────────
function idleWait() {
  if (state === "IDLE" && facePresent && ready && !busy && !emerg) startWake(onWake);
}
async function onWake(fromButton = false) {
  if (!ready || busy || emerg) return;
  if (state !== "IDLE" && !(fromButton === true && state === "NIGHT")) return;   // 호출어는 낮 대기 중만, 버튼은 밤에도 허용
  stopWake();
  busy = true;
  try {
    setState("MOOD");
    const set = await store.getSettings();
    vars = { 호칭: set?.name || "어르신", 약이름: set?.meds?.[0]?.name || "약", 보호자: set?.guardianName || "가족" };
    ctxData = { med: store.local().med?.morning || null, mood: null, moodSource: null, concerns: "", noResponse: 0, utterances: [], secret: !!store.local().secret, phrase: null, turns: 0, risk: 0, emergency: false };
    noMedCtx = true;
    if (!todayData) { try { todayData = await store.getToday(); wx = weatherLines(todayData); } catch { /* 행사·날씨 없이 진행 */ } }   // 아침 인사를 건너뛴 경우 ctx(행사·날씨) 재료가 비어 있던 문제
    await converse([],"네, 말씀하세요. 무슨 얘기를 나눠 볼까요?");   // 할 일 없이 LLM 과 자유 대화
  } catch (e) { if (e !== ABORT) console.warn(e); }
  finally { noMedCtx = false; busy = false; ctxData = null; if (state !== "NIGHT") setState("IDLE"); refreshNight(); idleWait(); }
}

// ───────── 얼굴 도착 → WAKE ─────────
async function onArrive() {
  if (!ready) { pendingArrive = true; return; }
  if (awayTs) { backWaiter?.("back"); return; }
  if (busy || state === "EMERGENCY") return;
  store.seen();
  if (isNight()) return;
  busy = true;
  stopWake();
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
  finally { busy = false; ctxData = null; if (state !== "NIGHT") setState("IDLE"); refreshNight(); idleWait(); }
}

export async function start() {
  if (started) return; started = true;
  // 1) 이벤트 구독·버튼을 startVision 보다 먼저 등록 → 첫 face:arrive 를 놓치지 않음
  renderTokens();
  fetch("/api/status").then(r => r.json()).then(s => { aiLabel = s.mock ? "AI 가짜" : "AI 실제"; renderTokens(); }).catch(() => { /* 표시만 생략 */ });   // 시작 시 한 번
  on("tokens", t => { tokenCalls = t.calls; renderTokens(); });
  on("face", f => { lastFrame = { face: f.face, change: f.change }; facePresent = !!f.present; });
  on("face:arrive", onArrive);
  on("face:leave", d => { if (!ready) pendingArrive = false; stopWake(); if (busy && state !== "EMERGENCY") awayTs = d.ts; });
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
  $("talkBtn").onclick = () => { onWake(true); };

  // 2) 초기화: 음성 → 카메라 → 보호자 메시지 → 오늘 정보. 끝나기 전 도착 신호는 보류했다가 아래에서 처리
  await initSpeech(); await startVision($("video"));
  try { inbox.push(...await store.getMessages()); } catch { /* 메시지 없이 진행 */ }
  setInterval(async () => { inbox.push(...await store.getMessages()); }, 30000);
  try { wx = weatherLines(await store.getToday()); $("weatherIcon").dataset.icon = wx.icon || "sun"; } catch { /* 아이콘 기본값 */ }

  ready = true; refreshNight(); setState(state); setInterval(refreshNight, 30000);   // 준비 끝 → #talkBtn 표시(IDLE일 때)
  if (pendingArrive) { pendingArrive = false; onArrive(); }   // 초기화 중 들어온 첫 도착 처리
}
