// ブキ種ごとの一芸。飛び出す瞬間に、そのブキらしい撃ち方・塗り方をして、跡を残す。
// 長さの単位は、ブキの絵の大きさ（1 = 絵の幅）。角度は度で、絵の銃口が向いている右上が基準。

import { easeInOut, easeOut, kick, lerp, span, spring } from '../motion.js';

const RAD = Math.PI / 180;

// 滴を飛ばす。at: 撃つ時刻、from: 撃つ位置、angle: 向き、range: 届く距離、size: 滴の半径、mark: 着いた跡の半径、drop: 山なりに落ちる量
const shot = (at, from, angle, range, size, mark, { flight = 190, drop = 0.04 } = {}) => ({ at, from, angle, range, size, mark, flight, drop });
// 線を引く。to まで一気に伸び、その後は痩せて keep の太さで残る
const stroke = (at, from, to, width, { time = 90, keep = 0.4, tail = 0.35 } = {}) => ({ at, from, to, width, time, keep, tail });
const away = ([x, y], angle, far) => [x + Math.cos(angle * RAD) * far, y + Math.sin(angle * RAD) * far];

const MOVES = {
  // 連射
  shooter: (r) => ({ shots: r.list(6, (i) => shot(i * 52, [0.4, -0.12], -14 + r.range(-7, 7), r.range(0.42, 0.98), 0.05, r.range(0.045, 0.085))) }),
  // 回転しながらの弾幕
  splatling: (r) => ({ shots: r.list(15, (i) => shot(i * 24, [0.4, -0.1], -12 + r.range(-19, 19), r.range(0.38, 1.05), 0.036, r.range(0.026, 0.058), { flight: 160 })) }),
  // 左右の銃から交互に
  dualies: (r) => ({ shots: r.list(8, (i) => shot(i * 44, i % 2 ? [0.36, -0.34] : [0.4, -0.06], -20 + r.range(-6, 6), r.range(0.42, 0.95), 0.042, r.range(0.035, 0.07))) }),
  // 大きな 1 発が、先で爆ぜる
  blaster: (r) => {
    const end = away([0.42, -0.14], -14, 0.62);
    return {
      shots: [
        shot(0, [0.42, -0.14], -14, 0.62, 0.115, 0.17, { flight: 170, drop: 0 }),
        ...r.list(11, (i) => shot(165, end, i * 33 + r.range(-8, 8), r.range(0.2, 0.34), 0.034, r.range(0.025, 0.05), { flight: 170, drop: 0.02 })),
      ],
    };
  },
  // 一直線の射線
  charger: (r) => {
    const muzzle = [0.42, -0.12];
    const end = away(muzzle, -14, 0.95);
    return {
      strokes: [stroke(0, muzzle, end, 0.062, { time: 60, keep: 0.42, tail: 0.8 })],
      shots: [shot(20, muzzle, -14, 0.98, 0.05, 0.105, { flight: 60, drop: 0 }), ...r.list(5, () => shot(70, end, r.range(-95, 65), r.range(0.1, 0.24), 0.026, r.range(0.018, 0.034), { flight: 140 }))],
    };
  },
  // 3 本の矢。着いてから、遅れて弾ける
  stringer: (r) => {
    const parts = [-27, -12, 3].map((angle) => {
      const end = away([0.3, -0.08], angle, 0.72);
      return {
        strokes: [stroke(0, [0.3, -0.08], end, 0.034, { time: 80, keep: 0.35, tail: 0.7 })],
        shots: [shot(10, [0.3, -0.08], angle, 0.74, 0.038, 0.062, { flight: 80, drop: 0 }), ...r.list(5, (i) => shot(290, end, i * 72 + r.range(-20, 20), r.range(0.1, 0.17), 0.022, r.range(0.014, 0.028), { flight: 130 }))],
      };
    });
    return { strokes: parts.flatMap((part) => part.strokes), shots: parts.flatMap((part) => part.shots) };
  },
  // 傘の前へ散弾
  brella: (r) => ({ shots: r.list(14, (i) => shot(i % 3 * 8, [0.16, -0.2], -38 + (i - 6.5) * 6.4 + r.range(-2, 2), r.range(0.42, 0.82), 0.04, r.range(0.03, 0.062), { flight: 200 })) }),
  // どっさりと山なりに浴びせる
  slosher: (r) => ({ shots: r.list(10, (i) => shot(i * 13, [0.02, -0.26], -64 + i * 5.2 + r.range(-3, 3), 0.42 + i * 0.062, lerp(0.1, 0.055, i / 9), r.range(0.06, 0.11), { flight: 330, drop: 0.34 })) }),
  // 太い塗り跡。端は毛羽立つ
  roller: (r) => ({
    strokes: r.list(6, (i) => {
      const y = -0.42 + i * 0.105;
      return stroke(i * 7, [r.range(-0.92, -0.72), y + 0.1], [r.range(0.72, 1), y - 0.08], 0.082, { time: 210, keep: 0.92, tail: 1 });
    }),
  }),
  // 左右に払う 3 筆
  brush: (r) => ({
    strokes: [[-0.72, -0.3, 0.78, -0.5], [0.86, -0.22, -0.8, -0.02], [-0.7, 0.2, 0.84, 0.02]].map(([x0, y0, x1, y1], i) =>
      stroke(i * 95, [x0, y0 + r.range(-0.03, 0.03)], [x1, y1 + r.range(-0.03, 0.03)], 0.1, { time: 105, keep: 0.85, tail: 0.25 })),
  }),
  // 三日月の斬撃を飛ばす。小さいのを追いかけて、大きいのが 1 つ
  splatana: (r) => ({
    slashes: [
      { at: 0, from: [0.02, 0.02], angle: -36 + r.range(-5, 5), spread: 36, range: 0.72, width: 0.05, time: 210 },
      { at: 120, from: [0.02, 0.02], angle: -34 + r.range(-5, 5), spread: 47, range: 0.98, width: 0.1, time: 250 },
    ],
    shots: r.list(7, (i) => shot(300, away([0.02, 0.02], -62 + i * 9, 0.98), -62 + i * 9, r.range(0.08, 0.22), 0.026, r.range(0.016, 0.034), { flight: 160 })),
  }),
};

export function createSignature(random, type, { art, ink }) {
  const { shots = [], strokes = [], slashes = [] } = (MOVES[type] ?? MOVES.shooter)(random);

  return {
    /** 撃った反動。絵が後ろへ下がる量（px）と、跳ね上がる角度。 */
    recoil(t) {
      const push = [...shots.slice(0, 8), ...strokes, ...slashes].reduce((sum, { at }) => sum + kick(t - at, 45), 0);
      const back = Math.min(push, 1.6) * art * 0.028;
      return { x: -back, y: back * 0.3, tilt: -Math.min(push, 1.6) * 0.03 };
    },

    /** t は飛び出してからの時間。pose に従って、退場のときも一緒に動く。 */
    draw(frame, t, pose) {
      if (t < 0) return;
      const cos = Math.cos(pose.spin) * pose.scale * art;
      const sin = Math.sin(pose.spin) * pose.scale * art;
      const place = (x, y) => [pose.x + x * cos - y * sin, pose.y + x * sin + y * cos];
      const size = art * pose.scale;

      for (const { at, from, to, width, time, keep, tail } of strokes) {
        const p = span(t, at, time);
        if (p <= 0) continue;
        const reach = easeOut(p, 1.6);
        const [x0, y0] = place(...from);
        const [x1, y1] = place(lerp(from[0], to[0], reach), lerp(from[1], to[1], reach));
        const thick = width * size * lerp(1.35, keep, easeInOut(span(t, at + time, 420)));
        frame.back.strand(x0, y0, x1, y1, thick * tail, thick, ink);
      }
      for (const { at, from, angle, spread, range, width, time } of slashes) {
        const p = span(t, at, time);
        if (p <= 0) continue;
        const reach = range * easeOut(p, 1.7);
        const open = spread * lerp(0.35, 1, p);
        const points = [];
        for (let i = 0; i <= 10; i++) {
          const side = (i - 5) / 5;
          const [x, y] = away(from, angle + side * open, reach * (1 - 0.1 * side * side));
          points.push(...place(x, y), width * size * lerp(1.25, 0.72, span(t, at + time, 380)) * Math.sqrt(1 - 0.97 * side * side));
        }
        frame.back.chain(points, ink);
      }
      for (const { at, from, angle, range, size: radius, mark, flight, drop } of shots) {
        const p = (t - at) / flight;
        if (p <= 0) continue;
        const along = easeOut(Math.min(p, 1), 1.5);
        const [x, y] = away(from, angle, range * along);
        const [px, py] = place(x, y + drop * Math.min(p, 1) ** 2);
        if (p >= 1) {
          frame.back.blob(px, py, mark * size * lerp(0.4, 1, spring((p - 1) * flight, 3.6, 8)), ink); // 着いて、跡になる
          continue;
        }
        const before = easeOut(Math.max(0, p - 0.16), 1.5);
        const [bx, by] = away(from, angle, range * before);
        const [qx, qy] = place(bx, by + drop * Math.max(0, p - 0.16) ** 2);
        frame.back.strand(px, py, qx, qy, radius * size * 1.15, radius * size * 0.55, ink);
      }
    },
  };
}
