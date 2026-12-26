// ウィジェットのインク。演出と同じ描き方で、抽選中は沸き立つ玉、決まると弾けて染みになる。
// 落ち着くと、つやと影が引いて単色になる。小さく出し続ける間は、質感よりブキの読みやすさを優先する。
// 出し続ける画面なので、動きが収まったら最後の絵を残して描画を止める。

import { createLibrary, DECOYS } from './overlay/ink/library.js';
import { createPainter } from './overlay/ink/painter.js';
import { clamp01, createRandom, easeIn, easeInOut, easeOut, kick, lerp, span, spring } from './overlay/motion.js';
import { castFor, SHADOW_TONE } from './overlay/palette.js';
import { createSplat } from './overlay/scenes/splat.js';

const TAU = Math.PI * 2;
const GATHER = 420; // 染みが縮んで玉になるまで
const MORPH = 430; // 影が変わる間隔。演出より遅くして、画面の隅でちらつかせない
const SQUEEZE = 150; // 弾ける前に縮む時間
const LIVELY = 1500; // 弾けてから、揺れが弱まり始めるまで
const SETTLE = 2000; // 揺れが弱まって止まるまで
const FLATTEN = 850; // 弾けてから、つやが引き始めるまで
const FLATTENING = 550; // つやが引き切るまで
const SWELL = 240; // 抽選が始まって、つやが戻るまで
const FLIGHT = 620; // 滴が飛ぶ時間

/** 揺れと垂れの時刻。最後はなめらかに止まるので、描画を止めても気付かれない。 */
const calmDown = (t) => Math.min(t, LIVELY) + (SETTLE / 2) * easeOut(span(t, LIVELY, SETTLE), 2);
const RESTED = calmDown(Infinity);

/** 平らさ。つやが引く途中で次の動きが始まっても飛ばないよう、始まりの値から戻す。 */
function flatAt({ state, since, flatFrom }, now) {
  const t = now - since;
  if (state === 'ball') return flatFrom * (1 - easeInOut(span(t, 0, SWELL)));
  if (t < SQUEEZE) return flatFrom * (1 - span(t, 0, SQUEEZE));
  return easeInOut(span(t - SQUEEZE, FLATTEN, FLATTENING));
}

/** 1 人分のインク。seed が変わると、違う形の染みになる。 */
function createPool(player, seed) {
  const random = createRandom(seed);
  const splat = (radius) => createSplat(createRandom(`${seed}/splat`), radius, player);
  const boils = random.list(9, (i) => ({
    angle: ((i + random.range(-0.3, 0.3)) / 9) * TAU, speed: random.range(1.5, 2.6) * (i % 3 ? 1 : -0.7),
    size: random.range(0.24, 0.4), rate: random.range(120, 230), phase: random.range(0, TAU),
  }));
  const sucked = random.list(9, (i) => ({ wait: i * 97, angle: random.range(0, TAU), size: random.range(0.07, 0.12) }));
  const spray = random.list(20, () => ({ angle: random.range(0, TAU), speed: random.range(1.1, 2.5), size: random.range(0.06, 0.14) }));
  const shapes = random.list(8, () => ({ cell: Math.floor(random.next() * DECOYS), tilt: random.range(-0.4, 0.4) }));
  let radius = null;
  let stain = null;

  return {
    drawStain(frame, { x, y, r }, t) {
      if (radius !== r) [radius, stain] = [r, splat(r)];
      const open = spring(t, 2.7, 7.5);
      const calm = calmDown(t);
      stain.draw(frame, { x, y, size: lerp(0.45, 1, open), open, age: calm - 260, time: calm });
      if (t >= FLIGHT) return;
      for (const drop of spray) {
        const p = t / FLIGHT;
        const away = r * (0.5 + drop.speed * easeOut(p, 2.2) * 0.75);
        const speed = r * drop.speed * (1 - p) * 0.05;
        frame.drop(x + Math.cos(drop.angle) * away, y + Math.sin(drop.angle) * away + r * 1.5 * p * p,
          Math.cos(drop.angle) * speed, Math.sin(drop.angle) * speed + r * 0.04 * p, r * drop.size * (1 - easeIn(p, 3)), player);
      }
    },

    /** 染みが縮み、指を引っ込める。p が 1 で玉と同じ大きさになる。 */
    drawShrinking(frame, { x, y, r }, p, time) {
      if (radius !== r) [radius, stain] = [r, splat(r)];
      stain.draw(frame, { x, y, size: lerp(1, 0.6, p), open: 1 - p, age: (RESTED - 260) * (1 - p), time: RESTED + time });
    },

    /** squeeze は、弾ける前に縮んだ割合。 */
    drawBall(frame, { x, y, r }, t, squeeze, unit) {
      const born = easeInOut(span(t, GATHER * 0.35, GATHER * 0.65));
      if (born <= 0) return;
      const step = Math.floor((t - GATHER) / MORPH);
      const beat = step >= 0 ? kick(t - GATHER - step * MORPH, 100) : 0;
      const size = r * born * (0.84 + 0.07 * beat) * lerp(1, 0.5, squeeze);
      frame.back.blob(x, y, size * 0.86, player);
      for (const boil of boils) {
        const angle = boil.angle + (t / 1000) * boil.speed;
        const away = size * (0.74 + 0.24 * Math.sin(t / boil.rate + boil.phase));
        frame.back.blob(x + Math.cos(angle) * away, y + Math.sin(angle) * away, size * boil.size, player);
      }
      if (!squeeze) {
        for (const drop of sucked) {
          const p = ((t + drop.wait * 9) % 870) / 870;
          const angle = drop.angle + Math.floor((t + drop.wait * 9) / 870) * 2.4 + p * 1.3;
          const away = r * lerp(1.75, 0.6, easeIn(p, 2));
          frame.drop(x + Math.cos(angle) * away, y + Math.sin(angle) * away, -Math.cos(angle) * r * 0.05 * p, -Math.sin(angle) * r * 0.05 * p, r * drop.size * clamp01(p * 5) * born, player);
        }
      }
      if (step < 0) return;
      const at = (i) => shapes[i % shapes.length];
      const since = t - GATHER - step * MORPH;
      const first = step === 0;
      const now = at(step);
      const before = first ? now : at(step - 1);
      const mix = first ? 1 : spring(since, 4.2, 14);
      const half = r * 1.12 * (first ? spring(since, 3.2, 9) : 1) * (1 + 0.07 * kick(since, 90));
      frame.front.shape(x, y, half, lerp(before.tilt, now.tilt, clamp01(mix)), before.cell, now.cell, mix, 0.1 * unit - 9 * unit * easeIn(squeeze, 2));
      frame.coat(x, y, half * 1.25 + 4 * unit, SHADOW_TONE);
    },
  };
}

/** onReady は、インクを描けるかどうかが変わったときに呼ぶ。 */
export function createWidgetInk(canvas, { onReady }) {
  const painter = createPainter(canvas, {
    onLost: () => onReady(false),
    onRestored: () => {
      library.refresh();
      onReady(true);
    },
  });
  const library = createLibrary(painter);
  const pools = new Map(); // 何人目か → { spot, pool, old, state, since }
  let unit = 1;

  const drawing = {
    isCalm: () => false,
    isSettled: (now) => [...pools.values()].every(({ state, since }) => state === 'stain' && now - since > LIVELY + SETTLE + SQUEEZE),
    draw(frame, now) {
      for (const [player, entry] of pools) {
        const { spot, pool, old, wasBall, state, since } = entry;
        frame.flat[player] = flatAt(entry, now);
        const t = now - since;
        if (state === 'ball') {
          const p = easeInOut(span(t, 0, GATHER));
          if (p < 1) pool.drawShrinking(frame, spot, p, t);
          pool.drawBall(frame, spot, t, 0, unit);
        } else if (t >= SQUEEZE) {
          pool.drawStain(frame, spot, t - SQUEEZE);
        } else if (wasBall !== null) {
          old.drawBall(frame, spot, wasBall + t, span(t, 0, SQUEEZE), unit);
        } else {
          old?.drawShrinking(frame, spot, easeIn(span(t, 0, SQUEEZE), 2), t);
        }
      }
    },
  };

  return {
    get isReady() {
      return painter.renderer !== null;
    },
    setWeapons(weapons) {
      library.setWeapons(weapons);
      library.refresh();
    },
    /**
     * players は [{ player, x, y, r, seed, spinning }]。seed が変わると弾けて、新しい染みになる。
     * still なら、動きを付けずに染みだけを出す。
     */
    show(players, { palette, still, width, height }) {
      if (!painter.renderer) return;
      if (!players.length) {
        pools.clear();
        painter.stop();
        return;
      }
      const now = performance.now();
      const rested = now - 60_000;
      const fresh = pools.size === 0; // 開いた直後は、弾けずに出しておく
      for (const player of [...pools.keys()]) if (!players.some((p) => p.player === player)) pools.delete(player);
      for (const { player, x, y, r, seed, spinning } of players) {
        const before = pools.get(player);
        const spot = { x, y, r };
        unit = r / 12.5;
        const state = spinning && !still ? 'ball' : 'stain';
        const flatFrom = before ? flatAt(before, now) : 0;
        if (before && before.state === state && before.seed === seed) {
          before.spot = spot;
        } else if (state === 'ball') {
          pools.set(player, { spot, seed, state, flatFrom, since: now, pool: before?.pool ?? createPool(player, seed) });
        } else {
          pools.set(player, {
            spot, seed, state, flatFrom, since: still || fresh ? rested : now, pool: createPool(player, seed),
            old: before?.pool, wasBall: before?.state === 'ball' ? now - before.since : null,
          });
        }
      }
      painter.start(drawing, castFor(palette, []), { width, height, unit });
    },
  };
}
