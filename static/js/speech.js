// speech.js (①) — TTS/STT 래퍼. 계약: docs/contracts.md 2장 speech.js, 함정 docs/14 #1~#6
// 마이크가 없거나 거부/미지원이면 #devInput(Enter) 입력으로 계속 진행한다.
import { emit } from "./bus.js";

const LANG = "ko-KR";
const RESUME_DELAY = 300; // TTS 종료 후 마이크 켜기까지 (함정 #1)
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

let voice = null;
let sttOk = !!SR;        // false면 #devInput만 사용
let speaking = false;
let ttsDone = Promise.resolve();
let lastEnd = 0;
let recog = null;
let cancelListen = null;
let speakToken = 0;
let elevenFails = 0;      // 세션 중 2번 실패하면 브라우저 음성만
let curAudio = null;      // 재생 중인 오디오 (stopAll 이 즉시 멈춤)
let curStop = null;
const FETCH_MS = 2500;
const elevenOn = () => elevenFails < 2;
// 호출어 "마음아" 감지 (대기 중에만 켜짐). 말하기·듣기 중에는 잠시 멈춘다.
let wakeWanted = false, wakeHeld = false, wakeRecog = null, wakeCb = null;
const WAKE_RE = /마음\s*아/;

function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  const ko = speechSynthesis.getVoices().filter(v => (v.lang || "").replace("_", "-").toLowerCase().startsWith("ko"));
  // 자연스러운 목소리 우선: 크롬 "Google 한국의" → 엣지 Natural(Online) → 그 외 한국어
  voice = ko.find(v => /google/i.test(v.name)) || ko.find(v => /natural|online/i.test(v.name)) || ko.find(v => /sunhi|heami/i.test(v.name)) || ko[0] || null;
  if (voice) console.log("[tts] 목소리:", voice.name);
}

// 함정 #3: 목소리 목록은 늦게 로드됨
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = pickVoice;
}

export async function initSpeech() {
  pickVoice();
  let ok = "speechSynthesis" in window && !!SR;
  // 함정 #2: [켜기] 클릭 안에서 소리 잠금 해제 + 마이크 권한 선요청
  try {
    if ("speechSynthesis" in window) {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0; u.lang = LANG;
      speechSynthesis.speak(u);
    }
  } catch (e) { ok = false; }
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia && SR) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop());
    } catch (e) { sttOk = false; ok = false; }
  } else {
    sttOk = false; ok = false;
  }
  return ok;
}

// 함정 #4: 크롬은 긴 발화를 중간에 끊으므로 120자 넘을 때만 문장 경계에서 나누고, 나눈 조각은 틈 없이 이어 읽는다.
// (예전처럼 문장마다 따로 읽으면 사이사이 끊겨서 기계처럼 들림)
function chunks(text) {
  const parts = String(text).match(/[^.!?。！？\n]+[.!?。！？]*/g) || [String(text)];
  const out = []; let cur = "";
  for (const p of parts.map(s => s.trim()).filter(Boolean)) {
    if (cur && (cur + " " + p).length > 120) { out.push(cur); cur = p; } else cur = cur ? cur + " " + p : p;
  }
  if (cur) out.push(cur);
  return out;
}
// 읽기 전 정리: 이모지·괄호·따옴표·물결 제거, 느낌표는 마침표로 (억양이 튀지 않게)
function forVoice(t) {
  return String(t).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/[()\[\]"'“”‘’]/g, "")
    .replace(/~+/g, "").replace(/!+/g, ".").replace(/\s+/g, " ").trim();
}

function setSubtitle(t) {
  const el = document.getElementById("subtitle");
  if (el) el.textContent = t;
}

// 자막 박스(최대 2줄)에 딱 들어가는 "장"으로 나눈다: 문장 단위로 채우고, 한 문장이 넘치면 단어 단위로 쪼갠다.
function paginate(text) {
  const el = document.getElementById("subtitle");
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (!el) return [clean];
  const fits = t => { el.textContent = t; return el.scrollHeight <= el.clientHeight + 1; };
  const pages = []; let cur = "";
  const flush = () => { if (cur) pages.push(cur); cur = ""; };
  for (const sent of clean.split(/(?<=[.?!。！？])\s+/).filter(Boolean)) {
    if (cur && fits(cur + " " + sent)) { cur += " " + sent; continue; }
    flush();
    if (fits(sent)) { cur = sent; continue; }
    for (const w of sent.split(" ")) {          // 한 문장이 박스보다 길면 단어 단위로
      if (!cur || fits(cur + " " + w)) cur = cur ? cur + " " + w : w;
      else { flush(); cur = w; }
    }
  }
  flush();
  return pages.length ? pages : [clean];
}

// ElevenLabs mp3 를 /api/tts 에서 받아 object URL 로. 2.5초 넘거나 실패하면 null
async function fetchAudio(text) {
  if (!elevenOn()) return null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FETCH_MS);
  try {
    const r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: forVoice(text) }), signal: ctl.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return URL.createObjectURL(await r.blob());
  } catch (e) {
    elevenFails++;
    console.warn("[tts] eleven 실패", elevenFails, e.name === "AbortError" ? "2.5초 초과" : e.message);
    if (!elevenOn()) console.log("[tts] 엔진:", "browser");
    return null;
  } finally { clearTimeout(t); }
}

function playAudio(url, rate) {
  return new Promise(resolve => {
    const a = new Audio(url);
    curAudio = a;
    const finish = () => { if (curAudio === a) { curAudio = null; curStop = null; } URL.revokeObjectURL(url); resolve(); };
    curStop = () => { try { a.pause(); } catch (e) {} finish(); };
    a.onended = finish; a.onerror = finish;
    a.play().catch(finish);
  });
}

function speakOne(sentence, rate) {
  return new Promise(resolve => {
    if (!("speechSynthesis" in window)) {
      console.log("[마음이]", sentence);
      setTimeout(resolve, 400 + sentence.length * 40);
      return;
    }
    const u = new SpeechSynthesisUtterance(forVoice(sentence));
    u.lang = LANG; u.rate = rate; u.pitch = 1.05;
    if (voice) u.voice = voice;
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(guard); resolve(); } };
    u.onend = finish; u.onerror = finish;
    // onend 누락 대비 안전장치
    const guard = setTimeout(finish, 3000 + sentence.length * 400 / Math.max(rate, 0.3));
    speechSynthesis.speak(u);
  });
}

export async function speak(text, opts = {}) {
  text = String(text ?? "").trim();
  if (!text) return;
  const rate = opts.rate ?? 1.05;
  const prev = ttsDone;
  const myToken = speakToken;
  const run = (async () => {
    await prev;
    if (myToken !== speakToken) return; // stopAll 이후 취소
    // 함정 #1: 말하는 동안 마이크 끄기
    pauseWake();
    if (cancelListen) cancelListen(null);
    try { recog && recog.abort(); } catch (e) {}
    speaking = true;
    emit("speak:start", { text });
    const pages = paginate(text);          // 화면 크기는 speak 때마다 새로 계산
    console.log("[tts] 자막 장 수", pages.length);
    console.log("[tts] 엔진:", elevenOn() ? "eleven" : "browser");
    const pre = [];                        // 장마다 오디오를 미리 받아 둠 (현재 장 재생 중에 다음 장 요청)
    const getPre = i => (i < pages.length ? (pre[i] ||= fetchAudio(pages[i])) : null);
    getPre(0);
    let browserOnly = false;
    for (let i = 0; i < pages.length; i++) {   // 장마다: 자막 띄우고 → 읽고 → 틈 없이 다음 장 (마지막 장은 그대로 남김)
      if (myToken !== speakToken) break;
      const p = pages[i];
      setSubtitle(p);
      const url = browserOnly ? null : await getPre(i);
      if (myToken !== speakToken) { if (url) URL.revokeObjectURL(url); break; }
      getPre(i + 1);
      if (url) await playAudio(url, rate);
      else { browserOnly = true; await speakOne(p, rate); }   // 실패한 장부터 브라우저 음성
    }
    speaking = false;
    lastEnd = Date.now();
    resumeWake();
    emit("speak:end", { text });
  })();
  ttsDone = run.catch(() => {});
  return run;
}

export async function listen(opts = {}) {
  const timeout = opts.timeout ?? 8000;
  await ttsDone; // TTS 완전 종료 대기
  const wait = RESUME_DELAY - (Date.now() - lastEnd);
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  if (cancelListen) cancelListen(null);
  pauseWake();

  return new Promise(resolve => {
    const input = document.getElementById("devInput");
    let settled = false;
    let timer = null;

    const finish = value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cancelListen = null;
      if (input) input.onkeydown = null;
      try { recog && recog.abort(); } catch (e) {}
      recog = null;
      resumeWake();
      resolve(value || null);
    };
    cancelListen = finish;
    timer = setTimeout(() => finish(null), timeout);

    // 글 입력(항상 가능)
    if (input) {
      input.value = ""; input.focus();
      input.onkeydown = e => { if (e.key === "Enter") finish(input.value.trim()); };
    }

    // 음성 인식
    if (sttOk && SR) {
      try {
        const r = new SR();
        recog = r;
        r.lang = LANG; r.continuous = false; r.interimResults = false; r.maxAlternatives = 1;
        r.onresult = e => {
          const t = e.results[0] && e.results[0][0] ? e.results[0][0].transcript.trim() : "";
          finish(t);
        };
        r.onerror = e => {
          // 함정 #6: no-speech 등은 무응답(null) 처리
          if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") {
            sttOk = false; // 이후 #devInput만 사용
          }
          // 무음은 무응답으로 종료. 마이크 불가 + 입력창 있음이면 timeout까지 글 입력 대기
          if (e.error === "no-speech" || !input) finish(null);
        };
        r.onend = () => { if (!input) finish(null); };
        r.start();
      } catch (e) {
        sttOk = false;
        if (!input) finish(null);
      }
    } else if (!input) {
      finish(null);
    }
  });
}

// 대기 중 호출어 감지: "마음아"가 들리면 stopWake 후 cb() 호출. 연속 인식이 끊기면 자동으로 다시 켠다.
export function startWake(cb) {
  wakeCb = cb; wakeWanted = true; wakeHeld = false;
  wakeRun();
}
export function stopWake() {
  wakeWanted = false; wakeCb = null;
  try { wakeRecog && wakeRecog.abort(); } catch (e) {}
}
function pauseWake() {
  wakeHeld = true;
  try { wakeRecog && wakeRecog.abort(); } catch (e) {}
}
function resumeWake() {
  wakeHeld = false;
  if (wakeWanted) wakeRun();
}
function wakeRun() {
  if (!wakeWanted || wakeHeld || wakeRecog || !sttOk || !SR) return;
  try {
    const r = new SR();
    wakeRecog = r;
    r.lang = LANG; r.continuous = true; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0] ? e.results[i][0].transcript.trim() : "";
        if (WAKE_RE.test(t) && wakeCb) {
          console.log("[wake] 호출어 감지 ←", t);
          const cb = wakeCb;
          stopWake();
          cb();
          return;
        }
      }
    };
    r.onerror = e => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed" || e.error === "audio-capture") {
        wakeWanted = false; sttOk = false;
      }
    };
    r.onend = () => {
      if (wakeRecog === r) wakeRecog = null;
      if (wakeWanted && !wakeHeld) setTimeout(wakeRun, 300);   // Chrome 이 무음으로 끊으면 다시 켬
    };
    r.start();
  } catch (e) {
    wakeWanted = false; wakeRecog = null;
  }
}

export function stopAll() {
  speakToken++;
  try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {}
  if (curStop) curStop();
  try { recog && recog.abort(); } catch (e) {}
  if (cancelListen) cancelListen(null);
  if (speaking) { speaking = false; lastEnd = Date.now(); }
}
