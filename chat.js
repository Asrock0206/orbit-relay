// 聊天室：用遠端的通行密碼認人。大群組＋一對一私訊，訊息留 7 天。
// 整個中繼站只有一間。連線閒著時休眠，不計時間；電腦端的程式在 integrations/chat。
// 每則 WebSocket 訊息是一行或多行「a=1&b=2」（URLSearchParams 的格式）：
//   電腦 → 這裡  t=hi&since=編號　t=say&to=對象（空的＝群組）&text=&tag=　t=del&n=編號
//   這裡 → 電腦  t=me　t=who（一個人）　t=gone　t=msg　t=del　t=err　t=ready（補完了）
// 對外的代號是密碼雜湊再雜湊一次的前 16 字，看到代號猜不回密碼，也不能拿去管理頁用。
import { DurableObject } from "cloudflare:workers";

const KEEP = 7 * 86400_000, BACK = 500, LEN = 500;
// 跟遠端共用免費額度：每 REPORT 則記進同一本用量簿，管理頁看得到
const REPORT = 50;
const BURST = 8, BURST_MS = 10_000, PER_DAY = 500, SOCKETS = 5;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
export const chatId = async (who) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("chat " + who))).slice(0, 16);
const line = (o) => new URLSearchParams(o).toString();

export class Chat extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.burst = new Map();
    this.used = new Map();
    this.sql.exec("CREATE TABLE IF NOT EXISTS msg(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, who TEXT NOT NULL, name TEXT NOT NULL, dest TEXT NOT NULL, text TEXT NOT NULL, tag TEXT NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS msg_at ON msg(at)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS msg_who ON msg(who, at)");
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // 現在可以用的人：代號 → 名稱
  async people() {
    const { people } = await this.env.ROOM.get(this.env.ROOM.idFromName("meter")).people();
    return new Map(await Promise.all(people.filter((p) => !p.off).map(async (p) => [await chatId(p.id), p.name])));
  }

  async trim() {
    this.sql.exec("DELETE FROM msg WHERE at < ?", Date.now() - KEEP);
    // 沒人上線也要準時刪
    if ((await this.ctx.storage.getAlarm()) === null) {
      const old = this.sql.exec("SELECT min(at) AS at FROM msg").one().at;
      if (old !== null) await this.ctx.storage.setAlarm(old + KEEP + 60_000);
    }
  }

  alarm() {
    return this.trim();
  }

  on(id) {
    return this.ctx.getWebSockets(id).some((s) => s.readyState === 1);
  }

  tell(to, o) {
    const t = line(o);
    for (const s of to) if (s.readyState === 1) try { s.send(t); } catch {}
  }

  async fetch(req) {
    const id = await chatId(req.headers.get("X-Orbit-Who"));
    const { 0: client, 1: ws } = new WebSocketPair();
    const had = this.on(id), mine = this.ctx.getWebSockets(id);
    for (const s of mine.slice(0, Math.max(0, mine.length - SOCKETS + 1))) s.close(4000, "這組密碼在太多台電腦上開著聊天");
    this.ctx.acceptWebSocket(ws, [id]);
    const who = req.headers.get("X-Orbit-Who");
    ws.serializeAttachment({ id, who });
    const all = await this.people(), name = all.get(id) ?? "";
    ws.send([line({ t: "me", id, name }), ...[...all].filter(([k]) => k !== id).map(([k, n]) => line({ t: "who", id: k, name: n, on: this.on(k) ? 1 : 0 }))].join("\n"));
    if (!had) this.tell(this.ctx.getWebSockets().filter((s) => s !== ws), { t: "who", id, name, on: 1 });
    return new Response(null, { status: 101, webSocket: client });
  }

  count(who) {
    const n = (this.used.get(who) ?? 0) + 1;
    this.used.set(who, n % REPORT);
    if (n === REPORT) this.ctx.waitUntil(this.env.ROOM.get(this.env.ROOM.idFromName("meter")).add(n, who).catch(() => {}));
  }

  // 這幾個人看得到這則
  audience(m) {
    return m.dest === "" ? this.ctx.getWebSockets() : [...this.ctx.getWebSockets(m.who), ...this.ctx.getWebSockets(m.dest)];
  }

  async webSocketMessage(ws, raw) {
    const { id, who } = ws.deserializeAttachment(), no = (text, tag = "") => this.tell([ws], { t: "err", text, tag });
    if (typeof raw !== "string" || raw.length > 8192) return ws.close(1009, "");
    this.count(who);
    // 每一種要求都算，亂送也不會把額度用光
    const now = Date.now(), b = (this.burst.get(id) ?? []).filter((t) => now - t < BURST_MS), q = new URLSearchParams(raw), tag = (q.get("tag") ?? "").slice(0, 40);
    if (b.length >= BURST * 4) return ws.close(4429, "送得太快了");
    b.push(now);
    this.burst.set(id, b);
    if (q.get("t") === "hi") {
      await this.trim();
      const since = Math.max(0, parseInt(q.get("since")) || 0);
      const v = this.sql.exec("SELECT * FROM msg WHERE n > ? AND (dest = '' OR dest = ? OR who = ?) ORDER BY n DESC LIMIT ?", since, id, id, BACK).toArray().reverse();
      for (let i = 0; i < v.length; i += 50) ws.send(v.slice(i, i + 50).map((m) => line({ t: "msg", ...m })).join("\n"));
      // 不在線上時被收回的：告訴它還剩哪些
      const kept = since ? this.sql.exec("SELECT n FROM msg WHERE n <= ? AND (dest = '' OR dest = ? OR who = ?) ORDER BY n DESC LIMIT ?", since, id, id, BACK * 2).toArray().map((r) => r.n) : [];
      return ws.send(line({ t: "ready", kept: kept.join(",") }));
    }
    if (q.get("t") === "del") {
      const n = parseInt(q.get("n")) || 0, m = this.sql.exec("DELETE FROM msg WHERE n = ? AND who = ? RETURNING *", n, id).toArray()[0];
      return m ? this.tell(this.audience(m), { t: "del", n, tag }) : no("這則訊息不能收回", tag);
    }
    if (q.get("t") !== "say") return;
    const text = [...(q.get("text") ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim()].slice(0, LEN).join(""), dest = q.get("to") ?? "";
    if (!text) return no("沒有內容", tag);
    // 同一則重送（剛好斷線、沒收到回音）：不要變成兩則
    const again = tag && this.sql.exec("SELECT * FROM msg WHERE who = ? AND at > ? AND tag = ?", id, now - 600_000, tag).toArray()[0];
    if (again) return this.tell([ws], { t: "msg", ...again });
    if (b.length > BURST) return no("送得太快了，等幾秒再送", tag);
    if (this.sql.exec("SELECT count(*) AS c FROM msg WHERE who = ? AND at > ?", id, now - 86400_000).one().c >= PER_DAY) return no("今天送太多則了，明天再聊", tag);
    const all = await this.people();
    if (!all.has(id)) return ws.close(4403, "通行密碼已經停用");
    if (dest && (dest === id || !all.has(dest))) return no("找不到這個人，可能已經停用", tag);
    const m = this.sql.exec("INSERT INTO msg(at, who, name, dest, text, tag) VALUES(?, ?, ?, ?, ?, ?) RETURNING *", now, id, all.get(id), dest, text, tag).one();
    await this.trim();
    this.tell(this.audience(m), { t: "msg", ...m });
  }

  // 管理頁停用或刪除：馬上離開
  kick(id) {
    for (const s of this.ctx.getWebSockets(id)) s.close(4403, "通行密碼已經停用");
    this.tell(this.ctx.getWebSockets().filter((s) => s.deserializeAttachment().id !== id), { t: "gone", id });
  }

  left(ws) {
    const { id } = ws.deserializeAttachment();
    if (!this.ctx.getWebSockets(id).some((s) => s !== ws && s.readyState === 1)) this.tell(this.ctx.getWebSockets().filter((s) => s !== ws), { t: "who", id, on: 0 });
  }
  webSocketClose(ws) {
    this.left(ws);
  }
  webSocketError(ws) {
    this.left(ws);
  }
}
