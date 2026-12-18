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

function pickVoice() {
  if (!("speechSynthesis" in window)) return;
  const list = speechSynthesis.getVoices();
  voice = list.find(v => v.lang === LANG) || list.find(v => v.lang && v.lang.replace("_", "-").startsWith("ko")) || null;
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

// 함정 #4: 문장 단위로 쪼개기
function splitSentences(text) {
  const parts = String(text).match(/[^.!?。！？\n]+[.!?。！？]*/g) || [];
  return parts.map(s => s.trim()).filter(Boolean);
}

function setSubtitle(t) {
  const el = document.getElementById("subtitle");
  if (el) el.textContent = t;
}

function speakOne(sentence, rate) {
  return new Promise(resolve => {
    setSubtitle(sentence);
    if (!("speechSynthesis" in window)) {
      console.log("[마음이]", sentence);
      setTimeout(resolve, 400 + sentence.length * 40);
      return;
    }
    const u = new SpeechSynthesisUtterance(sentence);
    u.lang = LANG; u.rate = rate;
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
  const rate = opts.rate ?? 0.85;
  const prev = ttsDone;
  const myToken = speakToken;
  const run = (async () => {
    await prev;
    if (myToken !== speakToken) return; // stopAll 이후 취소
    // 함정 #1: 말하는 동안 마이크 끄기
    if (cancelListen) cancelListen(null);
    try { recog && recog.abort(); } catch (e) {}
    speaking = true;
    emit("speak:start", { text });
    for (const s of splitSentences(text)) {
      if (myToken !== speakToken) break;
      await speakOne(s, rate);
    }
    speaking = false;
    lastEnd = Date.now();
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

export function stopAll() {
  speakToken++;
  try { if ("speechSynthesis" in window) speechSynthesis.cancel(); } catch (e) {}
  try { recog && recog.abort(); } catch (e) {}
  if (cancelListen) cancelListen(null);
  if (speaking) { speaking = false; lastEnd = Date.now(); }
}
