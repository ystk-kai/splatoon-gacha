// 1 回分の演出の進行役。抽選開始（溜め）→ 結果（破裂・見せ場・静止・退場）→ 完了の知らせ。
//
// 進行と完了は setTimeout と、始めに予約した DOM の動きだけで成り立たせる。
// ソースが非表示の間は requestAnimationFrame が止まるので、インクの描画には頼らない。

import { animateCards, buildCards, placeCards } from './cards.js';
import { DECOYS, resultShape } from './ink/library.js';
import { createLayout } from './layout.js';
import { createRandom, span } from './motion.js';
import { castFor } from './palette.js';
import { createBurst } from './scenes/burst.js';
import { createCharge } from './scenes/charge.js';
import { createExit } from './scenes/exit.js';
import { createReveal } from './scenes/reveal.js';
import { CHARGE, planReveal, stillDuration } from './timeline.js';

/**
 * still が真なら、溜めも動きも付けずに結果だけを出す。
 * palette と players（引き直す人の番号。空なら全員）で、人ごとのインクの色が決まる。
 * onEnd は終わったときに 1 度だけ呼ぶ。引数は、結果を出し終えたかどうか。
 */
export function createShow({ stage, painter, library, icons, gachaId, palette, players, still, onEnd }) {
  // 場面ごとに乱数を分ける。途中で画面の大きさが変わって組み直しても、同じ絵が続く
  const seeded = (part) => createRandom(`${gachaId}/${part}`);
  const inks = castFor(palette, players);
  const mixer = seeded('decoys');
  const decoys = Array.from({ length: DECOYS }, (_, cell) => ({ cell, order: mixer.next() })).sort((a, b) => a.order - b.order).map(({ cell }) => cell);
  const timers = [];
  const ready = new Set(); // 絵を GPU に渡し終えた、結果のブキの番号
  const scenes = {};
  let chargedAt = 0;
  let revealedAt = 0;
  let count = 1;
  let weapons = null;
  let plan = null;
  let layout = null;
  let cards = [];
  let inked = false;
  let settle = () => {};

  // 途中のタイマーをつなげて使うと、非表示が長いときに間隔を 1 分まで延ばされる。必ず通知を受けたその場で予約する。
  const after = (ms, action) => timers.push(setTimeout(action, ms));

  /** いまの画面の大きさに合わせて、場面を組み立てる。 */
  function compose() {
    layout = createLayout(count, innerWidth, innerHeight);
    if (still) return;
    const colors = Math.max(2, count); // 1 人でも、対立する 2 色で塗り合う
    scenes.charge = createCharge({ random: seeded('charge'), layout, colors, shapes: decoys });
    if (!plan) return;
    scenes.burst = createBurst({ random: seeded('burst'), layout, colors, start: plan.burst });
    scenes.exit = createExit({ random: seeded('exit'), layout, plan });
    scenes.reveal = createReveal({
      random: seeded('reveal'), layout, plan, cast: inks, weapons, shapes: decoys,
      resultShapes: weapons.map((_, i) => resultShape(i)),
      isReady: (i) => ready.has(i),
      poseAt: scenes.exit.poseAt,
    });
  }

  function animate() {
    settle();
    settle = animateCards(stage, cards, { plan, poseAt: scenes.exit.poseAt, shakeAt: scenes.reveal.shakeAt, layout, startedAt: revealedAt });
  }

  const drawing = {
    isCalm(now) {
      const T = now - revealedAt;
      return plan !== null && T > plan.read + 700 && T < plan.exit - 60;
    },
    draw(frame, now) {
      const t = now - chargedAt;
      if (!plan) {
        scenes.charge.draw(frame, t, 0, span(t, CHARGE.giveUp, CHARGE.fizzle));
        return;
      }
      const T = now - revealedAt;
      if (T < plan.burst) {
        scenes.charge.draw(frame, t, span(T, 0, plan.burst - 45));
        return;
      }
      scenes.burst.draw(frame, T);
      scenes.reveal.draw(frame, T, now);
      scenes.exit.draw(frame, T);
    },
  };

  function startInk() {
    inked = painter.start(drawing, inks, layout);
    stage.classList.toggle('is-inked', inked);
  }

  return {
    gachaId,

    /** 溜めを始める。結果が来ないまま時間が過ぎたら、自分で片付ける。 */
    charge(playerCount) {
      count = playerCount;
      chargedAt = performance.now();
      compose();
      startInk();
      if (!inked) return;
      document.body.classList.add('is-tense');
      after(CHARGE.giveUp, () => document.body.classList.remove('is-tense'));
      after(CHARGE.giveUp + CHARGE.fizzle, () => onEnd(false));
    },

    reveal({ result, playerNames }) {
      timers.splice(0).forEach(clearTimeout);
      weapons = result.weapons;
      count = weapons.length;
      revealedAt = performance.now();
      chargedAt ||= revealedAt - CHARGE.gather; // 溜めを受け取っていなくても、できたばかりの玉が縮んで破裂する形で始められる
      if (!still) plan = planReveal(count, painter.renderer !== null);
      compose();
      cards = buildCards(stage, { weapons, playerNames, inks, icons });
      placeCards(stage, cards, layout);
      stage.classList.add('is-visible');
      if (still) {
        after(stillDuration(count), () => onEnd(true));
        return;
      }
      startInk();
      library.prepare(weapons, (i) => {
        ready.add(i);
        cards[i].classList.add('is-painted'); // ここから、ブキの絵はインクの側で描く
      });
      animate();
      document.body.classList.add('is-tense');
      after(plan.exit, () => document.body.classList.remove('is-tense'));
      after(plan.end, () => onEnd(true));
    },

    /** 画面の大きさが変わった。時刻はそのまま、置き場所だけを組み直す。 */
    resize() {
      compose();
      if (inked) painter.setLayout(layout);
      if (cards.length) placeCards(stage, cards, layout);
      if (plan) animate();
    },

    /** インクが描けなくなった。DOM の絵に切り替えて、そのまま続ける。 */
    dropInk() {
      inked = false;
      stage.classList.remove('is-inked');
    },

    stop() {
      timers.splice(0).forEach(clearTimeout);
      settle();
      painter.stop();
      stage.classList.remove('is-visible', 'is-inked');
      document.body.classList.remove('is-tense');
      stage.replaceChildren();
    },
  };
}
