// 影片：電腦送來 H.264（Annex B），用瀏覽器內建的 WebCodecs 解碼，畫在 canvas 上。

/** 切開成一個一個 NAL（開頭是 00 00 01 或 00 00 00 01） */
export function nals(b) {
  const at = [];
  for (let i = 2; i < b.length; i++) {
    if (b[i] === 1 && b[i - 1] === 0 && b[i - 2] === 0) at.push(i + 1);
    else if (b[i] > 1) i += 2; // 這三個位置都不可能是開頭，跳過
  }
  return at.map((s, k) => {
    let e = k + 1 < at.length ? at[k + 1] - 3 : b.length;
    while (e > s && b[e - 1] === 0) e--; // 結尾補的 0 不算
    return b.subarray(s, e);
  });
}

/** Safari 和 Chrome 都收的格式：每段前面放 4 位元組的長度 */
function pack(list) {
  const o = new Uint8Array(list.reduce((n, x) => n + x.length + 4, 0)), v = new DataView(o.buffer);
  let at = 0;
  for (const x of list) v.setUint32(at, x.length), o.set(x, at + 4), (at += x.length + 4);
  return o;
}

/** avcC：解碼器要先知道的參數 */
function setup(sps, pps) {
  return new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255, ...sps, 1, pps.length >> 8, pps.length & 255, ...pps]);
}

export class Video {
  /** again()：少了一張，請電腦給完整的一張；shown()：畫了一張；fail(原因) */
  constructor(canvas, { again, shown, fail }) {
    Object.assign(this, { canvas, again, shown, fail, ctx: canvas.getContext("2d", { alpha: false, desynchronized: true }), dec: null, made: "", n: 0, broken: 0, wait: true });
  }

  static ok() {
    return "VideoDecoder" in window;
  }

  size(w, h) {
    this.stop();
    if (this.canvas.width !== w || this.canvas.height !== h) (this.canvas.width = w), (this.canvas.height = h);
  }

  stop() {
    const d = this.dec;
    this.dec = null;
    this.wait = true;
    if (d && d.state !== "closed") d.close();
  }

  bad(e) {
    this.stop();
    if (++this.broken > 5) this.fail("這台裝置解不了影片：" + e.message);
    else this.again();
  }

  frame(data, key) {
    if (this.wait && !key) return;
    // 解碼跟不上：丟掉積著的，從完整的一張重新開始，不讓延遲越來越長
    if (this.dec && this.dec.decodeQueueSize > 10) {
      this.stop();
      return this.again();
    }
    try {
      const list = nals(data), kind = (n) => list.find((x) => (x[0] & 31) === n);
      if (key) {
        const sps = kind(7), pps = kind(8);
        if (sps && pps) {
          const conf = setup(sps, pps), tag = conf.join();
          if (!this.dec || tag !== this.made) this.start(sps, conf, tag);
        }
      }
      if (!this.dec) return;
      this.wait = false;
      this.dec.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: this.n++ * 1000, data: pack(list) }));
    } catch (e) {
      this.bad(e);
    }
  }

  start(sps, description, tag) {
    this.stop();
    const d = (this.dec = new VideoDecoder({
      output: (f) => {
        if (this.dec === d) {
          this.ctx.drawImage(f, 0, 0, this.canvas.width, this.canvas.height); // 解好馬上畫，不等節拍
          this.broken = 0;
          this.shown();
        }
        f.close();
      },
      error: (e) => this.dec === d && this.bad(e),
    }));
    d.configure({ codec: "avc1." + [...sps.subarray(1, 4)].map((x) => x.toString(16).padStart(2, "0")).join(""), description, optimizeForLatency: true });
    this.made = tag;
  }
}
