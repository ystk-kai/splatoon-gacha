// 見せ場と静止。インク溜まりの上で影が決まり、膜が破れて、本物のブキが飛び出す。1 人ずつ順に進む。

import { coatTone } from '../palette.js';
import { BURST, TURN } from '../timeline.js';
import { clamp01, easeIn, easeOut, kick, lerp, span, spring } from '../motion.js';
import { SHAPE_FIT } from '../ink/shapes.js';
import { drawThread } from './ball.js';
import { createSignature } from './signature.js';
import { createSplat } from './splat.js';

const TAU = Math.PI * 2;
const RUPTURE = 230; // 膜が破れきるまで

export function createReveal({ random, layout, plan, cast, weapons, shapes, resultShapes, isReady, poseAt }) {
  const { unit: u, slots } = layout;
  const alone = slots.length === 1;
  const players = plan.turns.map((turn, i) => {
    const { art } = slots[i];
    const radius = art * 0.56;
    return {
      ...turn,
      art,
      radius,
      ink: i,
      tone: coatTone(cast[i]),
      splat: createSplat(random, radius, i),
      signature: createSignature(random, weapons[i].type, { art, ink: i }),
      // 1 人のときは画面が寂しいので、対立する色の跡を後ろに重ねる
      behind: alone ? createSplat(random, radius * 0.86, 1) : null,
      behindAt: { x: random.sign() * art * 0.42, y: random.range(-0.2, 0.16) * art },
      tilt: random.range(-0.09, 0.09),
      steps: random.list(turn.fakes, () => ({ cell: random.pick(shapes), tilt: random.range(-0.4, 0.4) })),
      ruptures: random.list(9, (j) => ({ angle: (j / 9) * TAU + random.range(-0.4, 0.4), away: random.range(0.1, 0.62), size: random.range(0.34, 0.6), wait: random.range(0, 55) })),
      crown: random.list(alone ? 34 : 24, () => ({
        angle: random.range(0, TAU),
        speed: random.range(0.7, 1.9) * art,
        size: random.range(0.35, 1.5) * u,
        life: random.range(420, 720),
        fall: random.range(0.35, 0.8) * art,
      })),
      sway: random.range(0, TAU),
      bow: random.sign() * random.range(0.14, 0.3),
    };
  });

  /** 前の人から飛んできた滴が、次の人の溜まりに当たって目を覚ます。 */
  function drawRelay(frame, T, from, to, a, b) {
    const p = span(T, from.pop + 40, to.start - from.pop - 40);
    if (p <= 0) return;
    const at = (q) => {
      const x = lerp(a.x, b.x, q);
      const y = lerp(a.y, b.y, q);
      const bend = Math.sin(q * Math.PI) * from.bow;
      return [x - (b.y - a.y) * bend, y + (b.x - a.x) * bend];
    };
    if (p < 1) {
      const [x1, y1] = at(easeIn(p, 1.5));
      const [x0, y0] = at(easeIn(Math.max(0, p - 0.3), 1.5));
      drawThread(frame, { x: x1, y: y1 }, { x: x0, y: y0 }, from.bow * 0.3, 2.4 * u, 0.7 * u, from.ink, 4);
      frame.back.blob(x1, y1, 3.1 * u, from.ink);
      return;
    }
    const hit = T - to.start;
    if (hit > 420) return;
    for (let i = 0; i < 9; i++) {
      const angle = -Math.PI / 2 + (i - 4) * 0.34;
      const away = (6 + (i % 3) * 4.5) * u * easeOut(hit / 420, 2);
      frame.drop(b.x + Math.cos(angle) * away, b.y + Math.sin(angle) * away + (hit / 420) ** 2 * 10 * u, 0, 0, (0.5 + (i % 2) * 0.45) * u * (1 - easeIn(hit / 420, 3)), from.ink);
    }
  }

  function drawSplat(frame, T, player, pose, time) {
    const pooled = easeOut(span(T, plan.burst + BURST.tear + 60, BURST.pool - BURST.tear), 2);
    const popped = T - player.pop;
    const wake = span(T, player.start, player.pop - player.start);
    const waiting = popped < 0;
    const startled = players.reduce((sum, other) => sum + kick(T - other.pop - 40, 130), 0); // 誰かが飛び出すたびに、びくっとする
    const size = waiting
      ? pooled * (0.8 + 0.06 * startled + 0.05 * kick(T - player.start, 120) - 0.07 * easeIn(wake, 3))
      : lerp(0.74, 1, spring(popped, 2.7, 6.5));
    const calm = spring(T - plan.burst - BURST.pool + 120, 2.4, 6);
    const open = waiting ? 0.42 * calm : lerp(0.42, 1, spring(popped, 2.3, 6));
    const shiver = waiting ? easeIn(wake, 2) * 0.5 * u : 0;
    const place = { x: pose.x + Math.sin(T / 9) * shiver, y: pose.y + Math.cos(T / 7) * shiver, spin: pose.spin, time };
    const age = popped - 260;
    if (player.behind) {
      const late = popped - 40;
      if (late > 0) {
        player.behind.draw(frame, { ...place, x: place.x + player.behindAt.x * pose.scale, y: place.y + player.behindAt.y * pose.scale, size: pose.scale * spring(late, 2.5, 6.5), open: spring(late, 2.1, 6), age: age * (pose.scale > 0.97 ? 1 : 0) });
      }
    }
    player.signature.draw(frame, popped + 30, pose);
    player.splat.draw(frame, { ...place, size: size * pose.scale, open: open * clamp01(pose.scale * 1.2), age: pose.scale > 0.97 ? age : 0 });
  }

  function drawCoat(frame, T, player, pose, index) {
    const since = T - player.start;
    const popped = T - player.pop;
    if (since < 0 || popped > RUPTURE + 40) return;
    const step = Math.min(Math.floor(since / TURN.fake), player.fakes);
    const real = { cell: resultShapes[index], tilt: player.tilt };
    const now = step >= player.fakes ? real : player.steps[step];
    const before = step === 0 ? now : player.steps[step - 1];
    const at = since - step * TURN.fake;
    const mix = step === 0 ? 1 : spring(at, 4.8, 16);
    const born = step === 0 ? spring(at, 3.2, 10) : 1;
    const wake = span(T, player.start, player.pop - player.start);
    const half = (player.art / 2) * SHAPE_FIT * born * (lerp(0.84, 1, wake) + 0.08 * kick(at, 70));
    const shiver = easeIn(wake, 3) * 0.55 * u * (popped < 0 ? 1 : 0);
    const x = pose.x + Math.sin(T / 8) * shiver;
    const y = pose.y + Math.cos(T / 6.3) * shiver;
    const swell = 0.2 * u + easeIn(clamp01(popped / 90), 2) * 1.6 * u;
    frame.front.shape(x, y, half * (1 + 0.16 * clamp01(popped / RUPTURE)), lerp(before.tilt, now.tilt, clamp01(mix)), before.cell, now.cell, mix, swell);
    if (popped > 0) {
      for (const tear of player.ruptures) {
        const open = easeOut(span(popped, tear.wait, RUPTURE - tear.wait), 1.5);
        frame.front.hole(x + Math.cos(tear.angle) * tear.away * half, y + Math.sin(tear.angle) * tear.away * half, tear.size * half * open * 1.25);
      }
    }
    frame.coat(x, y, half * 1.35 + 4 * u, player.tone);
  }

  function drawArt(frame, T, player, pose, index, time) {
    const popped = T - player.pop;
    if (popped < 0 || !isReady(index)) return;
    const pop = spring(popped, 2.9, 6.2);
    const jump = Math.sin(Math.PI * span(popped, 0, 300)) * 3.4 * u;
    const drift = span(popped, 700, 900);
    const x = pose.x + Math.sin(time / 1500 + player.sway) * 0.35 * u * drift;
    const y = pose.y - jump + Math.sin(time / 1050 + player.sway) * 0.55 * u * drift;
    const stretch = 0.16 * kick(popped, 70);
    const recoil = player.signature.recoil(popped + 30);
    const glint = popped > 520 && popped < 1220 ? lerp(-1.2, 1.2, (popped - 520) / 700) : -2;
    frame.art(index, x + recoil.x, y + recoil.y, (player.art / 2) * lerp(0.72, 1, pop) * pose.scale, lerp(player.tilt - 0.24, player.tilt, pop) + recoil.tilt + pose.spin, 1 - stretch * 0.6, 1 + stretch, glint);
  }

  function drawCrown(frame, T, player, pose) {
    const t = T - player.pop;
    if (t < 0 || t > 720) return;
    for (const drop of player.crown) {
      const p = t / drop.life;
      if (p >= 1) continue;
      const away = player.radius * 0.5 + drop.speed * easeOut(p, 2.4) * 0.72;
      const cos = Math.cos(drop.angle);
      const sin = Math.sin(drop.angle);
      const step = drop.speed * (1 - p) ** 1.4 * 0.075;
      frame.drop(pose.x + cos * away, pose.y + sin * away + drop.fall * p * p, cos * step, sin * step + drop.fall * p * 0.06, drop.size * (1 - easeIn(p, 4)), player.ink);
    }
  }

  /** 飛び出したときと、名前が当たったときの揺れ（px）。文字（DOM）も同じ値で揺らす。 */
  function shakeAt(T) {
    const hit = players.reduce((sum, player) => sum + kick(T - player.pop, 75) + 0.7 * kick(T - player.name - TURN.nameFall, 65), 0);
    return { x: Math.sin(T / 5.1) * hit * 0.6 * u, y: Math.cos(T / 4.3) * hit * 0.6 * u };
  }

  return {
    shakeAt,

    draw(frame, T, time) {
      const poses = players.map((_, i) => poseAt(i, T));
      players.forEach((player, i) => {
        drawSplat(frame, T, player, poses[i], time);
        drawCoat(frame, T, player, poses[i], i);
        drawArt(frame, T, player, poses[i], i, time);
        drawCrown(frame, T, player, poses[i]);
        if (i > 0) drawRelay(frame, T, players[i - 1], player, poses[i - 1], poses[i]);
      });
      const shake = shakeAt(T);
      frame.shakeX = shake.x;
      frame.shakeY = shake.y;
    },
  };
}
