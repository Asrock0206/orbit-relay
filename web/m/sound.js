// 聲音。直連的走 WebRTC，交給 <audio> 播；經過中繼站的自己解 Opus（iPhone 要很新的系統才有，沒有就沒聲音）。
// 手機只准在手指點下去的當下開始播，所以「觀看」時先播一小段空白把它打開；還是被擋的話，下次碰畫面再試。
import { pref } from "./store.js";

const box = document.getElementById("sound");
// 一格的無聲 WAV
const BLANK = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQIAAAAAAA==";

export class Sound {
  constructor() {
    this.on = pref.get("sound", true);
    box.muted = !this.on;
    box.srcObject = null;
    box.src = BLANK;
    this.wake();
  }

  /** 在手指動作裡呼叫 */
  wake() {
    if (!this.on) return;
    if (box.paused) box.play().catch(() => {});
    if (!("AudioDecoder" in window)) return;
    this.ctx ??= new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  }

  toggle() {
    this.on = !this.on;
    pref.set("sound", this.on);
    box.muted = !this.on;
    this.wake();
  }

  /** 直連的聲音來了 */
  track(t) {
    box.removeAttribute("src");
    box.srcObject = new MediaStream([t]);
    box.muted = !this.on;
    box.play().catch(() => {});
  }

  /** 中繼站來的：每包前面有兩個位元組的長度 */
  packets(b) {
    if (!this.on || !this.ctx || this.ctx.state !== "running") return;
    if (this.dec?.state !== "configured") {
      this.dec = new AudioDecoder({ output: (d) => this.play(d), error: () => {} });
      this.dec.configure({ codec: "opus", sampleRate: 48000, numberOfChannels: 2 });
      this.n = 0;
    }
    for (let i = 0; i + 2 < b.length; ) {
      const n = (b[i] << 8) | b[i + 1];
      this.dec.decode(new EncodedAudioChunk({ type: "key", timestamp: this.n++ * 20000, data: b.subarray(i + 2, i + 2 + n) }));
      i += 2 + n;
    }
  }

  /** 接在上一段後面播。斷過就先攢一點；攢太多就跳回來，聲音才不會越來越慢 */
  play(d) {
    const c = this.ctx, a = c.createBuffer(d.numberOfChannels, d.numberOfFrames, d.sampleRate);
    for (let i = 0; i < d.numberOfChannels; i++) d.copyTo(a.getChannelData(i), { planeIndex: i, format: "f32-planar" });
    d.close();
    const now = c.currentTime;
    if (!(this.next > now)) this.next = now + 0.08;
    else if (this.next > now + 0.3) return; // 丟掉這一小段
    const s = c.createBufferSource();
    s.buffer = a;
    s.connect(c.destination);
    s.start(this.next);
    this.next += a.duration;
  }

  /** 直連斷了：先收掉 */
  drop() {
    if (box.srcObject) box.srcObject = null;
  }

  close() {
    this.drop();
    box.pause();
    box.removeAttribute("src");
    if (this.dec?.state === "configured") this.dec.close();
    this.ctx?.close().catch(() => {});
  }
}
