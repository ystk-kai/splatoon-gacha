import { connect, element, imageUrl, weaponIcon } from './shared.js';

const INK_COUNT = 20;
const INK_COLORS = ['#ffd500', '#2f6bff', '#ff7a1a', '#9b3dff', '#25d366', '#ff3fa4', '#00c8e0', '#a4e600'];
const stage = document.getElementById('stage');
const ink = document.getElementById('ink');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let enabled = true;
let run = 0; // 新しい結果や非表示で、進行中の演出を無効にする番号
let hideTimer = null;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const pick = (items) => items[Math.floor(Math.random() * items.length)];

function splash(size, duration, x, y) {
  const drop = element('div', 'splash');
  const mask = `url("${imageUrl(`ink_${String(1 + Math.floor(Math.random() * 12)).padStart(3, '0')}.svg`)}")`;
  Object.assign(drop.style, {
    width: `${size}vmin`, height: `${size}vmin`, left: `${x}vw`, top: `${y}vh`,
    backgroundColor: pick(INK_COLORS), animationDuration: `${duration}ms`,
    webkitMaskImage: mask, maskImage: mask,
  });
  drop.addEventListener('animationend', () => drop.remove());
  ink.append(drop);
}

async function playInk(id) {
  for (let i = 0; i < INK_COUNT; i++) {
    if (id !== run) return;
    splash(16 + i * 1.2, Math.max(300, 800 - i * 28), 30 + Math.random() * 40, 30 + Math.random() * 40);
    await wait(Math.max(50, 480 - i * 40));
  }
  if (id !== run) return;
  splash(100, 1200, 50, 50);
  await wait(700);
}

function clear() {
  run++;
  clearTimeout(hideTimer);
  stage.classList.remove('is-visible');
  ink.replaceChildren();
}

async function show({ gachaId, result, playerNames, overlayConfig }) {
  clear();
  if (!enabled) return;
  const id = run;
  if (!overlayConfig.skipAnimation && !reducedMotion.matches) await playInk(id);
  if (id !== run) return;

  stage.dataset.count = result.weapons.length;
  stage.replaceChildren(...result.weapons.map((weapon, i) => {
    const card = element('article', 'card',
      element('p', 'player', playerNames[i]),
      weaponIcon(weapon),
      element('h2', 'weapon', weapon.name),
      element('p', 'kit', `${weapon.subWeapon} / ${weapon.specialWeapon}`));
    card.style.animationDelay = `${i * 150}ms`;
    return card;
  }));
  stage.classList.add('is-visible');
  hideTimer = setTimeout(() => {
    stage.classList.remove('is-visible');
    socket.send({ type: 'overlay-animation-completed', data: { gachaId } });
  }, 4000 + result.weapons.length * 400);
}

const socket = connect('overlay', {
  onMessage: ({ type, data }) => {
    if (type === 'display') {
      enabled = data.overlayEnabled;
      if (!enabled) clear();
    } else if (type === 'gacha-result') show(data);
    else if (type === 'gacha-state-reset' || type === 'gacha-failed') clear();
  },
});
