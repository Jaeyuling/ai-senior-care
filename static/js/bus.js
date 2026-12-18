// 이벤트 버스 (① 소유, 완성본). docs/contracts.md 1장
const handlers = {};
export function on(name, fn) { (handlers[name] ||= []).push(fn); }
export function off(name, fn) { handlers[name] = (handlers[name] || []).filter(f => f !== fn); }
export function emit(name, data) {
  for (const fn of handlers[name] || []) { try { fn(data); } catch (e) { console.error(`[bus] ${name}`, e); } }
}
