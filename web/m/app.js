import { Session, pair, tidy, text } from "./link.js";
import { Player } from "./player.js";
import { Video } from "./video.js";
import { Direct } from "./direct.js";
import { el, toast, planet, sky, icon, button, round, tile, toggle, head, card, row, ask, hide } from "./ui.js";
import { Box } from "./box.js";
import * as store from "./store.js";

/** 改了網頁就跟著改，使用者回報問題時才知道是哪一版 */
const VERSION = "0.17.4";
const { pref } = store, $ = (id) => document.getElementById(id), home = $("home");
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const android = /Android/.test(navigator.userAgent);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

// ───────── 配色：跟著電腦上 Orbit 選的風格 ─────────

const CLASSIC = "classic 101418 1b2229 28323b 178a85 20a8a0 ffffff f0f4f6 9aa8b3 4cc9ff";
function theme(t) {
  if (t.startsWith("classic ")) t = CLASSIC; // 經典在手機上用深一點的底色，跟 Android 版一樣
  const c = t.split(" ");
  if (c.length !== 10 || !c.slice(1).every((x) => /^[0-9a-f]{6}$/.test(x))) return;
  pref.set("theme", t);
  const css = document.documentElement;
  ["bg", "card", "btn", "accent", "hot", "on", "text", "sub", "glow"].forEach((k, i) => css.style.setProperty("--" + k, "#" + c[i + 1]));
  // iOS 15 的 CSS 還不會自己混色
  const rgb = (x) => x.match(/../g).map((h) => parseInt(h, 16)), mix = (a, b, k) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, "0")).join("");
  const [bg, cardc, , accent, hot, , txt, sub, glow] = c.slice(1), [r, g, b] = rgb(bg), light = r * 3 + g * 6 + b > 1280;
  const off = mix(cardc, sub, 0.45);
  const more = {
    line: mix(cardc, txt, 0.14), line2: mix(cardc, txt, 0.22), pane: "#" + cardc + "eb", veil: "#" + cardc + "d9", halo: "#" + glow + "80", shine: "#" + glow + (light ? "38" : "59"),
    sky1: "#" + hot + (light ? "38" : "33"), sky2: "#" + glow + (light ? "3d" : "2b"), star: light ? "#" + accent : "#fff", ball0: mix(glow, "ffffff", 0.35), ring: mix(glow, "ffffff", 0.3),
    warn: light ? "#9a5b00" : "#f0b050", picked: mix(cardc, accent, 0.35),
    tile1: mix(accent, "ffffff", 0.16), tile2: mix(accent, "000000", 0.18), off1: mix(off.slice(1), "ffffff", 0.16), off2: mix(off.slice(1), "000000", 0.18),
  };
  for (const k in more) css.style.setProperty("--" + k, more[k]);
  css.classList.toggle("rainbow", c[0] === "rgb");
  document.querySelector("meta[name=theme-color]").content = "#" + bg;
}
theme(pref.get("theme", CLASSIC));
sky();

// ───────── 首頁 ─────────

let device, list = [], now = null, session = null, rows = null, state = "", player = null, drawn = "";
/** 正在看模組頁；電腦給的清單（還沒來是 null）；打開中的管理畫面 */
let inMods = false, mods = null, page = null, comparing = false;
/** 電腦上 Orbit 的版本（0.17.1 以前不會說）；至少要這一版才能配合，舊的真的不能用時才調高 */
let orbit = "";
const NEED = "0.17.0";
const older = (a, b) => { const [x, y] = [a, b].map((v) => v.split(".").map(Number)); const i = x.findIndex((n, i) => n !== y[i]); return i >= 0 && x[i] < y[i]; };
/** 正在改哪一台的設定：{ id, name, on, groups（還沒來是 null）, pick 改過的 } */
let setup = null;
/** 標題列＋內容。right：右上角的圓按鈕；left：左邊放返回，不放星球 */
const show = (title, sub, right, ...kids) => {
  const left = right?.classList.contains("left");
  drawn = "";
  home.replaceChildren(el("header", {}, left ? right : planet(false), el("div.grow", {}, el("h1", {}, title), el("small", {}, sub)), !left && right), ...kids.filter(Boolean));
};
const foot = () => el("footer.wide", {}, "版本 " + VERSION);
/** 中間一顆轉動的星球，下面是說明 */
const waiting = (t, steps, note) => el("div.waiting.wide", {}, planet(true), el("h2", {}, t), steps && el("ol", {}, ...steps.map((s) => el("li", {}, s))), note && el("p", {}, note));
const middle = (...k) => el("div.middle.wide", {}, ...k);

/** 網址 # 後面的配對碼；用過的就不再理它。主畫面的圖示會一直帶著第一次那個，所以要記很多個，不能只記最後一個 */
const spent = () => [pref.get("used", [])].flat();
const ticket = () => {
  const c = tidy(location.hash.slice(1));
  return c && !spent().includes(c) ? c : "";
};
/** 這個碼（還有網址上帶著的那個）以後都不要再問 */
const use = (code) => pref.set("used", [...new Set([...spent(), code, tidy(location.hash.slice(1))])].filter(Boolean).slice(-50));

function main() {
  if (!(Video.ok() || Direct.ok()) || !window.indexedDB || !crypto.subtle) return show("Orbit 遠端", "這個瀏覽器不能用", null, waiting("這個瀏覽器不能用", null, ios ? "需要 iOS 15 以上。請到「設定 → 一般 → 軟體更新」更新後再試。" : "請換成新版的 Safari、Chrome 或 Edge。"));
  const code = ticket();
  if (code && ios && !installed) return install(code);
  if (code) return confirmPair(code);
  if (now) return setup ? setPage() : inMods ? modsPage() : pcPage();
  show("Orbit 遠端", list.length ? "選一台電腦" : "用手機操作電腦上的模擬器", null,
    !list.length && waiting("還沒有配對的電腦", ["電腦打開 Orbit 多開器，按「遠端」", "開啟「在外面也能用」", "按「配對新手機」", ios ? "用相機掃 QR Code，或在這裡輸入配對碼" : "在這裡輸入畫面上的配對碼"],
      ios && (installed ? "在 Safari 裡配對過的不會帶過來，要在這裡再配對一次。" : "在主畫面圖示裡配對過的，要從主畫面打開才看得到。")),
    ...list.map((pc) => card(false, head(tile("pc"), pc.name, "已配對，不用在同一個網路", false, round("trash", "忘記", () => forget(pc))), row(button("連線", "link", true, () => connect(pc))))),
    middle(button("輸入配對碼", "key", !list.length, typeCode)), foot());
}

function typeCode() {
  const box = el("input", { placeholder: "10 個英文數字", autocapitalize: "characters", autocomplete: "off", spellcheck: false, maxLength: 12 });
  ask({
    title: "輸入配對碼", msg: "電腦打開「在外面也能用」，按「配對新手機」，配對碼在 QR Code 旁邊", body: box, yes: "配對", no: "取消",
    f() {
      const c = tidy(box.value);
      c ? startPair(c) : toast("配對碼是 10 個英文數字，在電腦的 QR Code 旁邊");
    },
  });
}

/** Safari 和主畫面的 App 各存各的資料，所以要先加到主畫面，再從那裡配對 */
function install(code) {
  show("Orbit 遠端", "先加到主畫面", null,
    waiting("先加到主畫面", ["按 Safari 的「分享」按鈕", "選「加入主畫面」，再按「加入」", "從主畫面打開「Orbit 遠端」，就會開始配對"], "這樣才有全螢幕，配對也不會被 Safari 清掉。配對碼 5 分鐘內有效，過期就在電腦再按一次「配對新手機」，然後在 App 裡輸入新的。"),
    middle(button("不加，直接在這裡用", null, false, () => confirmPair(code))), foot());
}

function confirmPair(code) {
  show("Orbit 遠端", "跟電腦配對", null, waiting("跟電腦配對", null, "配對碼 " + code.slice(0, 5) + " " + code.slice(5)),
    middle(button(android ? "用網頁配對" : "開始配對", "link", true, () => startPair(code)),
      android && el("a.pill", { href: "intent://pair/" + code + "#Intent;scheme=orbit;package=com.orbit.remote;end" }, "用 Orbit 遠端 App 開啟"),
      button("取消", null, false, () => (use(code), main()))), foot());
}

async function startPair(code) {
  show("Orbit 遠端", "跟電腦配對", null, waiting("正在找電腦…"));
  try {
    const name = ios ? (/iPad/.test(navigator.userAgent) || navigator.platform === "MacIntel" ? "iPad" : "iPhone") : "瀏覽器";
    const pc = await pair(code, device, name, (n) => ask({
      title: "跟電腦上的數字一樣嗎？", msg: "一樣的話，在電腦上按「一樣，允許」", body: el("p.code", {}, n.slice(0, 3) + " " + n.slice(3)),
      no: "取消", g: () => (use(code), location.reload()), // 重新載入，連線就斷了，電腦會收掉詢問
    }));
    await store.save(pc);
    navigator.storage?.persist?.().catch(() => {});
    use(code);
    list = await store.pcs();
    hide();
    connect(list.find((x) => x.id === pc.id), true);
  } catch (e) {
    const gone = e.message === "電腦不在線上";
    if (gone) use(code);
    main();
    ask({ title: "沒有配對成功", msg: gone ? "這個配對碼已經過期。請在電腦再按一次「配對新手機」。" : e.message, yes: gone ? "輸入新的" : "再試一次", f: () => (gone ? typeCode() : startPair(code)), no: "取消", g: () => (use(code), main()) });
  }
}

function connect(pc, fresh) {
  session?.close();
  shutPage();
  [now, rows, state, inMods, mods, setup, orbit] = [pc, null, "正在連線…", false, null, null, ""];
  const s = (session = new Session(pc, device, (k, b) => s === session && hear(k, b), fresh));
  main();
}

function leave() {
  player?.close();
  session?.close();
  session = now = null;
  shutPage();
  inMods = false;
  setup = null;
  main();
}

function hear(kind, b) {
  if (player?.hear(kind, b)) return;
  if (kind === "=") state = "";
  else if (kind === "~") {
    if (comparing) hide(), (comparing = false);
    state = "斷線了，正在重新連線…";
  }
  else if (kind === "T") return theme(text(b));
  else if (kind === "F") orbit = text(b);
  else if (kind === "L") rows = text(b).split("\n").filter(Boolean).map((l) => l.split("\t")).map(([id, name, on, w, h]) => ({ id: +id, name, on: on === "1", size: w && h ? w + "×" + h : "" }));
  else if (kind === "S") gotSetup(text(b));
  else if (kind === "G") mods = text(b).split("\n").map((l) => l.split("\t")).filter((m) => m.length === 8).map(([id, name, about, manager, state, web, known, on]) => ({ id, name, about, manager: manager === "1", state, web: web === "1", known: known !== "0", how: +known, on: on.split(",").filter(Boolean) }));
  else if (kind === "N") {
    // 沒有簽章的模組第一次開：跟電腦核對數字，空的 = 電腦那邊按好了
    const n = text(b);
    comparing = !!n;
    return n ? ask({ title: "跟電腦上的數字一樣嗎？", msg: "這個模組沒有正版簽章，第一次要核對。一樣的話，在電腦上按「一樣，允許」", body: el("p.code", {}, n.slice(0, 3) + " " + n.slice(3)), no: "取消", g: () => session?.send("n", 4) }) : hide();
  } else if (kind === "M" || kind === "E") return b.length ? (toast(text(b)), (drawn = ""), player || main()) : undefined;
  else if (kind === "!" || kind === "R") {
    const pc = now;
    leave();
    return kind === "R" ? ask({ msg: b, yes: "重新配對", f: async () => (await remove(pc), typeCode()), no: "取消" }) : ask({ title: pc.name, msg: b, yes: "再試一次", f: () => connect(pc), no: "取消" });
  } else return;
  if (!player) main();
}

async function remove(pc) {
  await store.forget(pc.id);
  list = await store.pcs();
  leave();
}
const forget = (pc) => ask({ title: "忘記「" + pc.name + "」？", msg: "之後要用得重新配對", yes: "忘記", f: () => remove(pc), no: "取消" });

const be32 = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];

function pcPage() {
  // 沒變就不重畫，免得按到一半跳掉
  const k = JSON.stringify([now.id, now.name, rows, state, orbit]);
  if (k === drawn) return;
  const act = (r, k) => (e) => ((e.currentTarget.disabled = true), session.send(k, ...be32(r.id)));
  const off = (r) => ask({ title: "關閉「" + r.name + "」？", msg: "正在執行的遊戲會結束", yes: "關閉", f: () => session?.send("q", ...be32(r.id)), no: "取消" });
  const one = (r) => card(r.on,
    head(tile(r.id, r.on), r.name, (r.on ? "● 執行中　" : "已停止　") + r.size, r.on, round("gear", "「" + r.name + "」的設定", () => openSetup(r))),
    r.on ? row(button("觀看", "play", true, () => watch(r)), button("關閉", "power", false, () => off(r))) : row(button("啟動", "power", false, act(r, "s"))));
  const renew = () => { const n = rows.filter((r) => r.on).length; ask({ title: "更新電腦上的 Orbit？", msg: (n ? `會先關掉正在執行的 ${n} 台模擬器，更新完再打開。遊戲進度請先存好。` : "") + "大約一兩分鐘，手機會自己重新連線。", yes: "更新", f: () => session?.send("f"), no: "取消" }); };
  show(now.name, state || "已連線，內容全程加密", round("swap", "換一台電腦", leave), rows && orbit && older(orbit, NEED) && el("div.card.live.wide", {}, head(tile("pc"), "模擬器要更新", `電腦是 ${orbit}，至少要 ${NEED} 才能配合`, false, button("更新", null, true, renew))), ...(rows ? rows.map(one) : [waiting("正在連線…")]),
    rows && el("button.card", { onclick: () => ((inMods = true), (mods = null), session.send("m"), main()) }, head(tile("module"), "模組", "看狀態、開關、調整設定", false, icon("next", 22))),
    rows && el("footer.wide", {}, `電腦 Orbit ${orbit || "0.17.1 以前"}　網頁 ${VERSION}`));
  drawn = k;
}

// ───────── 每台的設定：項目、選項和說明都由電腦給（settings_ui.rs 的 for_phone），電腦加了新設定這裡不用改 ─────────

function openSetup(r) {
  const s = (setup = { id: r.id, name: r.name, was: r.name, on: r.on, groups: null, pick: {} });
  session.send("c", ...be32(r.id));
  main();
  scrollTo(0, 0);
  setTimeout(() => setup === s && !s.groups && !state && (toast("電腦沒有回應。電腦上的 Orbit 要更新到有這個功能的版本"), shutSetup()), 8000);
}

function gotSetup(t) {
  const [top, ...l] = t.split("\n").filter(Boolean).map((x) => x.split("\t"));
  if (!setup || setup.groups || +top[0] !== setup.id) return;
  [setup.name, setup.on] = [(setup.was = top[1]), top[2] === "1"];
  setup.groups = l.map(([label, sel, help, ...o]) => ({ label, sel, help, opts: o.flatMap((v, i) => (i % 2 ? [] : [[v, o[i + 1]]])) }));
}

const shutSetup = () => ((setup = null), session?.send("l"), main());

function setPage() {
  const s = setup, k = "setup" + s.id + !!s.groups + state;
  if (k === drawn) return;
  const changed = () => s.name.trim() !== s.was || Object.keys(s.pick).length > 0;
  const back = round("back", "返回", () => (changed() ? ask({ title: "不存就離開？", msg: "剛剛改的不會留下來", yes: "離開", f: shutSetup, no: "繼續改" }) : shutSetup()));
  back.classList.add("left");
  if (!s.groups) return show("設定", state || s.was, back, waiting("正在讀取…")), (drawn = k);
  const name = el("input", { value: s.name, maxLength: 40, autocomplete: "off", spellcheck: false, oninput: () => ((s.name = name.value), paint()) });
  name.setAttribute("aria-label", "名稱");
  const one = (g) => {
    const chips = g.opts.map(([v, t]) => {
      const b = el("button", { type: "button", onclick: () => choose(g, v) }, t);
      b.v = v;
      return b;
    });
    const c = card(false, el("b", {}, g.label), el("div.chips", {}, ...chips), el("small", {}, g.help));
    c.paint = () => chips.forEach((b) => b.setAttribute("aria-pressed", b.v === (s.pick[g.label] ?? g.sel)));
    return c;
  };
  const choose = (g, v) => {
    const set = () => (v === g.sel ? delete s.pick[g.label] : (s.pick[g.label] = v), paint());
    if (g.label === "防護" && v === "0" && g.sel !== "0") ask({ title: "關閉處理器防護？", msg: "系統反應會變快，但這台裡如果有惡意 App，比較有機會偷看其他 App 的資料，例如登入資訊。有重要帳號的模擬器不建議關。", yes: "關閉防護", f: set, no: "保持開啟" });
    else set();
  };
  const cards = s.groups.map(one), store = button("儲存", "check", true, () => {
    if (!s.name.trim()) return toast("名稱不能空白");
    session.send("c", ...be32(s.id), ...new TextEncoder().encode(["=" + s.name.trim(), ...Object.entries(s.pick).map((x) => x.join("\t"))].join("\n")));
    shutSetup();
  });
  const paint = () => (cards.forEach((c) => c.paint()), (store.disabled = !changed() || !!state));
  show("設定", state || s.was, back, s.on && el("small.warn.wide", {}, "這台正在執行：存好後要關掉再開才會生效（觸控圓點馬上生效）"),
    el("div.card.wide", {}, el("b", {}, "名稱"), name), ...cards,
    el("div.card.wide", {}, el("div.head", {}, el("div.grow", {}, el("b", {}, "清理快取"), el("small", {}, "清掉暫存檔，登入和存檔不會動到")), button("清理", "trash", false, () => session.send("c", ...be32(s.id), 33)))),
    el("div.save.wide", {}, store));
  paint();
  drawn = k;
}

// ───────── 模組：跟 Android 版一樣。安裝、第一次開啟沒有正版簽章的，只能在電腦上做（電腦那邊也會擋） ─────────

const TINT = ["2f80ed", "9b51e0", "219653", "d9822b", "c8465b", "178a8a"];
const tint = (id) => TINT[(([...id.toLowerCase()].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 0) % 6) + 6) % 6];
/** how：1 同意過、2 有正版簽章（在這裡確認）、3 沒有簽章（跟電腦核對數字）。開的時候照樣送過去 */
const turn = (m, at, on) => session?.send("n", on ? m.how : 0, ...be32(at >>> 0), ...new TextEncoder().encode(m.id));
/** 有正版簽章、但還沒在那台電腦上同意過：先問一次 */
const first = (m, f) => (m.how === 2 ? ask({ title: "第一次開啟「" + m.name + "」？", msg: "它有正版簽章，檔案沒有被改過。模組是會在你電腦上執行的程式，確認一次之後就可以直接開關。", yes: "開啟", f, no: "取消" }) : f());

function modsPage() {
  const k = JSON.stringify([mods, state]);
  if (k === drawn) return;
  const one = (m) => {
    const live = m.state.includes("執行中"), bad = /失敗|代碼/.test(m.state), t = tile([...m.name][0]);
    t.style.background = "#" + tint(m.id);
    const c = card(live, head(t, m.name, m.state || (m.on.length ? "等模擬器開好" : "還沒開啟"), live, m.known && m.manager && toggle(m.on.length > 0, m.name, () => first(m, () => turn(m, -1, !m.on.length)))), el("div.head", {}, el("small.grow", {}, m.about), round("trash", "移除", () => drop(m))));
    if (bad) c.querySelector("small").classList.add("warn");
    const which = !m.manager && button(m.on.length ? "已選 " + m.on.length + " 台" : "選擇模擬器", null, !m.on.length, () => first(m, () => pick(m))), open = m.web && button("管理畫面", "gear", false, () => openPage(m));
    if (!m.known) c.append(el("small.warn", {}, "這個要到電腦的「模組」頁開啟"));
    else if (which || open) c.append(row(which, open));
    return c;
  };
  const back = round("back", "返回", () => ((inMods = false), main()));
  back.classList.add("left");
  show("模組", state || (mods && !mods.length ? "電腦上還沒有安裝模組" : now.name), back, ...(mods ? mods.map(one) : [waiting("正在讀取…")]));
  drawn = k;
}

const drop = (m) => ask({
  title: "移除「" + m.name + "」？", msg: "會先關閉它，再把它的程式丟進電腦的資源回收筒。設定和資料會留著，在電腦上重新安裝就會放回去。", yes: "移除", no: "取消",
  f() {
    session?.send("d", ...new TextEncoder().encode(m.id));
    toast("正在移除「" + m.name + "」…");
    // 舊版的 Orbit 聽不懂，不會有回答
    setTimeout(() => inMods && mods?.some((x) => x.id === m.id) && toast("還沒移除。電腦上的 Orbit 可能要先更新"), 15000);
  },
});

function pick(m) {
  const want = new Set(m.on);
  ask({
    title: "「" + m.name + "」要用在哪幾台？", yes: "確定", no: "取消",
    body: el("div.pick", {}, ...rows.map((r) => {
      const id = String(r.id), b = el("button", { type: "button", onclick: () => (want.has(id) ? want.delete(id) : want.add(id), paint()) }, el("span", {}, id + "　" + r.name), icon("check", 20));
      const paint = () => b.setAttribute("aria-pressed", want.has(id));
      b.setAttribute("aria-pressed", want.has(id));
      return b;
    })),
    f: () => rows.forEach((r) => want.has(String(r.id)) !== m.on.includes(String(r.id)) && turn(m, r.id, want.has(String(r.id)))),
  });
}

/** 模組自己的管理畫面，蓋滿整個畫面 */
function openPage(m) {
  shutPage();
  const wait = waiting("正在讀取「" + m.name + "」…");
  const box = new Box(session, m.id, {}, { done: () => wait.remove(), fail: (t) => (toast(t), shutPage()) });
  const v = el("div.page", {}, el("header", {}, round("back", "返回", shutPage), el("h1", {}, m.name)), box.view, wait);
  page = { box, v };
  document.body.append(v);
}
function shutPage() {
  page?.box.close();
  page?.v.remove();
  page = null;
}

function watch(r) {
  player = new Player(session, r, (why) => {
    player = null;
    if (why) toast(why);
    if (session) session.send("l");
    if (now) main();
  });
}

// 在電腦上開關模擬器，這裡也要跟著變。看畫面時、切到背景時不問
setInterval(() => now && !state && !player && !document.hidden && !page && !setup && session?.send(inMods ? "m" : "l"), 5000);

// iOS 會把背景的網頁暫停：離開時先叫電腦別送畫面（省用量），回來馬上接回
document.addEventListener("visibilitychange", () => {
  if (document.hidden) player?.pause();
  else session?.check(), player?.resume();
});
addEventListener("online", () => session?.check());
addEventListener("hashchange", main);

try {
  [device, list] = [await store.device(), await store.pcs()];
  if (list.length === 1 && !ticket()) connect(list[0]);
  else main();
} catch (e) {
  if (!window.indexedDB || !crypto.subtle) main();
  else show("Orbit 遠端", "", null, waiting("手機不讓網頁存資料", null, "可能是無痕模式。請用一般模式打開。（" + e.message + "）"));
}
