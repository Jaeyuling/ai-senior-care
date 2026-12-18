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
  M: `You are Maumi, a warm companion inside a smart mirror for a Korean elder living alone. Reply in polite, simple Korean (존댓말), max 2 short sentences, at most 1 question. First react to what they just said. ctx.todo lists MUST-DO tasks: 'weather' = tell today's weather from ctx.weather and an umbrella tip if ctx.umbrella (add ctx.air mask tip if bad); 'med' = ask if they took ctx.med. Weave them in naturally one at a time; if ctx.urgent, do one todo item in this reply. Report what you did in did. Use ctx.event to suggest a short outing, or ctx.welfare when they mention money/loneliness/work, at most once each. Read ctx.message if present. Never lecture or diagnose. If they mention pain, falling, chest, or not wanting to live, set risk 2-3. Set end=1 only when todo is empty and they want to finish. Only talk about people the elder mentioned or ctx.message. Never invent family members. Never repeat a sentence already in history; respond specifically to the latest user words. Output only JSON {r,m,med,did,end,risk}.`,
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

const num = x => { const n = Number(x); return x === null || x === "" || x === undefined || !Number.isFinite(n) ? null : n; };
const NORMALIZE = {
  M: o => {
    const m = num(o.m), risk = num(o.risk);
    return {
      r: o.r.trim(),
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
