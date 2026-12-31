// 模組的網頁：放在隔離框（../box/）裡，它要的東西由這裡經過加密連線去問電腦上那一個模組。
import { el, toast } from "./ui.js";

export class Box {
  /** on.title(標題)、on.done() 頁面好了、on.fail(原因) */
  constructor(session, id, { css, js }, on = {}) {
    this.view = el("iframe", { title: "模組", src: "/box/" });
    this.view.setAttribute("sandbox", "allow-scripts allow-forms allow-modals"); // 沒有 allow-same-origin：拿不到我們的資料
    this.hear = async (e) => {
      if (e.source !== this.view.contentWindow || !e.data) return;
      const m = e.data;
      if (m.ready) this.say({ open: true, css, js });
      else if (m.title != null) on.title?.(String(m.title));
      else if (m.say != null) toast(String(m.say).slice(0, 300));
      else if (m.done) on.done?.();
      else if (m.fail) on.fail?.(String(m.fail));
      else if (m.id) {
        let r;
        try {
          r = await session.web(id, !!m.post, String(m.path), new Uint8Array(m.body));
        } catch (x) {
          r = { error: x.message };
        }
        this.say({ id: m.id, ...r });
      }
    };
    addEventListener("message", this.hear);
  }

  /** 對方是隔離框，沒有自己的來源可以寫，只能用 *；內容都是它自己要的 */
  say(m) {
    this.view.contentWindow?.postMessage(m, "*");
  }

  away(yes) {
    this.say({ away: yes });
  }

  close() {
    removeEventListener("message", this.hear);
    this.view.remove();
  }
}
