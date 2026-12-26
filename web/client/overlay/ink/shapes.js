// ブキの画像から、影の形（輪郭までの距離）を作る。
// 距離で持つと、2 つの形を混ぜるだけで溶けるように化け、滴ともなめらかにつながる。

import { SHAPE_CELL as SIZE } from './renderer.js';

const PAD = 9; // 輪郭の外側の距離も残すための余白
const FAR = 1e9;

let scratch = null;

/** 1 列分の「いちばん近い点までの距離の 2 乗」。Felzenszwalb の放物線の下側包絡。 */
function transformLine(grid, offset, stride, f, v, z) {
  for (let q = 0; q < SIZE; q++) f[q] = grid[offset + q * stride];
  let k = 0;
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  for (let q = 1; q < SIZE; q++) {
    let cross;
    do {
      const r = v[k];
      cross = (f[q] - f[r] + q * q - r * r) / (q - r) / 2;
    } while (cross <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = cross;
    z[k + 1] = FAR;
  }
  for (let q = 0, i = 0; q < SIZE; q++) {
    while (z[i + 1] < q) i++;
    grid[offset + q * stride] = f[v[i]] + (q - v[i]) ** 2;
  }
}

function transform(grid) {
  const f = new Float64Array(SIZE);
  const v = new Uint16Array(SIZE);
  const z = new Float64Array(SIZE + 1);
  for (let x = 0; x < SIZE; x++) transformLine(grid, x, SIZE, f, v, z);
  for (let y = 0; y < SIZE; y++) transformLine(grid, y * SIZE, 1, f, v, z);
}

/** 縦横に 1 画素ずつならす。細い所の中心線に折れ目が残ると、つやがぎざぎざになる。 */
function smooth(source) {
  const out = new Float32Array(source.length);
  const last = SIZE - 1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const up = Math.max(0, y - 1) * SIZE;
      const mid = y * SIZE;
      const down = Math.min(last, y + 1) * SIZE;
      const l = Math.max(0, x - 1);
      const r = Math.min(last, x + 1);
      out[mid + x] = (source[up + l] + source[up + r] + source[down + l] + source[down + r]
        + 2 * (source[up + x] + source[mid + l] + source[mid + r] + source[down + x]) + 4 * source[mid + x]) / 16;
    }
  }
  return out;
}

/**
 * 絵の横に添えられたブランドのステッカー（四角い小さな島）を消す。
 * 残すと、影がブキに見えなくなる。二丁持ちのブキの片方は四角くないので残る。
 */
function removeLabels(alpha) {
  const seen = new Uint8Array(alpha.length);
  const stack = [];
  const total = alpha.reduce((sum, value) => sum + (value > 0.5 ? 1 : 0), 0);
  for (let first = 0; first < alpha.length; first++) {
    if (seen[first] || alpha[first] <= 0.5) continue;
    const island = [];
    let [left, top, right, bottom] = [SIZE, SIZE, 0, 0];
    seen[first] = 1;
    stack.push(first);
    while (stack.length) {
      const at = stack.pop();
      const x = at % SIZE;
      const y = (at - x) / SIZE;
      island.push(at);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const next of [at - 1, at + 1, at - SIZE, at + SIZE]) {
        if (next < 0 || next >= alpha.length || seen[next] || alpha[next] <= 0.5) continue;
        seen[next] = 1;
        stack.push(next);
      }
    }
    const filled = island.length / ((right - left + 1) * (bottom - top + 1));
    if (filled < 0.84 || island.length > total * 0.4) continue;
    // 縁の半端な濃さの画素まで消す
    for (let y = Math.max(0, top - 2); y <= Math.min(SIZE - 1, bottom + 2); y++) alpha.fill(0, y * SIZE + Math.max(0, left - 2), y * SIZE + Math.min(SIZE, right + 3));
  }
}

/** 内側が負、外側が正の距離（SHAPE_CELL の画素が単位）。画像の画素を読めないときは例外になる。 */
export function traceShape(image) {
  scratch ??= Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const context = scratch.getContext('2d', { willReadFrequently: true });
  context.clearRect(0, 0, SIZE, SIZE);
  context.drawImage(image, PAD, PAD, SIZE - PAD * 2, SIZE - PAD * 2);
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const alpha = Float32Array.from({ length: SIZE * SIZE }, (_, i) => data[i * 4 + 3] / 255);
  removeLabels(alpha);
  const outside = new Float64Array(SIZE * SIZE);
  const inside = new Float64Array(SIZE * SIZE);
  for (let i = 0; i < alpha.length; i++) {
    // 縁の画素は半端な濃さから位置を割り出す
    outside[i] = alpha[i] >= 1 ? 0 : alpha[i] <= 0 ? FAR : Math.max(0, 0.5 - alpha[i]) ** 2;
    inside[i] = alpha[i] >= 1 ? FAR : alpha[i] <= 0 ? 0 : Math.max(0, alpha[i] - 0.5) ** 2;
  }
  transform(outside);
  transform(inside);
  const distance = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < distance.length; i++) distance[i] = Math.min(Math.sqrt(outside[i]), 60) - Math.min(Math.sqrt(inside[i]), 60);
  return smooth(smooth(distance));
}

/** 影の形に合わせて絵を置くための倍率。影は余白の分だけ小さく収まっている。 */
export const SHAPE_FIT = SIZE / (SIZE - PAD * 2);
