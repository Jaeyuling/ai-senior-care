// 시연 모드 패널 (④ 소유). 계약: docs/contracts.md 7장, 설계: docs/16_demo_mode.md
// D 키로 열고 닫음. 다른 모듈은 직접 건드리지 않고 emit("demo", {key, value}) 와 /api/demo 만 사용.
// 모든 동작은 시뮬레이션이며, 패널 안내 문구에 그렇게 표시합니다. LLM 호출 없음.
import { emit } from "./bus.js";

const DAY_HOURS = 24;
let offsetHours = 0; // 이번 시연에서 누적한 시간 오프셋 (서버 값과 맞춤)
let panel = null;
let statusEl = null;

// 패널 버튼 정의 (docs/16 표 기준)
const ACTIONS = [
  { label: "비 오는 날", note: "우산 안내", run: () => weather("rain", "비 오는 날") },
  { label: "맑은 날", note: "우산 안내 없음", run: () => weather("clear", "맑은 날") },
  { label: "표정 어둡게", note: "표정 강제: dark", run: () => face("dark", "표정을 어둡게") },
  { label: "표정 밝게", note: "표정 강제: smile", run: () => face("smile", "표정을 밝게") },
  { label: "쓰러짐 시뮬레이션", note: "응급 장면", run: fallSim },
  { label: "시간 +24시간", note: "하루 미감지 알림", run: plus24 },
  { label: "시연 데이터 초기화", note: "오늘 기록·표정 되돌림", run: reset },
];

function say(msg) {
  if (statusEl) statusEl.textContent = `[시뮬레이션] ${msg}`;
}

// 서버 호출 실패해도 화면 쪽 이벤트는 이미 나갔으므로 안내만 함
async function postDemo(body) {
  try {
    const r = await fetch("/api/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return r.ok;
  } catch {
    return false;
  }
}

function note(msg, ok) {
  say(ok ? msg : `${msg} (서버 반영 실패: 화면에만 적용됨)`);
}

async function weather(value, label) {
  emit("demo", { key: "weather", value });
  note(`${label}로 바꿨어요.`, await postDemo({ key: "weather", value }));
}

function face(value, label) {
  emit("demo", { key: "face", value });
  say(`${label}로 바꿨어요. 실제 얼굴 대신 이 표정으로 인식합니다.`);
}

function fallSim() {
  emit("fall", { ts: Date.now() }); // 계약 1장: fall 발행자는 demo ④ → flow ① → risk ②
  say("쓰러짐 상황을 흉내 냈어요. 응급 화면이 떠야 합니다.");
}

async function plus24() {
  offsetHours += DAY_HOURS;
  emit("demo", { key: "absence24h", value: null });
  note(`시간을 +24시간 앞당겼어요 (누적 +${offsetHours}시간).`,
    await postDemo({ key: "timeOffsetHours", value: offsetHours }));
}

async function reset() {
  offsetHours = 0;
  emit("demo", { key: "reset", value: null });
  emit("demo", { key: "face", value: "real" });
  note("시연 데이터를 초기화하고 실제 표정으로 되돌렸어요.",
    await postDemo({ key: "reset" }));
}

function isTyping(el) {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

function buildPanel() {
  const style = document.createElement("style");
  style.textContent = `
    #demoPanel{position:fixed;left:12px;bottom:12px;z-index:9999;width:260px;padding:12px;
      background:rgba(20,20,20,.92);color:#fff;border-radius:12px;font:14px/1.4 sans-serif;
      box-shadow:0 4px 16px rgba(0,0,0,.4)}
    #demoPanel h3{margin:0 0 4px;font-size:15px;display:flex;justify-content:space-between;align-items:center}
    #demoPanel .badge{font-size:11px;background:#e0a800;color:#000;border-radius:6px;padding:1px 6px}
    #demoPanel .hint{font-size:12px;color:#bbb;margin:0 0 8px}
    #demoPanel button{display:block;width:100%;margin:4px 0;padding:7px 8px;border:0;border-radius:8px;
      background:#2f6f5e;color:#fff;font-size:14px;text-align:left;cursor:pointer}
    #demoPanel button small{color:#cfe;opacity:.8;margin-left:6px}
    #demoPanel .status{margin-top:8px;font-size:12px;color:#ffe08a;min-height:2.8em}
    #demoPanel .close{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:0 4px}`;
  document.head.appendChild(style);

  const el = document.createElement("div");
  el.id = "demoPanel";
  el.hidden = true;

  const head = document.createElement("h3");
  head.innerHTML = '시연 모드 <span class="badge">시뮬레이션</span>';
  const close = document.createElement("button");
  close.className = "close";
  close.textContent = "×";
  close.setAttribute("aria-label", "패널 닫기");
  close.style.cssText = "display:inline;width:auto;margin:0;padding:0 4px;text-align:center";
  close.onclick = togglePanel;
  head.appendChild(close);
  el.appendChild(head);

  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "실제 날씨·감지가 아니라 시연용 조작입니다. D 키로 닫아요.";
  el.appendChild(hint);

  for (const a of ACTIONS) {
    const b = document.createElement("button");
    b.innerHTML = `${a.label}<small>${a.note}</small>`;
    b.onclick = () => a.run();
    el.appendChild(b);
  }

  statusEl = document.createElement("div");
  statusEl.className = "status";
  statusEl.setAttribute("aria-live", "polite");
  el.appendChild(statusEl);

  document.body.appendChild(el);
  return el;
}

function togglePanel() {
  if (!panel) return;
  panel.hidden = !panel.hidden;
}

export function initDemo() {
  if (panel) return;
  panel = buildPanel();
  document.addEventListener("keydown", e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (isTyping(e.target)) return;
    if (e.key === "d" || e.key === "D") togglePanel();
  });
}
