// 記在這台手機裡的東西：手機編號、配對過的電腦（鑰匙是不能匯出的 CryptoKey）。
const db = new Promise((ok, no) => {
  const r = indexedDB.open("orbit", 1);
  r.onupgradeneeded = () => (r.result.createObjectStore("pcs", { keyPath: "id" }), r.result.createObjectStore("meta"));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const run = async (store, mode, f) => {
  const t = (await db).transaction(store, mode), r = f(t.objectStore(store));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => no(t.error ?? new Error("手機存不了資料"));
  });
};
export const pcs = () => run("pcs", "readonly", (s) => s.getAll());
export const save = (pc) => run("pcs", "readwrite", (s) => s.put(pc));
export const forget = (id) => run("pcs", "readwrite", (s) => s.delete(id));
export async function device() {
  const d = await run("meta", "readonly", (s) => s.get("device"));
  if (d) return d;
  const n = crypto.getRandomValues(new Uint8Array(16));
  await run("meta", "readwrite", (s) => s.put(n, "device"));
  return n;
}
/** 看畫面的設定、配色、用過的配對碼。沒有也能用的小東西 */
export const pref = {
  get: (k, d) => {
    try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; }
  },
  set: (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  },
};
