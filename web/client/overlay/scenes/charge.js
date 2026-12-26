// 溜め。四隅からインクが流れ込んで玉になり、次々とブキの影に化けながら張りつめていく。

import { SHADOW_TONE } from '../palette.js';
import { CHARGE } from '../timeline.js';
import { clamp01, easeIn, easeInOut, easeOut, kick, lerp, span, spring } from '../motion.js';
import { drawBall, onArm } from './ball.js';

const TAU = Math.PI * 2;
const RIM = 40; // 画面の縁に並べる塊の数

export function createCharge({ random, layout, colors, shapes }) {
  const { center, unit: u, width, height } = layout;
  // 画面の縁までの距離は向きで違う。どの向きからも、始まってすぐに顔を出すようにする
  const edgeAt = (angle) => Math.min(width / 2 / Math.max(Math.abs(Math.cos(angle)), 0.001), height / 2 / Math.max(Math.abs(Math.sin(angle)), 0.001)) + 7 * u;
  const turn = random.sign(); // 渦の向き
  const base = random.range(0, TAU);
  const jetAt = (i, count, start, thick) => {
    const angle = base + ((i + random.range(-0.16, 0.16)) / count) * TAU;
    return { ink: i % colors, angle, edge: edgeAt(angle), bend: random.range(0.9, 1.35) * turn, start, thick, phase: random.range(0, TAU) };
  };
  const wave = Math.max(colors, 3);
  const jets = [
    ...random.list(wave, (i) => jetAt(i, wave, i * 45, random.range(4.2, 5.4))),
    ...random.list(3, (i) => jetAt(i, 3, 560 + i * 90, random.range(2.3, 3.1))),
    ...random.list(4, (i) => jetAt(i, 4, 1050 + i * 80, random.range(2, 2.8))),
  ];
  const sucked = random.list(90, (i) => ({
    start: 380 + i * 19,
    life: random.range(380, 560),
    angle: random.range(0, TAU),
    from: random.range(34, 62) * u,
    size: random.range(0.35, 1.05) * u,
    ink: Math.floor(random.next() * colors),
  }));
  const splash = random.list(22, () => ({ angle: random.range(0, TAU), speed: random.range(26, 58) * u, size: random.range(0.5, 1.4) * u, ink: Math.floor(random.next() * colors) }));
  // 玉の表面の沸き立ち。渦の腕に乗せて、同じ色のまま盛り上げる
  const boils = random.list(10, (i) => ({ late: random.range(0.1, 1.5), size: random.range(0.17, 0.3), rate: random.range(110, 210), phase: random.range(0, TAU), ink: i % colors }));
  // 画面の縁に沿って並べた塊。溜めの後半ににじみ寄り、縮む間に一斉に引く
  const rim = random.list(RIM, (i) => {
    const at = ((i + random.range(-0.3, 0.3)) / RIM) * 2 * (width + height);
    const [x, y, inX, inY] = at < width ? [at, 0, 0, 1]
      : at < width + height ? [width, at - width, -1, 0]
      : at < 2 * width + height ? [2 * width + height - at, height, 0, -1]
      : [0, 2 * (width + height) - at, 1, 0];
    return { x, y, inX, inY, size: random.range(3.6, 9.5) * u, start: CHARGE.rim + random.range(0, 520), drip: inY === 1 ? random.range(0, 17) * u : 0, phase: random.range(0, TAU), ink: Math.floor((i / RIM) * colors * 2) % colors };
  });
  const steps = [];
  for (let at = CHARGE.firstShape, i = 0; at < CHARGE.giveUp; i++) {
    steps.push({ at, cell: shapes[i % shapes.length], tilt: random.range(-0.45, 0.45) });
    at += CHARGE.shapeSteps[Math.min(i, CHARGE.shapeSteps.length - 1)];
  }

  const pointOn = (jet, s, t) => {
    const away = jet.edge * (1 - s) ** 1.2;
    const angle = jet.angle + jet.bend * s * s * 1.4;
    const wag = Math.sin(s * 11 + jet.phase - t / 75) * jet.thick * u * 0.42 * (1 - s); // 太い縄のようにうねる
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [center.x + cos * away - sin * wag, center.y + sin * away + cos * wag];
  };

  function drawJet(frame, jet, t) {
    const head = easeIn(span(t, jet.start, CHARGE.gather - 40), 1.5);
    const tail = easeIn(span(t, jet.start + 210, CHARGE.gather), 1.7);
    if (head <= 0 || tail >= 1) return;
    const parts = 14;
    const points = [];
    for (let i = 0; i <= parts; i++) {
      const p = i / parts;
      const s = lerp(tail, head, p);
      const lump = 1 + 0.16 * p * Math.sin(s * 14 + jet.phase - t / 60);
      points.push(...pointOn(jet, s, t), jet.thick * u * lump * (0.14 + 0.74 * p ** 1.4));
    }
    frame.back.chain(points, jet.ink);
    if (head < 1) frame.back.blob(...pointOn(jet, head, t), jet.thick * u * 1.3, jet.ink);
    // 勢いで振り落とされた滴
    for (let i = 0; i < 3; i++) {
      const s = lerp(tail, head, 0.15 + i * 0.24);
      const [x, y] = pointOn(jet, s, t);
      const away = jet.thick * u * (1.5 + i * 0.5) * (i % 2 ? 1 : -1);
      frame.drop(x + Math.sin(jet.angle) * away, y - Math.cos(jet.angle) * away, 0, 0, jet.thick * u * (0.3 - i * 0.06), jet.ink);
    }
  }

  function drawRim(frame, t, away) {
    if (t < CHARGE.rim || away >= 1) return;
    const lumps = rim.map((lump) => {
      const seep = easeInOut(span(t, lump.start, CHARGE.full - lump.start + 100)) * (1 - away);
      const deep = lump.size * (seep * 1.5 - 1.3 + 0.1 * Math.sin(t / 130 + lump.phase) * seep);
      return { x: lump.x + lump.inX * deep, y: lump.y + lump.inY * deep, seep, size: lump.size, drip: lump.drip, ink: lump.ink };
    });
    lumps.forEach(({ x, y, seep, size, drip, ink }, i) => {
      if (seep <= 0) return;
      frame.back.blob(x, y, size, ink);
      // 隣の塊とのあいだを帯で埋める。色の変わり目は真ん中で出会う
      for (const next of [lumps[(i + 1) % RIM], lumps[(i + RIM - 1) % RIM]]) {
        const [mx, my] = [(x + next.x) / 2, (y + next.y) / 2];
        frame.back.strand(x, y, mx, my, size * 0.8, (size + next.size) * 0.36, ink);
      }
      if (drip > 5 * u) {
        const long = size * 0.6 + drip * seep ** 2;
        frame.back.strand(x, y, x, y + long, size * 0.42, 0.9 * u, ink);
        frame.back.blob(x, y + long, 1.5 * u, ink);
      }
    });
  }

  /** 渦が回った角度。だんだん速くなり、上限に着いたらその速さを保つ。 */
  function turnedAt(t) {
    const speedUp = CHARGE.full - CHARGE.gather;
    const s = Math.max(0, t - CHARGE.gather);
    const gained = s < speedUp ? s ** 2 / (2 * speedUp) : s - speedUp / 2;
    return (s * CHARGE.spinFrom + gained * (CHARGE.spinTo - CHARGE.spinFrom)) / 1000;
  }

  /** 玉の大きさ。影が変わるたびに脈打つ。 */
  function radiusAt(t) {
    const born = spring(t - CHARGE.gather + 60, 2.6, 6);
    const swell = lerp(12, 21.5, easeInOut(span(t, CHARGE.gather, CHARGE.full - CHARGE.gather)));
    let beat = 0;
    for (const step of steps) beat += kick(t - step.at, 90) * 0.07;
    return swell * u * born * (1 + beat);
  }

  return {
    /** squeeze: 結果が届いてから縮みきるまでの割合。fall: 諦めて崩れ落ちる割合。 */
    draw(frame, t, squeeze = 0, fall = 0) {
      const tense = easeIn(span(t, CHARGE.tense, CHARGE.full - CHARGE.tense), 2) * (1 - squeeze);
      const shiver = tense * 0.5 * u;
      const x = center.x + Math.sin(t / 11) * shiver;
      const y = center.y + Math.cos(t / 8.3) * shiver;
      const shrink = easeIn(squeeze, 2.4);
      const r = lerp(radiusAt(t), 5.6 * u, shrink) * (1 - easeIn(fall, 2));
      const spin = turn * (turnedAt(t) + shrink * 1.6);
      if (!fall && !squeeze) for (const jet of jets) drawJet(frame, jet, t);
      drawRim(frame, t, easeIn(Math.max(squeeze, fall), 1.6));

      if (r > 1) {
        const drop = fall * fall * height;
        drawBall(frame, { x, y, radius: r, colors, spin, turn, drop });
        for (const boil of boils) {
          const [angle, out] = onArm(boil.ink, colors, boil.late, spin, turn);
          const away = r * (out + 0.1 + 0.13 * Math.sin(t / boil.rate + boil.phase)) * (1 - shrink * 0.5);
          frame.back.blob(x + Math.cos(angle) * away, y + Math.sin(angle) * away + drop, r * boil.size, boil.ink);
        }
      }
      drawShadow(frame, t, x, y, r, squeeze, fall);

      const quiet = 1 - clamp01(squeeze * 2) - fall;
      if (quiet <= 0) return;
      for (const drop of sucked) {
        const p = span(t, drop.start, drop.life);
        if (p <= 0 || p >= 1) continue;
        const away = drop.from * (1 - easeIn(p, 2.2));
        const angle = drop.angle + turn * p * 1.5;
        const speed = drop.from * 2.2 * p * 0.07;
        frame.drop(x + Math.cos(angle) * away, y + Math.sin(angle) * away, -Math.cos(angle) * speed, -Math.sin(angle) * speed, drop.size * easeOut(clamp01(p * 5)), drop.ink);
      }
      const landed = t - CHARGE.gather;
      if (landed > 0 && landed < 520) {
        for (const drop of splash) {
          const away = drop.speed * easeOut(landed / 520, 2.4) * 0.62;
          const fallen = (landed / 520) ** 2 * 22 * u;
          frame.drop(center.x + Math.cos(drop.angle) * away, center.y + Math.sin(drop.angle) * away + fallen, 0, 0, drop.size * (1 - easeIn(landed / 520, 4)), drop.ink);
        }
      }
    },
  };

  function drawShadow(frame, t, x, y, r, squeeze, fall) {
    const step = steps.findLastIndex((entry) => entry.at <= t);
    if (step < 0) return;
    const now = steps[step];
    const before = steps[step - 1];
    const since = t - now.at;
    const mix = before ? spring(since, 4.6, 15) : 1;
    const born = before ? 1 : spring(since, 3.4, 9);
    const half = r * 1.5 * born * (1 + 0.09 * kick(since, 80));
    const tilt = lerp(before?.tilt ?? now.tilt - 0.5, now.tilt, clamp01(mix));
    frame.front.shape(x, y, half, tilt, before?.cell ?? now.cell, now.cell, mix, 0.12 * u - 10 * u * (easeIn(squeeze, 2) + fall * 1.5));
    frame.coat(x, y, half * 1.25 + 4 * u, SHADOW_TONE);
  }
}
