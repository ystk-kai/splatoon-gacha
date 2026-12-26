// 破裂。縮んだ玉がはじけ、それぞれの色の巨大な跡が画面を塗り合う。
// 膜はすぐに裂け、糸を引きながら、各プレイヤーのインク溜まりへ引き戻される。

import { BURST } from '../timeline.js';
import { easeIn, easeInOut, easeOut, lerp, span } from '../motion.js';
import { createSplat } from './splat.js';

const TAU = Math.PI * 2;
const POOL_SIZE = 0.4; // 溜まりに戻ったときの半径（ブキの絵の大きさに対する割合）

export function createBurst({ random, layout, colors, start }) {
  const { center, unit: u, width, height, slots, size } = layout;
  const alone = slots.length === 1;
  const diagonal = Math.hypot(width, height) / 2;
  const nearest = (x, y) => slots.reduce((best, slot, i) => (Math.hypot(slot.x - x, slot.y - y) < Math.hypot(slots[best].x - x, slots[best].y - y) ? i : best), 0);

  // 1 色につき 1 つ、受け持ちの範囲を覆いきる大きさの跡を広げる。1 人のときは、対立する色を下に敷く
  const floods = alone
    ? [
        { ink: 0, home: slots[0], x: center.x, y: center.y, reach: diagonal * 0.92 },
        { ink: 1, home: slots[0], x: center.x + random.sign() * width * 0.2, y: center.y + random.sign() * height * 0.14, reach: diagonal * 1.02 },
      ]
    : slots.map((home, i) => ({
        ink: i,
        home,
        // 番号の小さい色が上に重なるので、その分だけ外へずらして、陣地を釣り合わせる
        x: lerp(center.x, home.x, 1.3 - i * 0.08),
        y: lerp(center.y, home.y, 1.3 - i * 0.08),
        reach: diagonal * ({ 2: 0.8, 3: 0.66 }[slots.length] ?? 0.58) * (1 + i * 0.05),
      }));
  for (const flood of floods) flood.splat = createSplat(random, flood.reach, flood.ink, 4);

  // 膜が引いた後に取り残され、糸を引いて戻る塊
  const stragglers = random.list(alone ? 10 : 5 * slots.length, (i) => {
    const angle = random.range(0, TAU);
    const away = random.range(0.4, 0.95);
    const x = center.x + (Math.cos(angle) * away * width) / 2;
    const y = center.y + (Math.sin(angle) * away * height) / 2;
    const home = nearest(x, y);
    return { x, y, home: slots[home], ink: alone && i % 3 === 0 ? 1 : home, size: random.range(2.6, 7) * u, at: BURST.tear + 60 + random.range(0, 130) };
  });
  const tears = random.list(26, () => {
    const x = random.range(0, width);
    const y = random.range(0, height);
    const slot = slots[nearest(x, y)];
    const room = Math.hypot(slot.x - x, slot.y - y) - size * 0.27; // 溜まりは削らない
    return { x, y, size: Math.min(room, random.range(9, 26) * u), at: BURST.tear - 20 + random.range(0, 110) };
  }).filter((tear) => tear.size > 5 * u);
  // depth が大きい滴ほど、見ている人に向かって飛んでくる
  const spray = random.list(70, () => ({
    angle: random.range(0, TAU),
    speed: random.range(46, 150) * u,
    size: random.range(0.5, 2) * u,
    depth: random.next() ** 2.4 * 2.7,
    life: random.range(430, 800),
    fall: random.range(18, 60) * u,
  }));

  return {
    draw(frame, now) {
      const t = now - start;
      if (t < 0 || t > BURST.pool + 260) return;
      // 引き伸ばした模様は、裂けて動く間に混ぜながら元へ戻す。逆向きに流して戻すと、表面がちらつく
      frame.flow = [center.x, center.y, 80 * u, 1 - span(t, BURST.tear, 200)];
      for (const flood of floods) {
        // 全色を同時に広げ、下の層から先に引く。ずらすと、同じ場所が何色にも塗り替わって点滅になる
        const grow = easeOut(span(t, 0, BURST.cover), 2.6);
        const back = easeInOut(span(t, BURST.tear + 20 - flood.ink * 22, BURST.pool - BURST.tear - 60));
        if (back >= 1) continue;
        const size = lerp(0.05, 1, grow) * lerp(1, (flood.home.art * POOL_SIZE) / flood.reach, back);
        flood.splat.draw(frame, {
          x: lerp(lerp(center.x, flood.x, grow), flood.home.x, back),
          y: lerp(lerp(center.y, flood.y, grow), flood.home.y, back),
          size,
          open: lerp(1.15, 0.5, back),
          age: 0,
          time: now,
        });
      }
      for (const lump of stragglers) {
        const p = easeIn(span(t, lump.at, 330), 2);
        const before = easeIn(span(t + 90, lump.at, 330), 1.6);
        if (t < BURST.cover || p >= 1) continue;
        const at = (q) => [lerp(lump.x, lump.home.x, q), lerp(lump.y, lump.home.y, q)];
        const [x0, y0] = at(p);
        const [x1, y1] = at(Math.min(1, before + 0.16));
        const thin = lump.size * (1 - p * 0.6);
        frame.back.blob(x0, y0, thin, lump.ink);
        frame.back.strand(x0, y0, x1, y1, thin * 0.7, thin * 0.22, lump.ink);
      }
      for (const tear of tears) {
        // 膜が引いた後まで残すと、戻ってくる指を四角く切ってしまう
        const open = easeOut(span(t, tear.at, 260), 1.8) * (1 - easeIn(span(t, BURST.pool - 230, 170), 2));
        if (open > 0) frame.back.hole(tear.x, tear.y, tear.size * open);
      }
      for (const drop of spray) {
        const p = t / drop.life;
        if (p >= 1) continue;
        const near = 1 / Math.max(0.12, 1 - drop.depth * p * 0.42);
        const away = 9 * u + drop.speed * easeOut(p, 2.2) * near;
        const step = drop.speed * 2.2 * (1 - p) ** 1.2 * (34 / drop.life) * near;
        const cos = Math.cos(drop.angle);
        const sin = Math.sin(drop.angle);
        const x = center.x + cos * away;
        const y = center.y + sin * away + drop.fall * p * p;
        const ink = alone ? (drop.depth > 0.7 ? 1 % colors : 0) : nearest(x, y);
        frame.drop(x, y, cos * step, sin * step + drop.fall * p * 0.08, drop.size * near * span(away, 16 * u, 14 * u) * (1 - easeIn(p, 5)), ink);
      }
    },
  };
}
