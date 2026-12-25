import { connect, element, weaponIcon } from './shared.js';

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
    const picture = spinning ? element('div', 'spinner') : weaponIcon(weapon);
    return element('div', 'slot', element('div', 'picture', picture), element('div', 'player', names[i] || `Player ${i + 1}`));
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
