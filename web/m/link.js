// 跟電腦的連線：經過房間（worker.js）的 WebSocket，裡面是和手機 App 一樣的加密通道（src/secure.rs）。
// 密碼學全用瀏覽器內建的 WebCrypto：有硬體加速，配對鑰匙存成「不能匯出」，連這個網頁自己也讀不出內容。

const te = new TextEncoder(), td = new TextDecoder();
export const text = (b) => td.decode(b);
export const cat = (...p) => {
  const o = new Uint8Array(p.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of p) o.set(b, at), (at += b.length);
  return o;
};
const sha = async (...p) => new Uint8Array(await crypto.subtle.digest("SHA-256", cat(...p)));
const HMAC = { name: "HMAC", hash: "SHA-256" };
const macKey = (raw) => crypto.subtle.importKey("raw", raw, HMAC, false, ["sign"]);
const mac = async (key, ...p) => new Uint8Array(await crypto.subtle.sign("HMAC", key, cat(...p)));
const same = (a, b) => a.length === b.length && a.reduce((x, v, i) => x | (v ^ b[i]), 0) === 0;
const MAX = 4 << 20;

/** 抄寫時容易弄錯的當成同一個；不是 10 個字就是空的 */
export const tidy = (t) => {
  const c = t.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(c) ? c : "";
};

/** 配對碼 → 臨時房間的房號（電腦端 relay.rs 的 Guest::Ticket） */
export async function ticketRoom(code) {
  const id = await sha(await sha(te.encode("orbit ticket"), te.encode(code)));
  return [...id.subarray(0, 16)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** 不用再重連的原因 */
export class Stop extends Error {}
/** 電腦不認得這支手機 */
export class Refused extends Error {}

/** 房間的 WebSocket，讀起來像一條連續的位元組 */
class Wire {
  constructor(room) {
    this.parts = [];
    this.have = 0;
    this.want = null;
    this.error = null;
    const s = (this.ws = new WebSocket(location.origin.replace(/^http/, "ws") + "/c/" + room));
    s.binaryType = "arraybuffer";
    this.ready = new Promise((ok, no) => {
      this.fail = (e) => {
        if (this.error) return;
        this.error = e;
        no(e);
        this.want?.no(e);
        this.want = null;
        s.close();
      };
      s.onmessage = (m) => {
        if (typeof m.data === "string") return m.data === "go" ? ok() : undefined; // 電腦接上了
        this.parts.push(new Uint8Array(m.data));
        this.have += m.data.byteLength;
        this.feed();
      };
    });
    this.ready.catch(() => {});
    // 4xxx 是房間自己說的原因；4430 是今天的用量用完，再連也一樣
    s.onclose = (e) => this.fail(e.code === 4430 ? new Stop(e.reason) : new Error(e.code >= 4000 && e.reason ? e.reason : "連線中斷了"));
    s.onerror = () => {}; // 後面一定會有 onclose
  }

  feed() {
    const w = this.want;
    if (!w || this.have < w.n) return;
    this.want = null;
    this.have -= w.n;
    const first = this.parts[0];
    if (first.length >= w.n) {
      if (first.length === w.n) this.parts.shift();
      else this.parts[0] = first.subarray(w.n);
      return w.ok(first.subarray(0, w.n));
    }
    const o = new Uint8Array(w.n);
    for (let at = 0; at < w.n; ) {
      const p = this.parts[0], k = Math.min(p.length, w.n - at);
      o.set(p.subarray(0, k), at);
      at += k;
      if (k === p.length) this.parts.shift();
      else this.parts[0] = p.subarray(k);
    }
    w.ok(o);
  }

  read(n) {
    if (this.error) return Promise.reject(this.error);
    return new Promise((ok, no) => {
      this.want = { n, ok, no };
      this.feed();
    });
  }

  write(b) {
    if (this.error) throw this.error;
    this.ws.send(b);
  }
}

/** 建好的加密通道 */
export class Link {
  static async open(room, device, pairing) {
    const l = new Link();
    const w = (l.wire = new Wire(room));
    const late = setTimeout(() => w.fail(new Error("電腦沒有回應，請確認 Orbit 的「遠端」有打開")), 15000);
    try {
      await w.ready;
      const me = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
      const c2 = cat(new Uint8Array(await crypto.subtle.exportKey("raw", me.publicKey)), crypto.getRandomValues(new Uint8Array(16)));
      // 先交承諾值，看到電腦的公鑰之後就不能再換自己的
      const c1 = cat(te.encode("ORB1"), [pairing ? 0 : 1], device, await sha(c2));
      w.write(c1);
      const s1 = await w.read(81);
      const theirs = await crypto.subtle.importKey("raw", s1.subarray(0, 65), { name: "ECDH", namedCurve: "P-256" }, false, []);
      w.write(c2);
      const shared = await macKey(await sha(new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, me.privateKey, 256))));
      l.transcript = await sha(c1, s1, c2);
      const k = (name) => mac(shared, te.encode(name), l.transcript);
      l.tx = await crypto.subtle.importKey("raw", await k("c2s"), "AES-GCM", false, ["encrypt"]);
      l.rx = await crypto.subtle.importKey("raw", await k("s2c"), "AES-GCM", false, ["decrypt"]);
      l.code = String(new DataView((await k("code")).buffer).getUint32(0) % 1000000).padStart(6, "0");
      l.txN = l.rxN = 0;
      l.line = Promise.resolve();
      return l;
    } catch (e) {
      w.fail(e);
      throw w.error;
    } finally {
      clearTimeout(late);
    }
  }

  static nonce(n) {
    const b = new Uint8Array(12);
    new DataView(b.buffer).setBigUint64(4, BigInt(n));
    return b;
  }

  /** 照呼叫的順序送出；序號在這裡就先定好 */
  send(m) {
    const c = crypto.subtle.encrypt({ name: "AES-GCM", iv: Link.nonce(this.txN++) }, this.tx, m);
    return (this.line = this.line.then(async () => {
      const b = new Uint8Array(await c), o = new Uint8Array(b.length + 4);
      new DataView(o.buffer).setUint32(0, b.length);
      o.set(b, 4);
      this.wire.write(o);
    }).catch((e) => this.wire.fail(e)));
  }

  async recv() {
    const h = await this.wire.read(4), n = new DataView(h.buffer, h.byteOffset).getUint32(0);
    if (n < 16 || n > MAX) throw new Error("長度不對");
    const c = await this.wire.read(n);
    try {
      return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: Link.nonce(this.rxN++) }, this.rx, c));
    } catch {
      throw new Error("內容被改過或金鑰不對");
    }
  }

  /** 用配對時拿到的鑰匙互相證明身分；電腦是假的就會丟例外 */
  async authenticate(key) {
    this.send(await mac(key, te.encode("client"), this.transcript));
    let r;
    try {
      r = await this.recv();
    } catch (e) {
      throw e instanceof Stop ? e : new Refused("電腦不認得這支手機了，可能在電腦上被移除過");
    }
    if (!same(r, await mac(key, te.encode("server"), this.transcript))) throw new Stop("這不是原本配對的電腦");
  }

  close() {
    this.wire.fail(new Error("closed"));
  }
}

/** 用配對碼配對。show(數字) 顯示給使用者核對；成功回傳可以存起來的電腦資料 */
export async function pair(code, device, name, show) {
  const l = await Link.open(await ticketRoom(code), device, true);
  try {
    show(l.code);
    l.send(te.encode(name));
    const m = await l.recv();
    if (m[0] === 69) throw new Error(text(m.subarray(1)));
    if (m[0] !== 75 || m.length < 49) throw new Error("配對沒有成功");
    const pc = { id: [...m.subarray(33, 49)].map((x) => x.toString(16).padStart(2, "0")).join(""), key: await macKey(m.slice(1, 33)), name: text(m.subarray(49)), room: "" };
    m.fill(0, 1, 33);
    // 接著電腦會說以後要去哪個房間
    const late = setTimeout(() => l.close(), 10000);
    try {
      for (;;) {
        const w = await l.recv();
        if (w[0] !== 87) continue;
        pc.room = text(w.subarray(1)).split("\n")[1] ?? "";
        if (!/^[0-9a-f]{32}$/.test(pc.room)) throw new Error("電腦沒有開「在外面也能用」");
        return pc;
      }
    } finally {
      clearTimeout(late);
    }
  } finally {
    l.close();
  }
}

/** 一直連著，斷了自己重連。on(種類, 內容)：訊息的第一個字母，另外 ~ 斷線重連中、= 連上了、! 放棄、R 不認得 */
export class Session {
  /** fresh = 剛配對好：電腦要一兩秒才開好這支手機的房間，連不到先別放棄 */
  constructor(pc, device, on, fresh = false) {
    this.grace = fresh ? Date.now() + 15000 : 0;
    Object.assign(this, { pc, device, on, rtt: -1, dead: false, up: false, refused: 0, webs: new Map(), webId: 0 });
    this.run();
  }

  async run() {
    let n = 0, lost = 0;
    while (!this.dead) {
      // 沒人在看就不要一直重連，回到前景再說
      if (this.up && document.hidden) await new Promise((ok) => (this.wake = ok));
      if (this.dead) return;
      try {
        const l = await Link.open(this.pc.room, this.device, false);
        if (this.dead) return l.close();
        await l.authenticate(this.pc.key);
        [this.link, this.refused, n, lost] = [l, 0, 0, 0];
        this.up = true;
        this.heard = Date.now();
        const beat = setInterval(() => {
          // 網路換掉時常常不會有人通知：太久沒消息就當成斷了
          if (Date.now() - this.heard > 10000) l.wire.fail(new Error("電腦沒有回應"));
          else this.ping();
        }, 2000);
        try {
          this.send("l");
          this.on("=", null);
          for (;;) {
            const m = await l.recv();
            this.heard = Date.now();
            if (!m.length) continue;
            if (m[0] === 112) this.rtt = Math.round(performance.now() - new DataView(m.buffer, m.byteOffset).getFloat64(1));
            else if (m[0] === 90) throw new Stop(text(m.subarray(1)));
            else if (m[0] === 72) this.answer(m);
            else this.on(String.fromCharCode(m[0]), m.subarray(1));
          }
        } finally {
          clearInterval(beat);
          this.link = null;
          l.close();
          for (const f of this.webs.values()) f({ error: "連線中斷" });
        }
      } catch (e) {
        if (this.dead) return;
        // 重連時可能只是網路又斷了，連續三次才當成真的被移除
        if (e instanceof Refused && (!this.up || ++this.refused >= 3)) return this.end("R", e.message);
        if (e instanceof Stop) return this.end("!", e.message);
        lost ||= Date.now();
        if ((!this.up && Date.now() > this.grace) || Date.now() - lost > 180000) return this.end("!", e.message);
        if (this.up) this.on("~", e.message);
      }
      // 越等越久，最多 5 秒；回到前景會馬上叫醒
      await new Promise((ok) => {
        this.wake = ok;
        setTimeout(ok, Math.min(300 + 900 * n++, 5000));
      });
    }
  }

  end(kind, why) {
    this.dead = true;
    this.on(kind, why);
  }

  /** 請電腦讀模組的網頁（格式見電腦端 remote_mods.rs 的 web） */
  web(mod, post, path, body = new Uint8Array()) {
    if (!this.link) return Promise.reject(new Error("還沒連上電腦"));
    const n = ++this.webId, id = te.encode(mod), p = te.encode(path), h = new Uint8Array(9);
    const v = new DataView(h.buffer);
    h[0] = 104;
    v.setUint32(1, n);
    h[5] = post ? 1 : 0;
    h[6] = id.length;
    return new Promise((ok, no) => {
      const done = (r) => (clearTimeout(late), this.webs.delete(n), r.error ? no(new Error(r.error)) : ok(r));
      const late = setTimeout(() => done({ error: "電腦沒有回應" }), 40000);
      this.webs.set(n, done);
      this.link.send(cat(h.subarray(0, 7), id, new Uint8Array([p.length >> 8, p.length & 255]), p, body));
    });
  }

  answer(m) {
    const v = new DataView(m.buffer, m.byteOffset), k = m[7];
    this.webs.get(v.getUint32(1))?.({ code: v.getUint16(5), kind: text(m.subarray(8, 8 + k)), body: m.slice(8 + k).buffer });
  }

  /** 回到前景：確認還活著，斷了就不等，馬上重連 */
  check() {
    if (!this.link) return this.wake?.();
    const l = this.link, t = this.heard;
    this.ping();
    setTimeout(() => this.link === l && this.heard === t && l.wire.fail(new Error("電腦沒有回應")), 2500);
  }

  send(kind, ...bytes) {
    this.link?.send(new Uint8Array([kind.charCodeAt(0), ...bytes]));
  }

  ping() {
    const b = new Uint8Array(9);
    b[0] = 112;
    new DataView(b.buffer).setFloat64(1, performance.now());
    this.link?.send(b);
  }

  close() {
    this.dead = true;
    this.link?.close();
    this.wake?.();
  }
}
