// STUB (②가 진짜로 교체). 계약: docs/contracts.md 2장 llm.js — 스텁은 서버를 부르지 않음(크레딧 0)
import { emit } from "./bus.js";
const t = { in: 0, out: 0, calls: 0 };
const MOCK = {
  A: { r: "잠을 설치셨구나. 밤에 무슨 걱정 있으셨어요?", m: 3, x: 1, c: "s" },
  B: { r: "따님 생각이 많이 나셨군요. 같이 갔던 곳 중에 기억나는 데 있으세요?", m: 3, k: 1, e: 0 },
  C: { h: "요즘 잠을 잘 못 주무세요", s: "밤에 잠을 설친다고 하셨어요.", t: "오늘 저녁 전화 한 통 드려 보세요." },
};
export async function ask(kind, input) { await new Promise(r => setTimeout(r, 600)); t.calls++; emit("tokens", { ...t }); return { ...MOCK[kind] }; }
export function tokens() { return { ...t }; }
export function isDisabled() { return false; }
