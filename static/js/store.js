// STUB (③가 진짜로 교체). 계약: docs/contracts.md 2장 store.js — 서버 스텁과 실제로 통신함
async function j(url, opt) { try { const r = await fetch(url, opt); return await r.json(); } catch { return { error: "network" }; } }
const post = (url, body) => j(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const LS = (k, v) => v === undefined ? JSON.parse(localStorage.getItem(k) || "null") : localStorage.setItem(k, JSON.stringify(v));
let settingsCache = null, lastSeenSent = 0, msgSince = 0;

// 신원
export function identity() {
  const s = LS("maum.senior"), g = LS("maum.guardian");
  return { role: LS("maum.lastRole"), seniorId: s?.seniorId || null, guardianId: g?.guardianId || null };
}
export async function registerSenior(name) {
  const r = await post("/api/seniors", { name }); if (r.error) return r;
  LS("maum.senior", { ...r, name }); LS("maum.lastRole", "senior"); return r;
}
export async function registerGuardian(name) {
  const r = await post("/api/guardians", { name }); if (r.error) return r;
  LS("maum.guardian", { ...r, name }); LS("maum.lastRole", "guardian"); return r;
}
export async function link(code) { return post("/api/link", { guardianId: identity().guardianId, code }); }
export function forget(role) { if (role) localStorage.removeItem(`maum.${role}`); localStorage.removeItem("maum.lastRole"); }
const sid = () => identity().seniorId, gid = () => identity().guardianId;

// 어르신(거울) 쪽
export async function getToday() { return j(`/api/today?seniorId=${sid()}`); }
export async function memory() { const r = await j(`/api/memory?seniorId=${sid()}`); return Array.isArray(r.items) ? r.items : []; }
export async function getSettings() { return settingsCache ||= await j(`/api/settings?seniorId=${sid()}`); }
export async function saveSession(record) { return post("/api/record", { seniorId: sid(), record }); }
export async function seen() { if (Date.now() - lastSeenSent < 60000) return { ok: true }; lastSeenSent = Date.now(); return post("/api/seen", { seniorId: sid(), ts: Date.now() }); }
export async function sendAlert(alert) { return post("/api/alerts", { seniorId: sid(), ...alert }); }
export async function getMessages() {
  const r = await j(`/api/messages?seniorId=${sid()}&since=${msgSince}`); const m = r.messages || [];
  if (m.length) msgSince = m[m.length - 1].ts; return m;
}
const KEY = "maum.local", today = () => new Date().toISOString().slice(0, 10).replace(/-/g, "");
export function local() { const s = LS(KEY); return s?.date === today() ? s : { date: today(), greeted: false, med: { morning: null, evening: null }, phraseIds: s?.phraseIds || [], secret: false }; }
export function saveLocal(patch) { LS(KEY, { ...local(), ...patch }); }

// 보호자 쪽
export async function mySeniors() { return (await j(`/api/guardians/${gid()}/seniors`)).seniors || []; }
export async function getAlerts(since = 0) { return (await j(`/api/alerts?guardianId=${gid()}&since=${since}`)).alerts || []; }
export async function getHistory(seniorId, days = 14) { return (await j(`/api/history?seniorId=${seniorId}&days=${days}`)).records || []; }
export async function getSettingsOf(seniorId) { return j(`/api/settings?seniorId=${seniorId}`); }
export async function updateSettings(seniorId, patch) { return j(`/api/settings?seniorId=${seniorId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) }); }
export async function sendMessage(seniorId, text) { return post("/api/messages", { seniorId, from: LS("maum.guardian")?.name || "보호자", text }); }
