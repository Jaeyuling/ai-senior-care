// vision.js (②) — MediaPipe Face Landmarker (CDN, VIDEO 모드, 초당 5회). 계약: docs/contracts.md 1·2장, 점수식: docs/10_inputs.md
import { emit, on } from "./bus.js";

const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const ARRIVE_MS = 1500, LEAVE_MS = 15000, INTERVAL = 200;

let landmarker = null, timer = null, keysBound = false, speaking = false;
let mode = "real";
const OVERRIDE = { smile: 80, dark: 30 };

let cur = { v: 50, face: "neutral" };   // 마지막 유효 프레임 (말하는 중엔 고정)
let base = 50;                          // change 기준점
let samples = [], smiledAt = null, bestV = -1, turnText = null;
let seenSince = null, lostSince = null, arrived = false, leaveSent = false;

on("speak:start", () => { speaking = true; });
on("speak:end", () => { speaking = false; });
on("demo", d => { if (d && d.key === "face") setOverride(d.value); });   // 시연 패널: smile | dark | real

function score(b) {
  const smile = (b.mouthSmileLeft + b.mouthSmileRight) / 2;
  const frown = (b.mouthFrownLeft + b.mouthFrownRight) / 2;
  const browDown = (b.browDownLeft + b.browDownRight) / 2;
  const eyeClose = (b.eyeBlinkLeft + b.eyeBlinkRight) / 2;
  let v = 50 + 60 * smile - 40 * frown - 25 * b.browInnerUp - 15 * browDown;
  v = Math.round(Math.max(0, Math.min(100, v)));
  const face = smile > 0.5 ? "smile" : v >= 60 ? "bright" : eyeClose > 0.5 ? "tired" : v < 35 ? "dark" : "neutral";
  return { v, face };
}

function labelOf(v) { return v >= 75 ? "smile" : v >= 60 ? "bright" : v < 35 ? "dark" : "neutral"; }

function tick(videoEl) {
  const ts = Date.now();
  let people = 0, blend = null;
  if (landmarker && videoEl.readyState >= 2) {
    try {
      const r = landmarker.detectForVideo(videoEl, performance.now());
      people = r.faceLandmarks ? r.faceLandmarks.length : 0;
      if (people > 0 && r.faceBlendshapes && r.faceBlendshapes[0]) {
        blend = {};
        for (const c of r.faceBlendshapes[0].categories) blend[c.categoryName] = c.score;
      }
    } catch (e) { /* 한 프레임 실패는 무시 */ }
  }
  if (mode !== "real") people = Math.max(people, 1);   // 시연용: 얼굴 없어도 존재로 취급
  const present = people > 0;

  // 점수 (말하는 중에는 표정 무시 → 직전 값 유지)
  if (!speaking) {
    if (mode !== "real") cur = { v: OVERRIDE[mode], face: labelOf(OVERRIDE[mode]) };
    else if (blend) cur = score(blend);
  }
  const frame = { v: cur.v, face: cur.face, change: cur.v - base, people, present, ts };
  if (present && !speaking) {
    samples.push(cur.v);
    if (cur.face === "smile" && cur.v > bestV && turnText) { bestV = cur.v; smiledAt = turnText; }
  }
  const el = document.getElementById("faceScore");
  if (el) el.textContent = present ? `표정 ${cur.v} (${cur.face}) · ${people}명` : "얼굴 없음";
  emit("face", frame);

  // 도착·이탈
  if (present) {
    lostSince = null; leaveSent = false;
    if (seenSince === null) seenSince = ts;
    // 페이지 시작 때 이미 얼굴이 있어도 1.5초 연속 보이면 보냄. face:leave 뒤 다시 보이면 또 보냄 (arrived 가 false 로 돌아오므로)
    if (!arrived && ts - seenSince >= ARRIVE_MS) { arrived = true; console.log("[vision] face:arrive"); emit("face:arrive", { ts }); }
  } else {
    seenSince = null;
    if (lostSince === null) lostSince = ts;
    if (arrived && !leaveSent && ts - lostSince >= LEAVE_MS) { leaveSent = true; arrived = false; console.log("[vision] face:leave"); emit("face:leave", { ts }); }
  }
}

export async function startVision(videoEl) {
  // 시연용 임시 키: 스페이스바 = 도착, f = 쓰러짐
  if (!keysBound) {
    keysBound = true;
    document.addEventListener("keydown", e => {
      if (e.target && e.target.id === "devInput") return;
      if (e.code === "Space") { arrived = true; console.log("[vision] face:arrive (스페이스바)"); emit("face:arrive", { ts: Date.now() }); }
      if (e.key === "f") emit("fall", { ts: Date.now() });
    });
  }
  if (timer) return true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
    videoEl.srcObject = stream;
    await videoEl.play();
    const { FaceLandmarker, FilesetResolver } = await import(`${CDN}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    landmarker = await FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL },
      runningMode: "VIDEO", numFaces: 2, outputFaceBlendshapes: true,
    });
  } catch (e) {
    console.warn("vision 시작 실패:", e);
    landmarker = null;
    return false;   // 카메라 거부·모델 실패 → false (앱은 계속)
  }
  timer = setInterval(() => tick(videoEl), INTERVAL);
  return true;
}

export function sessionSummary() {
  if (!samples.length) return { avg: null, min: null, max: null, smiledAt: null };
  const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
  return { avg, min: Math.min(...samples), max: Math.max(...samples), smiledAt };
}
export function markTurn(text) { base = cur.v; turnText = text || null; }
export function resetSession() { base = 50; samples = []; smiledAt = null; bestV = -1; turnText = null; }
export function setOverride(m) { mode = m === "smile" || m === "dark" ? m : "real"; }
