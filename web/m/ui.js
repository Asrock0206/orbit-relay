// 共用的樣子，跟 Android 版（guest/remote 的 Ui.java）一樣：圖示、星球、卡片、按鈕、對話框。全部用程式畫，沒有圖檔。
const $ = (id) => document.getElementById(id);

/** el("button.main", { onclick }, "字", 子元素…)。文字一律當文字放，不會變成網頁碼 */
export function el(tag, attrs = {}, ...kids) {
  const [name, ...cls] = tag.split("."), e = Object.assign(document.createElement(name), attrs);
  if (cls.length) e.className = cls.join(" ");
  e.append(...kids.filter((k) => k != null && k !== false));
  return e;
}

export function svg(tag, attrs = {}, ...kids) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  e.append(...kids);
  return e;
}

let toastOff;
export function toast(t) {
  const e = $("toast");
  e.textContent = t;
  e.classList.toggle("on", !!t);
  clearTimeout(toastOff);
  toastOff = setTimeout(() => e.classList.remove("on"), 3500);
}

// ───────── 圖示：畫在 24×24 的格子上，線條跟 Android 版相同 ─────────

const dot = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  play: "M8 5.5L18.5 12L8 18.5Z",
  power: "M16.3 6.36A7.5 7.5 0 1 1 7.7 6.36M12 3V11",
  back: "M14.5 5L7.5 12L14.5 19",
  home: "M3.5 11.5L12 4L20.5 11.5M6 10V20H18V10",
  recent: "M6.5 8H13.5A2.5 2.5 0 0 1 16 10.5V17.5A2.5 2.5 0 0 1 13.5 20H6.5A2.5 2.5 0 0 1 4 17.5V10.5A2.5 2.5 0 0 1 6.5 8ZM8 4H18L20 6V16",
  fill: "M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15",
  quality: "M4 6H12.8M17.2 6H20M4 12H5.8M10.2 12H20M4 18H12.8M17.2 18H20" + dot(15, 6, 2.2) + dot(8, 12, 2.2) + dot(15, 18, 2.2),
  speed: "M4.01 16.41A8.5 8.5 0 1 1 19.99 16.41M12 14L16 9" + dot(12, 14, 1),
  exit: "M10 4H5V20H10M10 12H20M16 8L20 12L16 16",
  pc: "M5 4H19A2 2 0 0 1 21 6V14A2 2 0 0 1 19 16H5A2 2 0 0 1 3 14V6A2 2 0 0 1 5 4ZM12 16V20M8 20H16",
  sound: "M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4ZM15.5 9A4.2 4.2 0 0 1 15.5 15M18 6.5A7.8 7.8 0 0 1 18 17.5",
  mute: "M4 9.5H7.5L12 5.5V18.5L7.5 14.5H4ZM16 9.5L21 14.5M21 9.5L16 14.5",
  info: "M12 11V16.5M12 7.5H12.1" + dot(12, 12, 8.5),
  swap: "M4 8H19M15.5 4.5L19 8L15.5 11.5M20 16H5M8.5 12.5L5 16L8.5 19.5",
  trash: "M4 7H20M9 7V4H15V7M6 7L7 20H17L18 7",
  key: "M5.5 6H18.5A2.5 2.5 0 0 1 21 8.5V15.5A2.5 2.5 0 0 1 18.5 18H5.5A2.5 2.5 0 0 1 3 15.5V8.5A2.5 2.5 0 0 1 5.5 6ZM7 10H7.1M12 10H12.1M17 10H17.1M8 14.5H16",
  chat: "M8 18L4 21V7.5Q4 4 7.5 4H16.5Q20 4 20 7.5V14.5Q20 18 16.5 18ZM8.5 9H15.5M8.5 13H13",
  module: "M6 4H8.5A2 2 0 0 1 10.5 6V8.5A2 2 0 0 1 8.5 10.5H6A2 2 0 0 1 4 8.5V6A2 2 0 0 1 6 4ZM6 13.5H8.5A2 2 0 0 1 10.5 15.5V18A2 2 0 0 1 8.5 20H6A2 2 0 0 1 4 18V15.5A2 2 0 0 1 6 13.5ZM15.5 13.5H18A2 2 0 0 1 20 15.5V18A2 2 0 0 1 18 20H15.5A2 2 0 0 1 13.5 18V15.5A2 2 0 0 1 15.5 13.5Z" + dot(16.8, 7.2, 3.4),
  gear: "M18.2 12.0L20.8 12.0M16.4 16.4L18.2 18.2M12.0 18.2L12.0 20.8M7.6 16.4L5.8 18.2M5.8 12.0L3.2 12.0M7.6 7.6L5.8 5.8M12.0 5.8L12.0 3.2M16.4 7.6L18.2 5.8" + dot(12, 12, 3.2) + dot(12, 12, 6.2),
  check: "M5 12.5L10 17.5L19 7",
  close: "M6 6L18 18M18 6L6 18",
  next: "M9.5 5L16.5 12L9.5 19",
  erase: "M8.5 5H19A2 2 0 0 1 21 7V17A2 2 0 0 1 19 19H8.5L3 12ZM11.5 9.5L16.5 14.5M16.5 9.5L11.5 14.5",
  enter: "M20 5V11A3 3 0 0 1 17 14H5M9 10L5 14L9 18",
  link: "M9.5 8H7A4 4 0 0 0 7 16H9.5M14.5 8H17A4 4 0 0 1 17 16H14.5M8.5 12H15.5",
};
export const icon = (name, size = 24) => svg("svg", { viewBox: "0 0 24 24", width: size, height: size, class: "icon" + (name === "play" ? " solid" : ""), "aria-hidden": "true" }, svg("path", { d: ICONS[name] }));

// ───────── 星球、星空 ─────────

let serial = 0;
/** Orbit 的星球。spin：衛星會慢慢繞（連線中） */
export function planet(spin) {
  const n = ++serial, still = !spin || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stop = (offset, cls) => svg("stop", { offset, class: cls });
  // 繞到後面時要被星球擋住：前後各放一顆，輪流出現
  const moon = (front) => {
    const m = svg("circle", { r: 5.5, fill: "#ffb14a" });
    if (still) {
      m.setAttribute("cx", 32.9);
      m.setAttribute("cy", -9.7);
      if (front) m.setAttribute("opacity", 0);
    } else {
      m.append(
        svg("animateMotion", { dur: "2.6s", repeatCount: "indefinite", path: "M43 0A43 15 0 0 1 -43 0A43 15 0 0 1 43 0" }),
        svg("animate", { attributeName: "opacity", dur: "2.6s", repeatCount: "indefinite", calcMode: "discrete", values: front ? "1;0" : "0;1", keyTimes: "0;0.5" }),
      );
    }
    return m;
  };
  return svg("svg", { viewBox: "-50 -50 100 100", class: "planet" + (spin ? " big" : ""), "aria-hidden": "true" },
    svg("defs", {},
      svg("radialGradient", { id: "g" + n }, stop(0, "halo1"), stop(1, "halo0")),
      svg("radialGradient", { id: "b" + n, gradientUnits: "userSpaceOnUse", cx: -9, cy: -10, r: 37.5 }, stop(0, "ball0"), stop(1, "ball1"))),
    svg("g", { transform: "rotate(-22)" },
      svg("path", { d: "M-43 0A43 15 0 0 1 43 0", class: "ring far" }), moon(false),
      svg("circle", { r: 47.5, fill: `url(#g${n})` }), svg("circle", { r: 25, fill: `url(#b${n})` }),
      svg("path", { d: "M-43 0A43 15 0 0 0 43 0", class: "ring" }), moon(true)));
}

/** 整個畫面的底：幾顆星星、右上角淡淡的軌道。光暈在 style.css */
export function sky() {
  let x = 7;
  const r = () => (x = (x * 48271) % 2147483647) / 2147483647;
  r();
  const stars = Array.from({ length: 46 }, () => {
    const y = r() * r();
    return svg("circle", { cx: r() * 100 + "%", cy: y * 100 + "%", r: 0.5 + r(), opacity: ((0.1 + 0.4 * r()) * (1 - y)).toFixed(2) });
  });
  const rings = svg("svg", { x: "100%", overflow: "visible", class: "rings" }, ...[70, 116, 162].map((r, i) => svg("circle", { cx: -8, cy: 6, r, opacity: 0.16 - 0.04 * i })));
  $("sky").replaceChildren(...stars, rings);
}

// ───────── 元件 ─────────

export const button = (t, i, main, onclick) => el("button.pill" + (main ? ".main" : ""), { onclick }, i && icon(i, 18), el("span", {}, t));
/** 只有圖示的圓按鈕 */
export const round = (i, name, onclick) => {
  const b = el("button.round", { onclick }, icon(i, 20));
  b.setAttribute("aria-label", name);
  return b;
};
/** 有底色的小方塊：圖示或一個字 */
export const tile = (what, on = true) => el("div.tile" + (on ? "" : ".off"), {}, ICONS[what] ? icon(what) : String(what));
/** 圖示＋名稱＋一行小字＋右邊的東西 */
export const head = (t, name, note, live, end) => el("div.head", {}, t, el("div.grow", {}, el("b", {}, name), el("small" + (live ? ".live" : ""), {}, note)), end);
/** 開關 */
export const toggle = (on, name, onclick) => {
  const b = el("button.toggle" + (on ? ".on" : ""), { onclick }, el("i"));
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", on);
  b.setAttribute("aria-label", name);
  return b;
};
export const card = (live, ...k) => el("div.card" + (live ? ".live" : ""), {}, ...k);
export const row = (...k) => el("div.row", {}, ...k);

let shut = null;
export const hide = () => shut?.();
/** 自己的對話框。沒有 no 就只有一個按鈕；同時只會有一個 */
export function ask({ title, msg, body, yes, f, no, g }) {
  hide();
  const box = el("form.card.live.ask", { onsubmit: (e) => (e.preventDefault(), yes && done(f)) },
    title && el("h2", {}, title), msg && el("p", {}, msg), body,
    row(no && el("button.pill", { type: "button", onclick: () => done(g) }, no), yes && el("button.pill.main", {}, yes)));
  box.setAttribute("role", "dialog");
  const back = el("div.back", {}, box), done = (f) => (close(), f?.());
  const close = () => (back.remove(), shut === close && (shut = null));
  shut = close;
  document.body.append(back);
  (box.querySelector("input") ?? box.querySelector("button.main"))?.focus();
}
