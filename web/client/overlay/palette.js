// 演出で使うインクの色。1 色につき、地・影・光の 3 段を持つ。
// 影を黒、光を白で作ると絵具がくすむので、色相を少しずらした値を選んである。

export const INKS = {
  tangerine: { base: '#ff6a13', deep: '#bf2405', bright: '#ffb347' },
  lemon: { base: '#ffd60f', deep: '#de8500', bright: '#fff490' },
  lime: { base: '#a4ea14', deep: '#4a9f00', bright: '#e6ff74' },
  mint: { base: '#1ed98a', deep: '#00825f', bright: '#9dffd4' },
  cyan: { base: '#10c2ee', deep: '#0063b0', bright: '#9af1ff' },
  ultramarine: { base: '#3c47ff', deep: '#19159a', bright: '#90a8ff' },
  violet: { base: '#8b36ff', deep: '#470fa8', bright: '#cfa4ff' },
  magenta: { base: '#ff2f96', deep: '#ac075f', bright: '#ffa1d2' },
};

/** 正体の分からない影のインク。どの色の上でも形が読める暗さにする。 */
const SHADOW_INK = { base: '#1d1730', deep: '#0b0814', bright: '#6d5fa3' };

// 一緒に使う組。先頭の 2 色がいちばん強く対立する。隣り合うカードの色が似ない並びにしてある。
const CASTS = [
  ['tangerine', 'ultramarine', 'lime', 'magenta'],
  ['lemon', 'violet', 'mint', 'tangerine'],
  ['magenta', 'mint', 'ultramarine', 'lemon'],
  ['lime', 'violet', 'tangerine', 'cyan'],
  ['cyan', 'tangerine', 'magenta', 'lime'],
  ['ultramarine', 'lemon', 'magenta', 'mint'],
];

/** 何人目かの色。palette はサーバーが配る組の番号で、オーバーレイとウィジェットが同じ値を使う。 */
export const playerInk = (palette, player) => INKS[CASTS[palette % CASTS.length][player]];

/** 演出に出る人の色を先頭から並べ、残りの色を後ろに続ける。players が空なら全員。 */
export function castFor(palette, players) {
  const rest = [0, 1, 2, 3].filter((player) => !players.includes(player));
  return [...players, ...rest].map((player) => playerInk(palette, player));
}

/** '#rrggbb' を、シェーダーへ渡す 0〜1 の 3 つの数にする。 */
export const toRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

const toTone = (base, deep, bright) => new Float32Array([...base, ...deep, ...bright]);

export const SHADOW_TONE = toTone(toRgb(SHADOW_INK.base), toRgb(SHADOW_INK.deep), toRgb(SHADOW_INK.bright));

/** ブキを包む膜の色。溜めのときと同じ影のインクに、溜まりの色がつやとして映る。 */
export const coatTone = (ink) => toTone(toRgb(SHADOW_INK.base), toRgb(SHADOW_INK.deep), toRgb(ink.base));
