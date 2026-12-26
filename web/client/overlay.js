// OBS のオーバーレイの入口。通知を受けて、演出を始める・差し替える・止める。

import { connect } from './shared.js';
import { createLibrary } from './overlay/ink/library.js';
import { createPainter } from './overlay/ink/painter.js';
import { createShow } from './overlay/show.js';

const stage = document.getElementById('stage');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const icons = { sub: new Map(), special: new Map() };
const painter = createPainter(document.getElementById('ink'), {
  onLost: () => show?.dropInk(),
  onRestored: () => library.refresh(),
});
const library = createLibrary(painter);

let display = { overlayEnabled: true, skipAnimation: false, playerCount: 1 };
let show = null; // 進行中の演出。同時に 1 つだけ

function stop() {
  show?.stop();
  show = null;
}

function begin({ gachaId, palette }, players, still) {
  stop();
  show = createShow({
    stage, painter, library, icons, gachaId, palette, players, still,
    onEnd(shown) {
      stop();
      library.refresh();
      // 溜めだけで片付けたときに知らせると、サーバーがまだ回している抽選を終わったことにしてしまう
      if (shown) socket.send({ type: 'overlay-animation-completed', data: { gachaId } });
    },
  });
}

function onStarted(data) {
  stop();
  if (!display.overlayEnabled || display.skipAnimation || reducedMotion.matches) return;
  const { isReGacha, selectedPlayerIndices } = data;
  begin(data, selectedPlayerIndices, false);
  show.charge(isReGacha ? selectedPlayerIndices.length : display.playerCount);
}

function onResult(data) {
  if (!display.overlayEnabled) return;
  const still = data.overlayConfig.skipAnimation || reducedMotion.matches;
  if (still || show?.gachaId !== data.gachaId) begin(data, data.players, still);
  show.reveal(data);
}

const socket = connect('overlay', {
  onMessage: ({ type, data }) => {
    if (type === 'display') {
      display = data;
      if (!display.overlayEnabled) stop();
    } else if (type === 'gacha-started') onStarted(data);
    else if (type === 'gacha-result') onResult(data);
    else if (type === 'gacha-state-reset' || type === 'gacha-failed') stop();
  },
});
addEventListener('resize', () => show?.resize());

// ブキの一覧とフォントは、最初の抽選より前に用意しておく。無くても結果は出る。
document.fonts.load('16px Splatoon', 'aア亜').catch(() => {});
fetch('/api/weapons')
  .then((response) => response.json())
  .then(({ weapons, subWeapons, specialWeapons }) => {
    for (const { id, name } of subWeapons) icons.sub.set(name, id);
    for (const { id, name } of specialWeapons) icons.special.set(name, id);
    library.setWeapons(weapons);
  })
  .catch(() => {})
  .finally(() => library.refresh());
