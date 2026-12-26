import { playerInk } from './overlay/palette.js';
import { connect, element, inkMask, weaponIcon } from './shared.js';
import { createWidgetInk } from './widget-ink.js';

const slots = document.getElementById('slots');
const canvas = document.getElementById('ink');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let display = { widgetEnabled: false, skipAnimation: false };
let result = null; // ブキが決まるまでは何も出さない。空の枠を配信に映さないため
let names = [];
let palette = 0; // 出ているブキの色の組。演出と同じ番号
let nextPalette = null; // 抽選中の色の組
let loading = null; // null: 抽選中でない / []: 全員 / [番号]: 引き直す人
let shown = []; // 前に出したブキの ID。変わった人の絵だけを弾ませる

const ink = createWidgetInk(canvas, { onReady: () => render() });

function render() {
  const visible = display.widgetEnabled && result !== null;
  slots.hidden = !visible;
  const colors = nextPalette ?? palette;
  const first = shown.length === 0;
  const spots = [];
  document.body.classList.toggle('is-inked', ink.isReady);
  slots.replaceChildren(...(visible ? result.weapons : []).flatMap((weapon, i) => {
    if (!weapon) return [];
    const spinning = loading !== null && (loading.length === 0 || loading.includes(i));
    const splat = element('div', 'splat');
    inkMask(splat, i);
    const art = weaponIcon(weapon);
    art.className = 'art';
    const slot = element('div', 'slot', splat, art, element('div', 'player', names[i] || `Player ${i + 1}`));
    slot.classList.toggle('is-spinning', spinning);
    slot.classList.toggle('is-new', !first && !spinning && shown[i] !== weapon.id);
    slot.style.setProperty('--ink-base', playerInk(colors, i).base);
    spots.push({ player: i, art, spinning, seed: `${weapon.id}/${i}` });
    return slot;
  }));
  // 抽選中の人は、同じブキがまた出ても弾ませる
  shown = visible ? result.weapons.map((weapon, i) => (weapon && !spots.find((spot) => spot.player === i).spinning ? weapon.id : null)) : [];

  const area = canvas.getBoundingClientRect();
  ink.show(spots.map(({ player, art, spinning, seed }) => {
    const box = art.getBoundingClientRect(); // 飛び出す動きの途中でも、中心は動かない。大きさは変わるので使わない
    return { player, seed, spinning, x: box.left + box.width / 2 - area.left, y: box.top + box.height / 2 - area.top, r: art.offsetWidth * 0.45 };
  }), { palette: colors, still: display.skipAnimation || reducedMotion.matches, width: area.width, height: area.height });
}

connect('widget', {
  onMessage: ({ type, data }) => {
    if (type === 'display') display = data;
    else if (type === 'gacha-started') {
      loading = data.selectedPlayerIndices;
      nextPalette = data.palette;
    } else if (type === 'gacha-failed') {
      loading = null;
      nextPalette = null;
    } else if (type === 'widget-update') {
      ({ result, playerNames: names, palette } = data);
      loading = null;
      nextPalette = null;
    } else if (type === 'gacha-state-reset') {
      result = null;
      loading = null;
      nextPalette = null;
    } else return;
    render();
  },
});
addEventListener('resize', render);
// 影に使うブキの一覧。無くても、影が丸い滴になるだけ
fetch('/api/weapons').then((response) => response.json()).then(({ weapons }) => ink.setWeapons(weapons)).catch(() => {});
