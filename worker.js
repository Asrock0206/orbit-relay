// Orbit 在外遠端的「房間」：電腦和手機都往外連進來，這裡只負責把兩邊的資料互相轉送。
// 內容在手機和電腦之間已經加密（src/secure.rs），這裡看不到。
//   /h/房號       電腦等手機（一直連著；沒事時休眠，不計時間）
//   /c/房號       手機連進來 → 通知電腦一個編號，等電腦用 /a 接上才開始
//   /a/房號/編號   電腦接這支手機
//   /chat         聊天（chat.js），一樣用通行密碼
// 房號 = 電腦的密語做 SHA-256 的前 16 位元組：只有知道密語的電腦能當主人；手機在家配對時才會拿到房號。
//
// 誰能用：電腦連進來要帶「通行密碼」（X-Orbit-Pass），由管理者在 /admin 產生、停用。這裡只存密碼的雜湊。
// 管理密碼是 Cloudflare 的 secret「ADMIN」（npx wrangler secret put ADMIN）。沒設定就一律不讓電腦連（寧可不能用，也不要變成誰都能用）。
// 給別人自己架的那份（self/）多了變數 OPEN=1：沒設定 ADMIN 時不用密碼；想要密碼的人設了 ADMIN 就會變成跟這裡一樣。
import { DurableObject } from "cloudflare:workers";
import ADMIN_PAGE from "./admin.html";
import { Chat, chatId } from "./chat.js";
export { Chat };

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (t) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));
// 抄寫時容易弄錯的都當成同一個：不分大小寫，O=0、I=L=1，空白和 - 不算
const open = (env) => !env.ADMIN && env.OPEN === "1";
const tidy = (t) => t.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
const chat = (env) => env.CHAT.get(env.CHAT.idFromName("chat"));
const book = (env) => env.ROOM.get(env.ROOM.idFromName("meter"));
const MAX_PHONES = 4;
// 用量上限（台灣時間早上 8 點，也就是 UTC 換日時歸零）。Cloudflare 免費方案每天 10 萬次，收到的訊息 20 則算 1 次。
// 每個房間（一支手機）24 萬則：一直走中繼看畫面約 2 小時；直接連線的不會用到。
// 全部加起來 150 萬則（7.5 萬次）：留四分之一給剛連線和打洞用。
// 超過後每次連線還是給 GRACE 則：夠登入、看清單、換成直接連線，只是不能一直靠中繼看畫面。
const ROOM_DAY = 240_000, ALL_DAY = 1_500_000, GRACE = 800, REPORT = 1000, OVER = 40;
const today = () => new Date().toISOString().slice(0, 10);
const WEST = ["SJC", "LAX", "SFO", "SEA", "PDX", "SAN", "SMF", "LAS", "PHX", "YVR"], ASIA = ["TPE", "KHH", "HKG", "NRT", "KIX", "FUK", "ICN"];

export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === "/admin") return new Response(ADMIN_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'" } });
    if (path === "/admin/api") return admin(req, env);
    if (path === "/chat") {
      if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("", { status: 426 });
      const who = env.ADMIN && (await book(env).enter(await sha("pass " + tidy(req.headers.get("X-Orbit-Pass") ?? ""))));
      if (!who) return new Response("", { status: 401 });
      return chat(env).fetch(new Request(req, { headers: { Upgrade: "websocket", "X-Orbit-Who": who } }));
    }
    const m = new URL(req.url).pathname.match(/^\/([hca])\/([0-9a-f]{32})(?:\/(\d{1,9}))?$/);
    if (!m) return new Response("Orbit", { status: 404 });
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("", { status: 426 });
    if (m[1] !== "c") {
      const key = req.headers.get("X-Orbit-Key") ?? "";
      if (!/^[0-9a-f]{64}$/.test(key)) return new Response("", { status: 403 });
      const raw = Uint8Array.from(key.match(/../g), (x) => parseInt(x, 16));
      if (hex(await crypto.subtle.digest("SHA-256", raw)).slice(0, 32) !== m[2]) return new Response("", { status: 403 });
    }
    let pass = "";
    if (m[1] === "h" && !open(env)) {
      if (!env.ADMIN) return new Response("", { status: 401 });
      pass = await book(env).enter(await sha("pass " + tidy(req.headers.get("X-Orbit-Pass") ?? "")));
      if (!pass) return new Response("", { status: 401 });
    }
    // 房間開在電腦進來的那個機房附近，資料才不會多繞。台灣的 ISP 常把免費的 workers.dev 送去美國西岸，
    // 這時房間開在亞洲反而要再繞回來（實測來回 605 毫秒，開在美西 295 毫秒）。房間第一次用時決定，之後不變
    const colo = req.cf?.colo ?? "", near = WEST.includes(colo) ? "wnam" : ASIA.includes(colo) ? "apac-ne" : undefined;
    return env.ROOM.get(env.ROOM.idFromName(m[2]), near && { locationHint: near }).fetch(new Request(req, { headers: [...req.headers].filter(([k]) => k !== "x-orbit-who").concat([["X-Orbit-Who", pass]]) }));
  },
};

async function admin(req, env) {
  const no = (t, status) => new Response(t, { status });
  if (!env.ADMIN) return no("還沒設定管理密碼", 401);
  if (req.method !== "POST") return no("", 405);
  // 兩邊都先做雜湊再比，時間長短不會洩漏猜對幾個字；猜錯要等一下
  let key = "";
  try { key = decodeURIComponent(req.headers.get("X-Admin") ?? ""); } catch {}
  // 同一個來源 15 分鐘內猜錯 10 次就先不理它（連對的也不收，才不會變成能不能繼續猜的提示）
  const b = book(env), from = req.headers.get("CF-Connecting-IP") ?? "";
  if (await b.tooMany(from)) return no("猜錯太多次了，請 15 分鐘後再試", 429);
  if ((await sha("admin " + key)) !== (await sha("admin " + env.ADMIN))) {
    await b.missed(from);
    await new Promise((r) => setTimeout(r, 1500));
    return no("管理密碼不對", 401);
  }
  const q = await req.json().catch(() => ({}));
  if (q.op === "list") return Response.json({ ...(await b.people()), max: +env.ALL_DAY || ALL_DAY });
  if (q.op === "add") {
    const name = String(q.name ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 30);
    if (!name) return no("請填名稱", 400);
    // 32 種字、16 個：80 位元，猜不到
    const abc = "0123456789ABCDEFGHJKMNPQRSTVWXYZ", pass = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => abc[x & 31]).join("").match(/.{4}/g).join("-");
    return (await b.addPerson(await sha("pass " + tidy(pass)), name)) ? Response.json({ pass }) : no("人數太多了（最多 200）", 400);
  }
  if (q.op === "off") await b.setOff(String(q.id), !!q.off);
  else if (q.op === "del") await b.remove(String(q.id));
  else return no("", 400);
  if (q.op === "del" || q.off) await chat(env).kick(await chatId(String(q.id)));
  return Response.json({});
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.use = { day: "", n: 0 }; // 今天這個房間轉送了幾則
    this.all = 0; // 上次回報時，全部房間合計
    this.since = 0; // 還沒回報的
    this.who = ""; // 這個房間的主人是哪一組通行密碼（雜湊）
    ctx.blockConcurrencyWhile(async () => {
      const s = await ctx.storage.get(["use", "who"]);
      this.use = s.get("use") ?? this.use;
      this.who = s.get("who") ?? "";
    });
  }

  // 只有名字叫 meter 的那個物件會被叫：把大家的用量加起來
  async add(n, who) {
    if (this.use.day !== today()) this.use = { day: today(), n: 0 };
    this.use.n += n;
    await this.ctx.storage.put("use", this.use);
    const p = who && (await this.ctx.storage.get("p:" + who));
    if (p) {
      if (p.day !== this.use.day) (p.day = this.use.day), (p.today = 0);
      p.today += n;
      await this.ctx.storage.put("p:" + who, p);
    }
    return { all: this.use.n, ok: !who || (!!p && !p.off) };
  }

  tooMany(ip) {
    const f = this.fails?.get(ip);
    return !!f && Date.now() - f.t < 900_000 && f.n >= 10;
  }

  missed(ip) {
    const m = (this.fails ??= new Map()), f = m.get(ip);
    if (m.size > 5000) m.clear();
    m.set(ip, f && Date.now() - f.t < 900_000 ? { n: f.n + 1, t: f.t } : { n: 1, t: Date.now() });
  }

  // ── 通行密碼簿（也只在 meter）──
  async enter(id) {
    const p = await this.ctx.storage.get("p:" + id);
    if (!p || p.off) return "";
    if (Date.now() - (p.seen ?? 0) > 600_000) await this.ctx.storage.put("p:" + id, { ...p, seen: Date.now() });
    return id;
  }

  async allowed(id) {
    const p = await this.ctx.storage.get("p:" + id);
    return !!p && !p.off;
  }

  async people() {
    const v = [...(await this.ctx.storage.list({ prefix: "p:" }))].map(([k, p]) => ({ id: k.slice(2), name: p.name, off: !!p.off, seen: p.seen ?? 0, today: p.day === today() ? p.today : 0, made: p.made }));
    return { people: v.sort((a, b) => a.made - b.made), all: this.use.day === today() ? this.use.n : 0 };
  }

  async addPerson(id, name) {
    if ((await this.ctx.storage.list({ prefix: "p:" })).size >= 200) return false;
    await this.ctx.storage.put("p:" + id, { name, made: Date.now() });
    return true;
  }

  async setOff(id, off) {
    const p = await this.ctx.storage.get("p:" + id);
    if (p) await this.ctx.storage.put("p:" + id, { ...p, off });
  }

  async remove(id) {
    await this.ctx.storage.delete("p:" + id);
  }

  full() {
    return this.use.day === today() && (this.use.n >= (+this.env.ROOM_DAY || ROOM_DAY) || this.all >= (+this.env.ALL_DAY || ALL_DAY));
  }

  // 密碼被停用：電腦和手機都斷開
  expel() {
    for (const s of this.ctx.getWebSockets()) s.close(4403, "這台電腦的遠端密碼已經停用");
  }

  // 每 REPORT 則才存檔、回報一次，不然光記帳就把額度用掉
  count(ws) {
    if (this.use.day !== today()) this.use = { day: today(), n: 0 }, (this.all = 0);
    this.use.n++;
    const a = ws.deserializeAttachment();
    const mine = (this.sent ??= new WeakMap()).get(ws) ?? 0;
    this.sent.set(ws, mine + 1);
    if (++this.since >= REPORT) {
      const n = this.since;
      this.since = 0;
      this.ctx.waitUntil(this.ctx.storage.put("use", this.use));
      this.ctx.waitUntil(this.env.ROOM.get(this.env.ROOM.idFromName("meter")).add(n, this.who).then((t) => ((this.all = t.all), t.ok || this.expel()), () => {}));
    }
    return mine < GRACE || (this.use.n < (+this.env.ROOM_DAY || ROOM_DAY) && this.all < (+this.env.ALL_DAY || ALL_DAY)) ? a : null;
  }

  async fetch(req) {
    const [, role, , n] = new URL(req.url).pathname.split("/");
    const { 0: client, 1: ws } = new WebSocketPair();
    const find = (t) => this.ctx.getWebSockets(t).find((s) => s.readyState === 1);
    const accept = (tags, peer) => {
      this.ctx.acceptWebSocket(ws, tags);
      ws.serializeAttachment(peer);
    };
    const refuse = (code, why) => {
      ws.accept();
      ws.close(code, why);
    };
    if (role === "h") {
      this.who = req.headers.get("X-Orbit-Who") ?? "";
      await this.ctx.storage.put("who", this.who);
      for (const o of this.ctx.getWebSockets("h")) o.close(4000, "replaced");
      accept(["h"], "");
    } else if (role === "c") {
      if (find("h") && !open(this.env) && !(await book(this.env).allowed(this.who))) this.expel();
      const host = find("h");
      if (!host) refuse(4404, "電腦不在線上");
      // 超量後每次連線還有 GRACE 則，但一直重連也不行
      else if (this.full() && (this.use.over = (this.use.over ?? 0) + 1) > OVER) refuse(4430, "今天的中繼用量用完了，早上 8 點後恢復");
      else if (this.ctx.getWebSockets("c").length >= MAX_PHONES) refuse(4429, "同時連線的手機太多");
      else {
        const id = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e9);
        accept(["c", "c" + id], "a" + id);
        host.send(id);
      }
    } else {
      const phone = find("c" + n);
      if (!phone || find("a" + n)) refuse(4410, "手機已經離開");
      else {
        accept(["a" + n], "c" + n);
        phone.send("go");
      }
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  peer(ws, p = ws.deserializeAttachment()) {
    return p ? this.ctx.getWebSockets(p).find((s) => s.readyState === 1) : undefined;
  }

  webSocketMessage(ws, m) {
    if (typeof m === "string") return;
    const to = this.count(ws);
    if (to) return this.peer(ws, to)?.send(m);
    if (to === null) {
      const why = this.use.n >= (+this.env.ROOM_DAY || ROOM_DAY) ? "這支手機今天的中繼用量用完了，早上 8 點後恢復" : "今天的中繼用量用完了，早上 8 點後恢復";
      for (const s of [ws, this.peer(ws)]) s?.close(4430, why);
    }
  }

  webSocketClose(ws) {
    this.peer(ws)?.close(1000, "");
  }

  webSocketError(ws) {
    this.peer(ws)?.close(1000, "");
  }
}
