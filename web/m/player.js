// 看一台模擬器：畫面、手指、小圓球和工具列。
import { Video } from "./video.js";
import { Direct } from "./direct.js";
import { el, toast, icon } from "./ui.js";
import { pref } from "./store.js";
import { Chat, Typing } from "./sheet.js";
import { text } from "./link.js";
import { Sound } from "./sound.js";

const $ = (id) => document.getElementById(id), BACK = 158, HOME = 172, RECENT = 0x244;
// 經過中繼站的用量大家共用：最高到「標準」、每秒 30 張，跟 Android 版走中繼時一樣
const LEVELS = [["省流量", 15, 800], ["標準", 30, 2500]];
// 直接連線不經過中繼站，可以開高；實際會照網路自動調低
const FAST = [["省流量", 30, 1200], ["標準", 60, 5000], ["高", 60, 10000]];
const be16 = (n) => [n >> 8, n & 255], be32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];

export class Player {
  constructor(session, room, done) {
    Object.assign(this, { session, room, done, ready: false, frames: 0, fingers: new Map(), moved: new Set(), off: new AbortController(), paused: false });
    this.box = $("player");
    this.canvas = $("screen");
    this.film = $("direct");
    this.vw = this.vh = 0;
    this.tries = 0;
    // 舊瀏覽器（iOS 15）不能自己解碼，一定要直連
    this.only = !Video.ok();
    this.video = new Video(this.canvas, {
      again: () => session.send("i"),
      shown: () => {
        this.frames++;
        if (!this.ready) (this.ready = true), this.info(""), this.showBar();
      },
      fail: (t) => this.close(t),
    });
    this.sound = new Sound(); // 一定要在按下「觀看」的當下
    this.chat = new Chat(session, (n) => this.unread(n));
    this.typing = new Typing(session, (k) => this.send("k", ...be16(k)));
    this.box.hidden = false;
    $("home").hidden = true;
    this.info(this.only ? "正在直接連線到「" + room.name + "」…" : "正在連線到「" + room.name + "」…");
    this.tools();
    this.ball();
    this.drag();
    this.touch();
    const on = (t, k, f, o) => t.addEventListener(k, f, { signal: this.off.signal, ...o });
    let wide = innerWidth;
    on(window, "resize", () => {
      // 有些瀏覽器叫出鍵盤時會把網頁變矮：那不是轉手機，畫面不要動
      if (innerWidth === wide && document.activeElement?.closest?.(".sheet")) return;
      wide = innerWidth;
      this.fit();
    });
    $("typehint").onclick = () => this.type();
    // iOS 的長按選字、雙擊放大、邊緣橡皮筋
    for (const k of ["touchstart", "touchmove", "contextmenu", "gesturestart"]) on(this.box, k, (e) => e.cancelable && !e.target.closest("nav, .pill") && e.preventDefault(), { passive: false });
    this.timer = setInterval(() => this.stats(), 1000);
    this.fit();
    if (!this.only) this.watch();
    this.connect();
    this.awake();
  }

  // ───────── 直接連線 ─────────

  connect() {
    clearTimeout(this.retry);
    this.direct?.close();
    this.direct = null;
    this.film.classList.remove("on");
    this.sound.drop();
    if (!Direct.ok() || this.closed) return;
    const d = (this.direct = new Direct(this.session, this.film, this.only, {
      track: (t) => this.sound.track(t),
      up: () => {
        this.tries = 0;
        this.tools();
        this.watch(); // 換成直連的畫質；影片也會從完整的一張開始
        this.seen(d);
      },
      down: (why) => {
        if (this.direct !== d) return;
        const was = this.film.classList.contains("on");
        this.direct = null;
        this.film.classList.remove("on");
        this.tools();
        if (this.closed || this.paused) return;
        if (this.only) {
          if (++this.tries > 2) return this.close("直接連線沒有成功（" + why + "）。這支手機的系統較舊，要能直連才看得到畫面。換成 Wi-Fi 或別的網路再試試");
          this.again("直接連線斷了，正在再試一次…");
        } else if (was) this.again("直接連線斷了，改走中繼站…"), this.watch();
        this.retry = setTimeout(() => this.connect(), this.only ? 1000 : Math.min(60000, 5000 * 2 ** this.tries++));
      },
    }));
  }

  /** 直連的第一張畫面出來了才換過去，中間不會黑一下 */
  seen(d) {
    const v = this.film, t0 = v.currentTime, look = () => {
      if (this.direct !== d) return;
      if (v.readyState < 2 || v.currentTime === t0 && !v.videoWidth) return setTimeout(look, 30);
      v.classList.add("on");
      this.video.stop();
      this.info("");
      if (!this.ready) (this.ready = true), this.showBar();
    };
    look();
  }

  /** 直連通了就走直連，不然走中繼站 */
  send(kind, ...bytes) {
    if (!this.direct?.send(kind, ...bytes)) this.session.send(kind, ...bytes);
  }

  levels() {
    return this.direct?.live ? FAST : LEVELS;
  }

  level() {
    return Math.min(pref.get("level", 1), this.levels().length - 1);
  }

  watch() {
    const [, fps, kbps] = this.levels()[this.level()];
    this.session.send("v", this.sound.on ? 2 : 0); // 要不要聲音；舊版的電腦聽不懂，會略過
    this.session.send("o", ...be32(this.room.id), Math.min(pref.get("fps", 0) || fps, this.direct?.live ? 60 : 30), ...be32(kbps));
  }

  async awake() {
    try {
      this.lock = await navigator.wakeLock.request("screen");
      if (this.closed) this.lock.release();
    } catch {} // 不支援或省電模式：螢幕會照手機的設定關掉
  }

  pause() {
    this.paused = true;
    this.lift();
    this.session.send("x");
    this.session.send("r"); // 直連也收掉：背景的網頁不會動
    clearTimeout(this.retry);
    this.direct?.close();
    this.direct = null;
    this.film.classList.remove("on");
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.again("正在接回畫面…");
    this.tries = 0;
    if (!this.only) this.watch();
    this.connect();
    this.awake();
  }

  again(t) {
    this.ready = false;
    this.video.stop();
    this.info(t);
  }

  info(t, top = false) {
    const i = $("info");
    i.textContent = t;
    i.hidden = !t;
    i.classList.toggle("top", top);
    this.placeInfo();
  }

  /** 資訊框放在記得的位置（中心點佔畫面的比例）；沒移過就在最上面中間。其他訊息一律在正中間 */
  placeInfo() {
    const i = $("info"), at = pref.get("infoAt", null), free = at && i.classList.contains("top");
    i.classList.toggle("moved", !!free);
    if (!free) return Object.assign(i.style, { left: "", top: "" });
    const w = i.offsetWidth, h = i.offsetHeight, in_ = (v, n) => Math.max(4, Math.min(Math.max(4, n - 4), v));
    Object.assign(i.style, { left: in_(at[0] * this.w - w / 2, this.w - w) + "px", top: in_(at[1] * this.h - h / 2, this.h - h) + "px" });
  }

  /** 拖曳資訊框 */
  drag() {
    const i = $("info"), on = (k, f) => i.addEventListener(k, f, { signal: this.off.signal });
    let from = null;
    on("pointerdown", (e) => {
      if (!i.classList.contains("top")) return;
      try { i.setPointerCapture(e.pointerId); } catch {}
      const [x, y] = this.at(e);
      from = { dx: i.offsetLeft + (i.classList.contains("moved") ? i.offsetWidth / 2 : 0) - x, dy: i.offsetTop + i.offsetHeight / 2 - y, x, y, go: false };
    });
    on("pointermove", (e) => {
      if (!from) return;
      const [x, y] = this.at(e);
      if (!from.go && Math.hypot(x - from.x, y - from.y) < 6) return;
      from.go = true;
      pref.set("infoAt", [Math.max(0, Math.min(1, (x + from.dx) / this.w)), Math.max(0, Math.min(1, (y + from.dy) / this.h))]);
      this.placeInfo();
    });
    for (const k of ["pointerup", "pointercancel"]) on(k, () => (from = null));
  }

  /** 處理掉就回 true，其他的給首頁 */
  hear(kind, b) {
    const d = b instanceof Uint8Array ? new DataView(b.buffer, b.byteOffset) : null;
    if (kind === "A") {
      if (!this.paused) this.sound.packets(b);
    } else if (kind === "B") {
      // 聲音跟著畫面一起來
      const n = d.getUint16(0);
      if (!this.paused) this.sound.packets(b.subarray(2, 2 + n));
      this.hear("V", b.subarray(2 + n));
    } else if (kind === "V") {
      const n = d.getUint32(1);
      if (n % 3 === 0) this.session.send("a", ...be32(n)); // 中繼站照訊息數算額度，三張才說一次收到
      if (!this.paused && !this.film.classList.contains("on")) this.video.frame(b.subarray(5), b[0] !== 0);
    } else if (kind === "C") {
      [this.vw, this.vh] = [d.getUint16(0), d.getUint16(2)];
      this.video.size(this.vw, this.vh);
      this.fit();
    } else if (kind === "D") this.direct?.hear(b);
    else if (kind === "Y") this.typable(b[0] === 1);
    else if (kind === "~") this.again("斷線了，正在重新連線…");
    else if (kind === "=") {
      if (this.paused) return true;
      this.again("連上了，正在接回畫面…");
      if (!this.only) this.watch();
      this.tries = 0;
      this.connect(); // 主連線斷過，電腦那邊的直連也收掉了
    } else if (kind === "E") this.close(text(b));
    else if (kind === "X") this.ready && this.close("這台模擬器關掉了");
    else return false;
    return true;
  }

  stats() {
    const near = this.film.classList.contains("on"), rtt = near ? this.direct.rtt : this.session.rtt;
    if (near) {
      this.direct.countFrames();
      this.frames = this.direct.fps < 0 ? "?" : this.direct.fps;
    }
    if (this.ready && pref.get("info", true)) this.info(`${near ? "直接連線" : "經過中繼站"}　H.264${this.w < 600 ? "\n" : "　"}FPS ${this.frames}　延遲 ${rtt < 0 ? "?" : rtt + " 毫秒"}${near ? `　抖動 ${this.direct.jitter < 0 ? "?" : this.direct.jitter + " 毫秒"}` : ""}`, true); // 直的放不下一行：模式自己一行
    else if (this.ready) this.info("");
    this.frames = 0;
  }

  // ───────── 版面 ─────────

  /** iPhone 的網頁不能強制轉橫：手機直拿、遊戲是橫的，就把整個畫面轉 90 度，橫著拿剛好 */
  fit() {
    const W = innerWidth, H = innerHeight, vw = this.vw || 1280, vh = this.vh || 720;
    this.turned = vw > vh && W < H;
    const w = (this.w = this.turned ? H : W), h = (this.h = this.turned ? W : H), s = this.box.style;
    s.width = w + "px";
    s.height = h + "px";
    s.transform = this.turned ? `translateX(${W}px) rotate(90deg)` : "";
    this.box.classList.toggle("turned", this.turned);
    this.box.classList.toggle("narrow", w < 600); // 直的畫面放不下一整排
    const k = Math.min(w / vw, h / vh), fill = pref.get("fill", false);
    const [cw, ch] = fill ? [w, h] : [Math.round(vw * k), Math.round(vh * k)];
    this.pic = { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
    for (const e of [this.canvas, this.film]) Object.assign(e.style, { left: this.pic.x + "px", top: this.pic.y + "px", width: cw + "px", height: ch + "px" });
    this.place();
    this.placeInfo();
  }

  /** 螢幕座標 → 轉過之後的座標 */
  at(e) {
    return this.turned ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY];
  }

  // ───────── 手指 ─────────

  touch() {
    const c = this.canvas, on = (k, f) => c.addEventListener(k, f, { signal: this.off.signal });
    const say = (act, slot, [x, y]) => {
      const p = this.pic, u = (v, n) => be16(Math.round(Math.max(0, Math.min(1, v / n)) * 65535));
      this.send("t", act, slot, ...u(x - p.x, p.w), ...u(y - p.y, p.h));
    };
    // 移動合成一格一次：iPhone 一秒回報 120 次，全送只是多花用量
    const flush = () => {
      this.due = 0;
      for (const id of this.moved) {
        const f = this.fingers.get(id);
        if (f) say(1, f.slot, f.at);
      }
      this.moved.clear();
    };
    this.lift = () => {
      for (const f of this.fingers.values()) say(2, f.slot, f.at);
      this.fingers.clear();
    };
    on("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button) return;
      let slot = 0;
      while ([...this.fingers.values()].some((f) => f.slot === slot)) slot++;
      if (slot > 9) return;
      try { c.setPointerCapture(e.pointerId); } catch {}
      const at = this.at(e);
      this.fingers.set(e.pointerId, { slot, at });
      say(0, slot, at);
    });
    on("pointermove", (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      f.at = this.at(e);
      this.moved.add(e.pointerId);
      this.due ||= setTimeout(flush, 16);
    });
    const up = (e) => {
      this.sound.wake();
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      if (this.moved.size) flush(); // 最後的位置要先到，滑動的速度才對
      this.fingers.delete(e.pointerId);
      say(2, f.slot, f.at);
    };
    on("pointerup", up);
    on("pointercancel", up);
  }

  // ───────── 工具列 ─────────

  /** 上面圖示、下面小字，跟 Android 版一樣分兩組；放不下就排成兩排 */
  tools() {
    const key = (k) => () => this.send("k", ...be16(k));
    const fps = () => "FPS " + (pref.get("fps", 0) || "自動"), quality = () => "畫質 " + this.levels()[this.level()][0], fill = () => (pref.get("fill", false) ? "原比例" : "填滿");
    const tool = (i, name, f, quiet) => {
      const t = el("span", {}, typeof name === "function" ? name() : name);
      return el("button" + (i === "exit" || i === "chat" ? "." + i : ""), { onclick: () => (f(), typeof name === "function" && (t.textContent = name()), this.closed || quiet || i === "key" || this.showBar()) }, icon(i, 23), t);
    };
    $("bar").replaceChildren(
      el("div", {}, tool("back", "返回", key(BACK)), tool("home", "主畫面", key(HOME)), tool("recent", "多工", key(RECENT)), tool(this.sound.on ? "sound" : "mute", this.sound.on ? "聲音 開" : "聲音 關", () => (this.sound.toggle(), this.tools(), this.watch())),
        tool("fill", fill, () => (pref.set("fill", !pref.get("fill", false)), this.fit())),
        tool("info", () => (pref.get("info", true) ? "資訊 開" : "資訊 關"), () => (pref.set("info", !pref.get("info", true)), this.frames = "?", this.stats()))),
      el("div", {},
        tool("quality", quality, () => {
          pref.set("level", (this.level() + 1) % this.levels().length);
          toast(`一小時最多約 ${(this.levels()[this.level()][2] * 0.00045).toFixed(1)} GB`);
          this.watch();
        }),
        tool("speed", fps, () => (pref.set("fps", { 0: 15, 15: 30, 30: this.direct?.live ? 60 : 0 }[pref.get("fps", 0)] ?? 0), this.watch())),
        tool("key", "打字", () => this.type()),
        tool("chat", () => (this.news ? `聊天（${this.news}）` : "聊天"), () => (this.typing.hide(), this.hideBar(), this.chat.toggle()), true),
        tool("exit", "離開", () => this.close())));
  }

  type() {
    this.chat.hide();
    this.hideBar();
    $("typehint").hidden = true;
    this.typing.toggle();
  }

  /** 遊戲裡選中了文字框：問一下要不要打字（iOS 不准網頁自己叫出鍵盤，一定要手指點） */
  typable(on) {
    this.typing.state(on);
    clearTimeout(this.hintOff);
    $("typehint").hidden = !on || this.typing.open;
    if (on) this.hintOff = setTimeout(() => ($("typehint").hidden = true), 8000);
  }

  unread(n) {
    this.news = n;
    const b = $("ball");
    b.classList.toggle("news", n > 0);
    b.replaceChildren(...(n ? [el("b", {}, n > 9 ? "9+" : String(n))] : []));
    const t = $("bar").querySelector(".chat span");
    if (t) t.textContent = n ? `聊天（${n}）` : "聊天";
  }

  /** 打開工具列。stay = 自己點小圓球開的，再點一下才收；不然五秒後自己收 */
  showBar(stay) {
    $("bar").hidden = false;
    clearTimeout(this.barOff);
    if (!stay) this.barOff = setTimeout(() => this.hideBar(), 5000);
    this.lit();
  }

  hideBar() {
    clearTimeout(this.barOff);
    $("bar").hidden = true;
  }

  /** 小圓球平常淡淡的，碰到才亮 */
  lit() {
    $("ball").classList.add("lit");
    clearTimeout(this.dim);
    this.dim = setTimeout(() => $("ball").classList.remove("lit"), 3000);
  }

  place() {
    const b = $("ball"), left = pref.get("ballLeft", false), m = 10, s = 46;
    b.style.left = (left ? m : this.w - s - m) + "px";
    b.style.top = m + (this.h - s - 2 * m) * pref.get("ballY", 0.35) + "px";
  }

  /** 點一下開關工具列，拖曳可以移走，放開靠到最近的邊 */
  ball() {
    const b = $("ball"), on = (k, f) => b.addEventListener(k, f, { signal: this.off.signal });
    let from = null;
    on("pointerdown", (e) => {
      b.setPointerCapture(e.pointerId);
      const [x, y] = this.at(e);
      from = { x, y, dx: b.offsetLeft - x, dy: b.offsetTop - y, moved: false };
    });
    on("pointermove", (e) => {
      if (!from) return;
      const [x, y] = this.at(e);
      if (!from.moved && Math.hypot(x - from.x, y - from.y) < 8) return;
      from.moved = true;
      b.style.left = Math.max(0, Math.min(this.w - 46, x + from.dx)) + "px";
      b.style.top = Math.max(0, Math.min(this.h - 46, y + from.dy)) + "px";
    });
    const up = (e) => {
      if (!from) return;
      if (from.moved) {
        pref.set("ballLeft", b.offsetLeft + 23 < this.w / 2);
        pref.set("ballY", Math.max(0, Math.min(1, (b.offsetTop - 10) / Math.max(1, this.h - 66))));
        this.place();
      } else if (e.type === "pointerup") $("bar").hidden ? this.showBar(true) : this.hideBar();
      this.lit();
      from = null;
    };
    on("pointerup", up);
    on("pointercancel", up);
  }

  close(why) {
    if (this.closed) return;
    this.closed = true;
    this.lift();
    this.session.send("x");
    this.session.send("r");
    clearTimeout(this.retry);
    this.direct?.close();
    this.direct = null;
    this.film.classList.remove("on");
    this.hideBar();
    this.unread(0);
    this.sound.close();
    this.chat.close();
    this.typing.close();
    clearTimeout(this.hintOff);
    $("typehint").hidden = true;
    clearTimeout(this.dim);
    clearInterval(this.timer);
    this.off.abort();
    this.video.stop();
    this.lock?.release().catch(() => {});
    this.box.hidden = true;
    $("home").hidden = false;
    this.done(why);
  }
}
