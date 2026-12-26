// 1 コマ分の絵の材料。場面（scenes/）が書き込み、renderer.js がまとめて GPU へ渡す。

class Batch {
  constructor(capacity) {
    this.data = new Float32Array(capacity * 8);
    this.length = 0;
  }

  // 満杯のときは、足さずに捨てる。滴が 1 つ欠けても絵は壊れない。
  add(a, b, c, d, e, f, g, h) {
    const at = this.length * 8;
    if (at >= this.data.length) return;
    const { data } = this;
    data[at] = a; data[at + 1] = b; data[at + 2] = c; data[at + 3] = d;
    data[at + 4] = e; data[at + 5] = f; data[at + 6] = g; data[at + 7] = h;
    this.length++;
  }
}

/** 場を 1 枚分。滴を足し、影を足し、最後に穴をあける。 */
class Field {
  constructor(capacity) {
    this.blobs = new Batch(capacity);
    this.shapes = new Batch(16);
    this.holes = new Batch(64);
  }

  blob(x, y, radius, ink) {
    if (radius > 0.5) this.blobs.add(x, y, x, y, radius, radius, ink, 0);
  }

  strand(x0, y0, x1, y1, r0, r1, ink) {
    if (r0 > 0.5 || r1 > 0.5) this.blobs.add(x0, y0, x1, y1, Math.max(r0, 0.1), Math.max(r1, 0.1), ink, 0);
  }

  /** 折れ線。points は x, y, 半径 の繰り返し。 */
  chain(points, ink) {
    const last = points.length - 3;
    for (let i = 0; i < last; i += 3) {
      const joints = (i > 0 ? 1 : 0) + (i + 3 < last ? 2 : 0);
      this.blobs.add(points[i], points[i + 1], points[i + 3], points[i + 4], Math.max(points[i + 2], 0.1), Math.max(points[i + 5], 0.1), ink, joints);
    }
  }

  /** grow は太らせる量（px）。負にすると細って消える。 */
  shape(x, y, half, tilt, from, to, mix, grow) {
    this.shapes.add(x, y, half, tilt, from, to, mix, grow);
  }

  hole(x, y, radius) {
    if (radius > 0) this.holes.add(x, y, x, y, radius, radius, 0, 0);
  }

  clear() {
    this.blobs.length = 0;
    this.shapes.length = 0;
    this.holes.length = 0;
  }

  get isEmpty() {
    return this.blobs.length === 0 && this.shapes.length === 0;
  }
}

export class Frame {
  constructor() {
    this.back = new Field(700); // 床になるインク（4 色）
    this.front = new Field(220); // ブキを包むインク（1 色）
    this.coats = []; // front を塗る範囲と色
    this.arts = []; // ブキの絵
    this.dropsBack = new Batch(260); // ブキの後ろの滴
    this.dropsFront = new Batch(420);
    this.flat = new Float32Array(4); // 色ごとの平らさ。1 で単色になる
    this.clear();
  }

  clear() {
    this.back.clear();
    this.front.clear();
    this.coats.length = 0;
    this.arts.length = 0;
    this.dropsBack.length = 0;
    this.dropsFront.length = 0;
    this.flat.fill(0);
    this.shakeX = 0;
    this.shakeY = 0;
    this.flow = [0, 0, 0, 0]; // 面の模様の引き伸ばし方（shaders.js の uFlow）
  }

  /**
   * 飛ぶ滴。(sx, sy) は 1 コマの間に動く向きと長さで、その分だけ後ろへ尾を引く。
   * 尾は太さの 1.7 倍までで、先も丸く残す。長く尖らせるとトゲに見えて、粘りが消える。
   */
  drop(x, y, sx, sy, radius, ink, behind = false) {
    if (radius < 0.4) return;
    const speed = Math.hypot(sx, sy);
    const most = Math.min(1, (radius * 1.7) / (speed || 1));
    const thin = 0.5 * Math.min(1, speed / (radius * 1.2)); // 短い尾を急に細らせると、段が付いて丸く見えない
    (behind ? this.dropsBack : this.dropsFront).add(x, y, x - sx * most, y - sy * most, radius, radius * (1 - thin), ink, 0);
  }

  coat(x, y, half, tone) {
    this.coats.push({ x, y, half, tone });
  }

  art(index, x, y, half, tilt, squashX = 1, squashY = 1, glint = -2) {
    this.arts.push({ index, x, y, half, tilt, squashX, squashY, glint });
  }
}
