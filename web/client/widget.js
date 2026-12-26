import { INKS } from './overlay/palette.js';
import { connect, element, inkMask, weaponIcon } from './shared.js';

// 出し続ける表示なので、何人目かで色を固定する
const COLORS = [INKS.tangerine, INKS.cyan, INKS.magenta, INKS.lime];

const slots = document.getElementById('slots');
let enabled = false;
let result = null; // 結果が出るまでは何も出さない。空の枠を配信に映さないため
let names = [];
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
    slot.style.setProperty('--ink-base', COLORS[i % COLORS.length].base);
    return slot;
  }));
}

connect('widget', {
  onMessage: ({ type, data }) => {
    if (type === 'display') enabled = data.widgetEnabled;
    else if (type === 'gacha-started') loading = data.selectedPlayerIndices;
    else if (type === 'gacha-failed') loading = null;
    else if (type === 'widget-update') {
      ({ result, playerNames: names } = data);
      loading = null;
    } else if (type === 'gacha-state-reset') {
      result = null;
      loading = null;
    }
    render();
  },
});
