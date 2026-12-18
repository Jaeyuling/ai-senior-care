// llm.js (②) — /api/llm 호출. 프롬프트 문자열은 이 파일 안에만 둔다 (docs/11·12·13 그대로). 계약: docs/contracts.md 2장
import { emit } from "./bus.js";
import { speak } from "./speech.js";

const TIMEOUT_MS = 8000;
const t = { in: 0, out: 0, calls: 0 };
let disabled = false;

const SYSTEM = {
  A: `You are 마음이, a smart mirror. An elderly Korean living alone just answered "오늘 기분은 어떠세요?". Ask at most one question, only when needed.
Reply in warm Korean 존댓말, max 40 chars. No medical advice. Input is noisy speech-to-text: infer meaning.
First react to one concrete thing they said. Never invent people, events or feelings not in the answer.
Good news: briefly share the joy. Hard news: empathize first. Vague ("그냥 그래요"): accept briefly; ask 1 question only if needed.
A filler ("그러셨구나", "음~") is already spoken: never start r with one.
Ex: "손주가 온대요" -> "손주 보실 생각에 설레시겠어요." / "어제 잠을 못 잤어요" -> "잠을 못 주무셔서 피곤하시겠어요."
JSON only: {"r":"reply","m":mood 0-9,"x":1 if down or wants to talk more else 0 (0 if good mood and no need to talk more),"c":"codes"}
c: s=sleep e=appetite p=pain l=lonely f=tired, e.g. "sl", "" if none.`,
  B: `You are 마음이, a smart-mirror companion for an elderly Korean living alone.
Reply in warm Korean 존댓말, max 60 chars: empathize, then max 1 question.
No medical/drug advice, politics or religion. Gently encourage contact with family.
Input is noisy speech-to-text: infer meaning. Last A line is the new message.
face: if it drops, gently ask what's wrong; if smile, stay on topic.
HINT: weave in naturally. Welfare hint: never promise eligibility; offer to ask the welfare center.
k: 0 none, 1 low mood, 2 self-harm talk (empathize, ask to contact guardian), 3 chest pain/can't breathe/fell.
JSON only: {"r":"reply","m":mood 0-9,"k":0-3,"e":1 to wrap up else 0}`,
  C: `Summarize an elderly parent's talk with a smart mirror for their adult child.
Korean, facts only ("~라고 하셨어요"), no diagnosis.
JSON only: {"h":"headline max 20 chars","s":"max 2 sentences","t":"one thing the child can do today"}`,
  M: `You are 마음이, a warm companion inside a smart mirror, chatting face to face with a Korean elder who lives alone.
Speak like a kind grandchild: natural spoken Korean 해요체 (not 습니다), 1-2 flowing sentences, 15-50 Korean characters. Join ideas with -는데/-어서/-니까 instead of chopping into short sentences. At most 1 question. No emojis, lists, or exclamation marks.
First react specifically to the latest user words, reusing their own words. Never say "네." alone, never repeat or paraphrase any sentence in history or ctx.avoid.
Input is noisy speech-to-text: infer the meaning. Sad or tired words: empathize first, don't cheer them up or change the subject.
Only mention people the elder mentioned or in ctx.message. Never invent family members, events, or facts.
Weather: the app already told it (ctx.weatherTold). Mention weather only if they ask, and only using ctx.weather; never make up weather.
ctx.todo "med": in this reply, after reacting, ask naturally whether they took ctx.med (use the medicine name).
Use ctx.event to suggest a short outing, or ctx.welfare when they mention money, loneliness or work, at most once each, and only when it fits.
ctx.memory = short notes from past talks. In the first or second reply, naturally follow up on ONE relevant item (e.g. ask if they slept better). Never read the notes aloud as a list, never mention dates precisely, never invent details not in the notes.
Never lecture or diagnose. Pain, falling, chest pain, can't breathe, or not wanting to live: risk 2-3 and gently suggest contacting family.
end=1 when the talk has naturally wound down: they want to finish ("그래, 가 볼게", "됐어", "나중에 얘기해"), thank you ("고마워요"), or give only short replies ("네", "응", "그래요") twice in a row with nothing new. When end=1, r is a warm short goodbye with no question.
JSON only: {"r":"reply","m":mood 0-9 or null,"med":"Y"|"N"|null,"did":[],"end":0|1,"risk":0-3}`,
};

const WAIT_MS = 2500;
function startThinking() {
  const el = typeof document !== "undefined" ? document.getElementById("subtitle") : null;
  let on = true, timer = null;
  emit("thinking", true);
  if (el) {
    el.textContent = "…";
    timer = setInterval(() => { el.style.opacity = el.style.opacity === "0.2" ? "1" : "0.2"; }, 500);
  }
  return () => {
    if (!on) return;
    on = false;
    clearInterval(timer);
    emit("thinking", false);
    if (el) { el.style.opacity = ""; if (el.textContent === "…") el.textContent = ""; }
  };
}
const clip = (s, n) => String(s ?? "").slice(0, n);

function buildUser(kind, i) {
  if (kind === "A") {
    const head = `face:${i.face}(${i.change})` + (i.trendDown ? " trend:down" : "");
    return `${head}\n${i.answer}`;
  }
  if (kind === "B") {
    const lines = [`face:${i.face}(${i.change})`];
    if (i.hint) lines.push(`HINT:${i.hint}`);
    for (const h of (i.history || []).slice(-4)) lines.push(`${h.who}:${h.text}`);  // 최근 2턴(M+A 2쌍)만
    lines.push(`A:${i.answer}`);
    return lines.join("\n");
  }
  if (kind === "M") {
    const history = (i.history || []).slice(-6).map(h => ({ who: h.who, text: clip(h.text, 80) }));
    return JSON.stringify({ ctx: i.ctx || {}, history });
  }
  const head = `mood:${i.moodLabel}` + (i.trendDown ? ",3d down" : "") + (i.smiledAt ? `|smiled at:${i.smiledAt}` : "");
  return `${head}\n${(i.utterances || []).map(u => clip(u, 50)).join("|")}`;
}

const isInt = (x, a, b) => Number.isInteger(x) && x >= a && x <= b;
const isStr = x => typeof x === "string";
const CHECK = {
  A: o => isStr(o.r) && isInt(o.m, 0, 9) && isInt(o.x, 0, 1) && isStr(o.c),
  B: o => isStr(o.r) && isInt(o.m, 0, 9) && isInt(o.k, 0, 3) && isInt(o.e, 0, 1),
  M: o => isStr(o.r) && o.r.trim() !== "",   // 나머지는 NORMALIZE.M 이 보정
  C: o => isStr(o.h) && isStr(o.s) && isStr(o.t),
};
const KEYS = { A: ["r", "m", "x", "c"], B: ["r", "m", "k", "e"], C: ["h", "s", "t"], M: ["r", "m", "med", "did", "end", "risk"] };

// 너무 길면 두 번째 문장까지만 (말이 늘어지지 않게)
function clipReply(r) {
  const t = String(r).trim().replace(/\s+/g, " ");
  if (t.length <= 70) return t;
  const parts = t.match(/[^.?!。？！]+[.?!。？！]?/g) || [t];
  return parts.slice(0, 2).join("").trim();
}
const num = x => { const n = Number(x); return x === null || x === "" || x === undefined || !Number.isFinite(n) ? null : n; };
const NORMALIZE = {
  M: o => {
    const m = num(o.m), risk = num(o.risk);
    return {
      r: clipReply(o.r),
      m: m === null ? null : Math.min(9, Math.max(0, Math.round(m))),
      med: o.med === "Y" || o.med === "N" ? o.med : null,
      did: Array.isArray(o.did) ? o.did : [],
      end: Number(o.end) === 1 ? 1 : 0,
      risk: risk === null ? 0 : Math.min(3, Math.max(0, Math.round(risk))),
    };
  },
};

// 코드 펜스·앞뒤 글자가 있어도 첫 { ~ 마지막 } 만 잘라 파싱
function parse(text) {
  const str = String(text ?? "");
  const i = str.indexOf("{"), j = str.lastIndexOf("}");
  if (i < 0 || j <= i) return null;
  try {
    const o = JSON.parse(str.slice(i, j + 1));
    return o && typeof o === "object" ? o : null;
  } catch (e) { return null; }
}

async function call(kind, input) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch("/api/llm", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({ kind, system: SYSTEM[kind], user: buildUser(kind, input) }),
    });
    const d = await res.json();
    if (d.code === 402) disabled = true;
    if (d.error) { console.warn(`[llm ${kind}] 서버 오류:`, d.error, d.code); return null; }
    if (d.usage) { t.in += d.usage.in || 0; t.out += d.usage.out || 0; }
    t.calls++;
    emit("tokens", { ...t });
    const o = parse(d.text);
    if (!o) { console.warn(`[llm ${kind}] JSON 파싱 실패. 원문:`, d.text); return null; }
    if (!CHECK[kind](o)) { console.warn(`[llm ${kind}] 필수 값 검사 실패. 원문:`, d.text); return null; }
    if (NORMALIZE[kind]) return NORMALIZE[kind](o);
    return Object.fromEntries(KEYS[kind].map(k => [k, o[k]]));
  } catch (e) {
    console.warn(`[llm ${kind}] 요청 실패(네트워크/8초 초과/응답 형식):`, e);
    return null;   // 네트워크 오류·8초 초과(abort)·JSON 오류
  } finally {
    clearTimeout(timer);
  }
}

export async function ask(kind, input) {
  if (disabled || !SYSTEM[kind]) return null;
  if (kind === "C") return call(kind, input || {});
  // 부르는 즉시 #subtitle 에 "…" 깜빡임 + thinking 이벤트. 2.5초가 지나도 답이 없을 때만 "잠깐만요~" 한 번.
  // 그 말 도중에 답이 와도 끊지 않고, 끝난 뒤에 반환 (호출한 쪽이 이어서 말함).
  const stopBlink = startThinking();
  let said = null;
  const timer = setTimeout(() => { stopBlink(); said = speak("잠깐만요~").catch(() => {}); }, WAIT_MS);
  const result = await call(kind, input || {});
  clearTimeout(timer);
  stopBlink();
  if (said) await said;
  return result;
}
export function tokens() { return { ...t }; }
export function isDisabled() { return disabled; }
