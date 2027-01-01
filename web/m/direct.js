// 跟電腦直接連線（WebRTC）：影片用手機的硬體解碼，手指走資料通道，都不經過中繼站。
// 電腦端是 src/rtc.rs。SDP（憑證指紋、一次性密碼、位址）經過已加密的那條連線交換，中繼站看不到。

const ICE = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

export class Direct {
  static ok() {
    return "RTCPeerConnection" in window;
  }

  /** only = 瀏覽器太舊，不能看中繼站來的影片。track(軌) 聲音來了、up() 通了、down(原因) 斷了或連不上 */
  constructor(session, video, only, { up, down, track }) {
    Object.assign(this, { session, video, track, up, down, live: false, over: false, rtt: -1, jitter: -1, fps: -1, trips: [], count: 0, told: -1, calm: 0 });
    this.start(only).catch((e) => this.end(e.message));
    this.late = setTimeout(() => this.live || this.end("兩邊的網路不能直接連"), only ? 15000 : 20000);
  }

  async start(only) {
    const pc = (this.pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" }));
    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });
    const c = (this.chan = pc.createDataChannel("orbit"));
    c.binaryType = "arraybuffer";
    c.onmessage = (m) => {
      const v = new DataView(m.data);
      if (v.byteLength === 9 && v.getUint8(0) === 112) this.weigh(performance.now() - v.getFloat64(1));
    };
    c.onopen = () => this.ping();
    pc.ontrack = (e) => {
      if (e.track.kind === "audio") return this.track(e.track);
      // 瀏覽器自己不要多緩衝；要攢多少由電腦照我們量到的抖動決定（weigh）
      if ("jitterBufferTarget" in e.receiver) e.receiver.jitterBufferTarget = 0;
      if ("playoutDelayHint" in e.receiver) e.receiver.playoutDelayHint = 0;
      this.video.srcObject = new MediaStream([e.track]);
      this.video.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      clearTimeout(this.shaky);
      if (s === "connected" && !this.live && !this.over) {
        this.live = true;
        clearTimeout(this.late);
        this.beat = setInterval(() => this.ping(), 60);
        this.up();
      } else if (s === "failed" || s === "closed") this.end("斷線");
      else if (s === "disconnected") this.shaky = setTimeout(() => this.end("斷線"), 4000); // 常常自己會好
    };
    await pc.setLocalDescription(await pc.createOffer());
    // 等手機查到自己在外面的位址，查到就走；行動網路可能要好幾秒。沒查到也送，對方敲門過來有時一樣找得到
    if (pc.iceGatheringState !== "complete") {
      await new Promise((ok) => {
        setTimeout(ok, 4000);
        pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && ok());
        pc.addEventListener("icecandidate", (e) => / typ srflx/.test(e.candidate?.candidate ?? "") && setTimeout(ok, 150)); // 可能還有另一個
      });
    }
    if (!this.over) this.session.send("r", only ? 1 : 0, ...new TextEncoder().encode(pc.localDescription.sdp));
  }

  /** 每秒解出幾張。問連線的統計：舊 iOS 的播放器播即時畫面時，自己報的張數不準 */
  async countFrames() {
    let n = -1, t = 0;
    try {
      (await this.pc.getStats()).forEach((r) => r.framesDecoded > n && ([n, t] = [r.framesDecoded, r.timestamp]));
    } catch {}
    const was = this.seen; // 用統計自己的時間：它不是每次問都更新
    if (n < 0 || (was && t <= was[1])) return;
    this.seen = [n, t];
    if (was) this.fps = Math.max(0, Math.round(((n - was[0]) * 1000) / (t - was[1])));
  }

  /** 電腦的回答；空的 = 電腦那邊結束了 */
  hear(b) {
    if (!b.length) return this.end("電腦那邊的直連結束了");
    this.pc.setRemoteDescription({ type: "answer", sdp: new TextDecoder().decode(b) }).catch((e) => this.end(e.message));
  }

  /** 送得出去才回 true */
  send(kind, ...bytes) {
    if (!this.live || this.chan.readyState !== "open") return false;
    this.chan.send(new Uint8Array([kind.charCodeAt(0), ...bytes]));
    return true;
  }

  /**
   * Wi-Fi 會一陣一陣卡住，畫面就停一下再衝出來。一直量來回時間，最近五秒裡慢的跟快的差多少 = 抖動，
   * 告訴電腦；電腦讓瀏覽器剛好先攢這麼多再播。網路穩的時候幾乎不加延遲
   */
  weigh(ms) {
    const t = this.trips;
    t.push(ms);
    if (t.length > 80) t.shift();
    if (t.length < 20 || ++this.count % 8) return;
    const s = [...t].sort((a, b) => a - b), at = (p) => s[Math.floor((s.length - 1) * p)];
    this.rtt = Math.round(at(0.5));
    this.jitter = Math.round(s[s.length - 2] - at(0.1)); // 最慢的一次可能只是手機自己忙，不算
    // 網路穩就只留一格；不穩就比量到的再多一點
    const want = Math.min(120, this.jitter < 8 ? 10 : Math.ceil((this.jitter + 15) / 10) * 10);
    // 變動本身也會讓畫面頓一下：變糟馬上加，連續好一陣子才減
    if (want >= this.told - 10) this.calm = performance.now();
    if (want <= this.told && !(performance.now() - this.calm > 8000)) return;
    this.calm = performance.now();
    this.told = want;
    if (this.chan.readyState === "open") this.chan.send(new Uint8Array([106, want]));
  }

  ping() {
    if (this.chan.readyState !== "open") return;
    const b = new Uint8Array(9);
    b[0] = 112;
    new DataView(b.buffer).setFloat64(1, performance.now());
    this.chan.send(b);
  }

  end(why) {
    if (this.over) return;
    this.over = true;
    this.live = false;
    this.close();
    this.down(why);
  }

  close() {
    this.over = true;
    this.live = false;
    clearTimeout(this.late);
    clearTimeout(this.shaky);
    clearInterval(this.beat);
    if (this.pc) {
      this.pc.onconnectionstatechange = null;
      this.pc.close();
    }
    this.video.srcObject = null;
  }
}
