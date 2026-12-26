// インクの跡。中央のかたまりから指が伸び、先が丸くふくらみ、下へ垂れる。

import { lerp, span } from '../motion.js';

const TAU = Math.PI * 2;

/** lumpy は、中央のかたまりを作る塊の数。画面を覆う大きさのときは、減らして塗る量を抑える。 */
export function createSplat(random, radius, ink, lumpy = 6) {
  const lumps = random.list(lumpy, (i) => ({
    angle: ((i + random.range(-0.3, 0.3)) / lumpy) * TAU,
    away: random.range(0.24, 0.4),
    size: random.range(0.54, 0.68) * (lumpy < 6 ? 1.12 : 1),
    phase: random.range(0, TAU),
  }));
  // 指は 3 種類を混ぜる。同じ形が並ぶと、作り物に見える
  const kinds = [
    () => ({ reach: random.range(1, 1.16), root: random.range(0.24, 0.34), neck: random.range(0.11, 0.16), tip: random.range(0.1, 0.15) }), // 短くて太いふくらみ
    () => ({ reach: random.range(1.2, 1.5), root: random.range(0.2, 0.3), neck: random.range(0.05, 0.085), tip: random.range(0.075, 0.12) }), // 先が丸い指
    () => ({ reach: random.range(1.5, 1.95), root: random.range(0.15, 0.24), neck: random.range(0.024, 0.045), tip: random.range(0.045, 0.085) }), // 細い糸
  ];
  const count = Math.round(random.range(12, 16));
  const fingers = random.list(count, (i) => ({
    ...random.pick([kinds[0], kinds[0], kinds[1], kinds[1], kinds[2]])(),
    angle: ((i + random.range(-0.42, 0.42)) / count) * TAU,
    phase: random.range(0, TAU),
  }));
  const dots = random.list(12, () => {
    const finger = random.pick(fingers); // 滴は、指の延長線の先に散る
    return { angle: finger.angle + random.range(-0.16, 0.16), away: finger.reach + random.range(0.12, 0.6), size: random.range(0.018, 0.055) };
  });
  const drips = random.list(4, (i) => ({
    side: (i - 1.5) * 0.4 + random.range(-0.13, 0.13),
    length: random.range(0.35, 0.85),
    width: random.range(0.045, 0.07),
    wait: random.range(0, 900),
    slow: random.range(900, 1700),
  }));

  return {
    /**
     * size: かたまりの大きさ（1 で radius）、open: 指の伸び具合、age: 垂れ始めてからの時間、time: 揺れの時刻
     */
    draw(frame, { x, y, size, open, age, time, spin = 0 }) {
      const r = radius * size;
      if (r < 1) return;
      for (const lump of lumps) {
        const away = r * lump.away * (1 + 0.12 * Math.sin(time / 420 + lump.phase));
        const angle = lump.angle + spin;
        frame.back.blob(x + Math.cos(angle) * away, y + Math.sin(angle) * away, r * lump.size, ink);
      }
      for (const finger of fingers) {
        const reach = lerp(0.75, finger.reach, open) + 0.02 * Math.sin(time / 500 + finger.phase);
        const cos = Math.cos(finger.angle + spin);
        const sin = Math.sin(finger.angle + spin);
        const neck = reach - finger.tip * 0.9;
        const thin = r * finger.neck * (1.6 - 0.6 * Math.min(open, 1));
        frame.back.strand(x + cos * r * 0.6, y + sin * r * 0.6, x + cos * r * neck, y + sin * r * neck, r * finger.root, thin, ink);
        frame.back.blob(x + cos * r * reach, y + sin * r * reach, r * finger.tip, ink);
      }
      if (open > 0.3) {
        for (const dot of dots) {
          const away = r * lerp(0.7, dot.away, open);
          frame.drop(x + Math.cos(dot.angle + spin) * away, y + Math.sin(dot.angle + spin) * away, 0, 0, radius * dot.size * span(open, 0.3, 0.5), ink, true);
        }
      }
      if (age > 0) {
        for (const drip of drips) {
          const fallen = age - drip.wait;
          if (fallen <= 0) continue;
          const length = radius * drip.length * (1 - Math.exp(-fallen / drip.slow));
          const left = x + r * drip.side;
          const top = y + r * Math.sqrt(1 - drip.side ** 2) * 0.72;
          const width = radius * drip.width;
          frame.back.strand(left, top, left, top + r * 0.2 + length, width * 1.5, width * 0.62, ink);
          frame.back.blob(left, top + r * 0.2 + length, width * 1.12, ink);
        }
      }
    },
  };
}
