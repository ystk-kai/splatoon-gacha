// 結果のカード（DOM）。文字は必ずここで出す。
// 何も動かなくても読める形を CSS の素の状態にしておき、動きはその上に重ねる。

import { element, imageUrl, inkMask, weaponIcon } from '../shared.js';
import { EXIT, TURN } from './timeline.js';

const TAG_LEFT = 0.66; // 名札の左端。ブキの絵の中心から左へ、絵の幅の何倍か（overlay.css の .player と同じ値）
const FALL = 'cubic-bezier(.55, 0, .85, .35)'; // 落ちてきて当たる
const SLIDE = 'cubic-bezier(.12, .9, .25, 1)'; // 勢いよく出て止まる
const POP = 'cubic-bezier(.2, 1.9, .45, 1)'; // 行き過ぎて戻る

function kitItem(kind, name, icons) {
  const id = icons[kind].get(name);
  const icon = element('img');
  icon.alt = '';
  if (id) icon.src = imageUrl(`${kind}/${id}.png`);
  return element('span', 'kit-item', ...(id ? [icon] : []), name);
}

export function buildCards(stage, { weapons, playerNames, inks, icons }) {
  const cards = weapons.map((weapon, i) => {
    const splat = element('div', 'splat');
    inkMask(splat, i);
    const art = weaponIcon(weapon);
    art.className = 'art';
    const card = element('article', 'card',
      splat,
      art,
      element('p', 'player', playerNames[i]),
      element('div', 'label',
        element('h2', 'weapon', weapon.name),
        element('p', 'kit', kitItem('sub', weapon.subWeapon, icons), kitItem('special', weapon.specialWeapon, icons))));
    card.querySelector('.weapon').dataset.text = weapon.name; // フチを描くための写し
    card.style.setProperty('--ink-base', inks[i].base);
    return card;
  });
  stage.replaceChildren(...cards);
  return cards;
}

/** 置き場所と文字の大きさを決める。名前の長さは組ごとに違うので、実際の幅を測って合わせる。 */
export function placeCards(stage, cards, layout) {
  stage.style.setProperty('--art', `${layout.slots[0].art}px`);
  stage.style.setProperty('--card-width', `${layout.cardWidth}px`);
  cards.forEach((card, i) => {
    card.style.left = `${layout.slots[i].x - layout.cardWidth / 2}px`;
    card.style.top = `${layout.slots[i].y - layout.slots[i].art / 2}px`;
  });
  const { size, cardWidth } = layout;
  const { art } = layout.slots[0];
  const widest = (group, selector) => Math.max(...group.map((card) => card.querySelector(selector).scrollWidth));
  /** group の全員を同じ大きさにそろえ、いちばん長いものが room に収まるまで縮める。 */
  const fit = (group, selector, name, most, least, room) => {
    const apply = (value) => group.forEach((card) => card.style.setProperty(name, `${value}px`));
    apply(most);
    const width = widest(group, selector);
    if (width > room) apply(Math.max(least, (most * room) / width));
  };
  stage.classList.add('is-measuring');
  fit(cards, '.weapon', '--name-size', size * 0.135, size * 0.075, cardWidth * 0.94);
  fit(cards, '.kit', '--kit-size', size * 0.047, size * 0.036, cardWidth * 0.94);
  for (const card of cards) {
    // 名札は左上から始まるので、使える幅がそこから右端までになる。長い名札ほど傾きを浅くして、ブキに被せない
    fit([card], '.player', '--player-size', size * 0.062, size * 0.036, cardWidth / 2 + art * TAG_LEFT);
    card.style.setProperty('--steep', Math.min(1, (art * 1.1) / widest([card], '.player')));
  }
  stage.classList.remove('is-measuring');
}

/**
 * plan の時刻どおりに動かす。すべての動きを始めに予約するので、途中でタイマーや描画が遅れてもずれない。
 * startedAt は performance.now() の値で、インクの時計とそろえるために使う。
 * 戻り値を呼ぶと、すべての動きを外して素の状態に戻す。
 */
export function animateCards(stage, cards, { plan, poseAt, shakeAt, layout, startedAt }) {
  const playing = [];
  const play = (node, keyframes, options) => {
    const animation = node.animate(keyframes, { fill: 'backwards', ...options });
    animation.startTime = startedAt;
    playing.push(animation);
  };
  for (const turn of plan.turns) {
    const steps = 24;
    const duration = TURN.name + TURN.nameFall + 240;
    play(stage, Array.from({ length: steps + 1 }, (_, step) => {
      const { x, y } = step === steps ? { x: 0, y: 0 } : shakeAt(turn.pop + (duration * step) / steps);
      return { transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)` };
    }), { delay: turn.pop, duration, fill: 'none' });
  }
  cards.forEach((card, i) => {
    const turn = plan.turns[i];
    const find = (name) => card.querySelector(name);
    play(find('.splat'), [{ transform: 'scale(0) rotate(-30deg)' }, { transform: 'none' }], { delay: turn.pop - 60, duration: 420, easing: POP });
    play(find('.art'), [{ transform: 'scale(.3) rotate(-24deg)', opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none' }], { delay: turn.pop, duration: 380, easing: POP });
    play(find('.player'), [
      { transform: 'rotate(calc(var(--lean) - 16deg)) scale(1.9)', opacity: 0, easing: FALL },
      { opacity: 1, offset: 0.2 },
      { transform: 'rotate(var(--lean)) scale(.9)', offset: 0.55 },
      { transform: 'rotate(var(--lean)) scale(1)' },
    ], { delay: turn.tag, duration: 260 });
    play(find('.weapon'), [
      { transform: 'rotate(calc(var(--tilt) - 8deg)) scale(1.85)', opacity: 0, easing: FALL },
      { opacity: 1, offset: 0.14 }, // 薄いまま落とすと、当たった重さが出ない
      { transform: 'rotate(var(--tilt)) scale(1, .86)', offset: 0.5 },
      { transform: 'rotate(var(--tilt)) scale(1.04, 1.05)', offset: 0.72 },
      { transform: 'rotate(var(--tilt))' },
    ], { delay: turn.name, duration: TURN.nameFall * 2 });
    play(find('.kit'), [
      { transform: 'rotate(var(--tilt)) translateY(-60%) scaleX(.5)', opacity: 0 },
      { opacity: 1, offset: 0.3 },
      { transform: 'rotate(var(--tilt))' },
    ], { delay: turn.kit, duration: TURN.kitSlide, easing: SLIDE });

    // 退場の道筋はインクと同じ式から取る
    const { slots } = layout;
    const from = plan.exit + i * EXIT.stagger;
    const length = EXIT.lift + EXIT.pull;
    const steps = 14;
    play(card, Array.from({ length: steps + 1 }, (_, step) => {
      const pose = poseAt(i, from + (length * step) / steps);
      return {
        transform: `translate(${pose.x - slots[i].x}px, ${pose.y - slots[i].y}px) rotate(${pose.spin}rad) scale(${pose.scale})`,
        opacity: step === steps ? 0 : 1,
      };
    }), { delay: from, duration: length, fill: 'forwards' });
  });
  return () => playing.forEach((animation) => animation.cancel());
}
