// 退場。いったんふくらんでから、渦を描いて中央へ吸い込まれ、1 滴になって弾ける。

import { EXIT } from '../timeline.js';
import { easeIn, easeOut, lerp, span, spring } from '../motion.js';
import { drawBall, drawThread } from './ball.js';

const TAU = Math.PI * 2;

export function createExit({ random, layout, plan }) {
  const { center, unit: u, slots } = layout;
  const turn = random.sign();
  const pops = random.list(30, (i) => ({
    angle: ((i + random.range(-0.4, 0.4)) / 30) * TAU,
    speed: random.range(14, 38) * u,
    size: random.range(0.6, 2.1) * u,
    ink: i % Math.max(2, slots.length),
  }));

  /** T の時点で、i 人目のカードがどこにどんな大きさであるか。インクもブキも文字も、これに従う。 */
  function poseAt(i, T) {
    const { x, y } = slots[i];
    const t = T - plan.exit - i * EXIT.stagger;
    if (t <= 0) return { x, y, scale: 1, spin: 0 };
    const lift = easeOut(span(t, 0, EXIT.lift), 2);
    const pull = easeIn(span(t, EXIT.lift, EXIT.pull), 2.6);
    const angle = pull * 1.25 * turn;
    const dx = (x - center.x) * (1 + 0.035 * lift) * (1 - pull);
    const dy = (y - center.y) * (1 + 0.035 * lift) * (1 - pull);
    return {
      x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle),
      scale: pull >= 1 ? 0 : lerp(1 + 0.05 * lift, 0.12, pull),
      spin: turn * (pull * 1.5 - 0.07 * lift * (1 - pull)),
    };
  }

  return {
    poseAt,

    draw(frame, T) {
      if (T < plan.exit + EXIT.lift) return;
      let mass = 0;
      slots.forEach((_, i) => {
        const pulled = span(T, plan.exit + i * EXIT.stagger + EXIT.lift, EXIT.pull);
        mass += spring((pulled - 0.72) * EXIT.pull, 3, 8) / slots.length;
        if (pulled <= 0 || pulled >= 1 || slots.length === 1) return;
        // 玉から伸びた糸が、カードを引き寄せる
        const thick = 2.6 * u * Math.sin(Math.PI * Math.min(1, pulled * 1.25)) ** 0.6;
        drawThread(frame, center, poseAt(i, T), -turn * 0.22, thick, thick * 1.5, i);
      });
      const after = T - plan.gone;
      const seed = easeOut(span(T, plan.exit + EXIT.lift, 160), 2) * 3.4;
      const swell = 1 + 0.3 * easeOut(span(after, -60, 80), 2);
      const radius = (seed + (slots.length > 1 ? 7.5 : 5) * mass) * u * swell * (1 - easeIn(span(after, 20, 70), 2));
      drawBall(frame, { ...center, radius, colors: Math.max(2, slots.length), spin: turn * T * 0.014, turn });
      if (after < 60) return;
      const p = span(after, 60, EXIT.pop - 60);
      for (const drop of pops) {
        const away = 3 * u + drop.speed * easeOut(p, 2.6);
        const step = drop.speed * (1 - p) ** 1.6 * 0.12;
        const cos = Math.cos(drop.angle);
        const sin = Math.sin(drop.angle);
        frame.drop(center.x + cos * away, center.y + sin * away + p * p * 7 * u, cos * step, sin * step, drop.size * (1 - easeIn(p, 2.4)), drop.ink);
      }
    },
  };
}
