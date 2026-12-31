// 看畫面時疊上來的兩樣東西：聊天、打字。手機直拿看橫的遊戲時畫面是轉過的，但鍵盤永遠跟著手機的方向，
// 所以這兩個放在外面、不跟著轉；鍵盤出來時讓到它上面。
import { el, toast, icon, round } from "./ui.js";
import { Box } from "./box.js";
import { pref } from "./store.js";

const te = new TextEncoder(), color = (k) => getComputedStyle(document.documentElement).getPropertyValue("--" + k).trim();

class Sheet {
  constructor(cls) {
    this.view = el("div.sheet." + cls, { hidden: true });
    document.body.append(this.view);
    this.move = () => this.place();
    for (const k of ["resize", "scroll"]) visualViewport?.addEventListener(k, this.move);
    addEventListener("resize", this.move);
  }

  get open() {
    return !this.view.hidden;
  }

  /** 看得到的範圍（扣掉鍵盤） */
  room() {
    const v = visualViewport;
    return v ? { x: v.offsetLeft, y: v.offsetTop, w: v.width, h: v.height } : { x: 0, y: 0, w: innerWidth, h: innerHeight };
  }

  show() {
    this.view.hidden = false;
    this.place();
  }

  hide() {
    if (!this.open) return;
    if (this.view.contains(document.activeElement)) document.activeElement.blur();
    this.view.hidden = true;
    scrollTo(0, 0); // iOS 為了露出輸入框會把整頁往上推，推回來
  }

  close() {
    for (const k of ["resize", "scroll"]) visualViewport?.removeEventListener(k, this.move);
    removeEventListener("resize", this.move);
    this.view.remove();
  }
}

/** 聊天：電腦上「聊天」模組的頁面，換成我們的配色。第一次打開才載入，之後收起來也留著，才知道有沒有新訊息 */
export class Chat extends Sheet {
  constructor(session, unread) {
    super("chat");
    Object.assign(this, { session, unread });
    this.view.append(round("close", "關閉聊天", () => this.hide()));
  }

  async toggle() {
    if (this.open) return this.hide();
    if (!this.box) {
      if (this.busy) return;
      this.busy = true;
      // 先問電腦有沒有在執行，沒有就說清楚，不要開一個空白的框
      const ok = await this.session.web("chat", false, "/state").then((r) => r.code === 200, () => false);
      this.busy = false;
      if (this.gone) return;
      if (!ok) return toast("電腦上的「聊天」模組還沒開啟。請到 Orbit 多開器的「模組」頁下載並開啟");
      const [bg, card, btn, accent, on, txt, sub, hot, line] = ["bg", "card", "btn", "accent", "on", "text", "sub", "hot", "line"].map(color);
      this.box = new Box(this.session, "chat", {
        js: 'if(typeof pick=="function"&&!document.getElementById("app").classList.contains("open"))pick("");addEventListener("resize",()=>{const l=document.getElementById("list");l.scrollTop=l.scrollHeight});' // 直接進群組；鍵盤出來時看得到最後一則
          // 收起來時頁面 15 秒才問一次；再打開後那一輪還沒跑完，這段時間補問
          + 'document.addEventListener("visibilitychange",()=>{if(document.hidden)return;const l=document.getElementById("list");l.scrollTop=l.scrollHeight;let n=0;const t=setInterval(()=>{if(document.hidden||++n>7)return clearInterval(t);load()},2000)})',
        css: `html,body{overflow:hidden}textarea{scrollbar-width:none}textarea::-webkit-scrollbar{display:none}nav{box-sizing:border-box}header{display:none!important}#who{padding:4px 48px 4px 12px!important;min-height:42px}form{padding:6px 10px!important}#list{padding:8px 10px!important}@media(max-height:230px){#who{display:none!important}}
        body{background:${bg}!important;color:${txt}!important}#who,form,nav{border-color:${line}!important}button{background:${accent};color:${on};border-radius:20px}button.plain{background:${btn};color:${txt}}
        textarea{font-size:16px!important;background:${card}!important;border-color:${line}!important;border-radius:20px!important;padding:8px 14px!important}.m .t{background:${card}!important}.mine .t{background:${accent}!important;color:${on}}
        .m .i,.day,small,#left{color:${sub}!important}.m .i b{color:${hot}}nav button{border-radius:12px}nav button.now{background:${card}!important}#back{display:block!important;padding:4px 12px}`,
      }, { title: (t) => this.unread(+(/^\((\d+)\)/.exec(t)?.[1] ?? 0)), fail: (t) => (toast(t), this.drop()) });
      this.view.prepend(this.box.view);
    } else this.box.away(false);
    this.show();
  }

  /** 橫的放在小圓球對面那一側，直的放在下半部 */
  place() {
    const r = this.room(), m = 8, s = this.view.style, wide = innerWidth > innerHeight;
    const w = wide ? Math.min(360, r.w * 0.45) : r.w - 2 * m, h = wide ? r.h - 2 * m : Math.min(r.h - 2 * m, innerHeight * 0.55);
    Object.assign(s, { width: w + "px", height: h + "px", left: r.x + (wide && pref.get("ballLeft", false) ? r.w - w - m : m) + "px", top: r.y + r.h - h - m + "px" });
  }

  hide() {
    super.hide();
    this.box?.away(true);
  }

  drop() {
    this.box?.close();
    this.box = null;
    super.hide();
    this.unread(0);
  }

  close() {
    this.gone = true;
    this.box?.close();
    super.close();
  }
}

/** 打字：在手機上打好（可以用注音、手寫、語音），一次送進遊戲選中的文字框 */
export class Typing extends Sheet {
  /** key(碼)：按一個鍵 */
  constructor(session, key) {
    super("typing");
    // null = 還沒聽電腦說過：模擬器是舊版開的
    Object.assign(this, { session, ready: null });
    this.box = el("input", { enterKeyHint: "send", autocomplete: "off", autocapitalize: "off", spellcheck: false, maxLength: 500 });
    this.box.setAttribute("aria-label", "要輸入的文字");
    this.note = el("small.grow", {});
    // 按這些鈕時鍵盤不要收起來
    const stay = (b) => (b.addEventListener("pointerdown", (e) => e.preventDefault()), b);
    const send = stay(el("button.pill.main", {}, "送出"));
    this.view.append(
      el("div.head", {}, this.note, stay(round("erase", "刪除一個字", () => key(14))), stay(round("enter", "按 Enter", () => key(28))), round("close", "關閉打字", () => this.hide())),
      el("form.row", { onsubmit: (e) => (e.preventDefault(), this.send()) }, this.box, send));
    this.state(null);
  }

  state(on) {
    this.ready = on;
    this.note.textContent = on ? "打好按「送出」，會填進遊戲裡選中的文字框" : on === null ? "這台模擬器還不能打字，請更新 Orbit 後重新開啟它" : "先點一下遊戲裡要輸入的地方";
    this.note.classList.toggle("live", !!on);
  }

  send() {
    const t = this.box.value;
    if (!t) return;
    if (!this.ready) return toast(this.note.textContent);
    this.session.send("y", ...te.encode(t));
    this.box.value = "";
  }

  toggle() {
    if (this.open) return this.hide();
    this.show();
    this.box.focus(); // 要在手指點下去的當下，iOS 才會叫出鍵盤
  }

  place() {
    const r = this.room(), m = 8, w = Math.min(560, r.w - 2 * m);
    Object.assign(this.view.style, { width: w + "px", left: r.x + (r.w - w) / 2 + "px", top: r.y + r.h - this.view.offsetHeight - m + "px" });
  }
}
