import { playerInk } from './overlay/palette.js';
import { connect, element, inkMask, weaponIcon } from './shared.js';

const slots = document.getElementById('slots');
let enabled = false;
let result = null; // 結果が出るまでは何も出さない。空の枠を配信に映さないため
let names = [];
let palette = 0; // 出ている結果の色の組。演出と同じ番号
let nextPalette = null; // 抽選中の色の組
let loading = null; // null: 抽選中でない / []: 全員 / [番号]: 引き直す人

function render() {
  slots.hidden = !enabled || !result;
  if (slots.hidden) return;
  slots.replaceChildren(...result.weapons.map((weapon, i) => {
    const spinning = loading && (loading.length === 0 || loading.includes(i));
    const splat = element('div', 'splat');
    inkMask(splat, i);
    const art = weaponIcon(weapon);
    art.className = 'art';
    const slot = element('div', spinning ? 'slot is-spinning' : 'slot', splat, art, element('div', 'player', names[i] || `Player ${i + 1}`));
    slot.style.setProperty('--ink-base', playerInk(nextPalette ?? palette, i).base);
    return slot;
  }));
}

connect('widget', {
  onMessage: ({ type, data }) => {
    if (type === 'display') enabled = data.widgetEnabled;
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
    }
    render();
  },
});
