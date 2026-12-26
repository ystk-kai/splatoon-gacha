// 抽選の規則。状態も通信も持たない純粋な関数だけを置く。

const crypto = require('crypto');

const MODES = ['weapon', 'sub', 'special', 'weapon-type'];
const MODE_KEYS = { sub: 'subWeapon', special: 'specialWeapon', 'weapon-type': 'type' };

class DrawError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const secureInt = (max) => crypto.randomInt(max);

function shuffle(items, randomInt) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * 条件に合う武器を絞り込む。filter は ID（sub: splat_bomb など）で受け取る。
 * weaponIds は対象武器の手動選択。null なら全武器を対象にする。
 * excludedUnlocks は、持っていない人がいるので出さない入手条件（weapons.json の unlocks の ID）。
 */
function selectPool(catalog, { mode = 'weapon', filter = null, weaponIds = null, excludedUnlocks = [] }) {
  if (!MODES.includes(mode)) throw new DrawError('invalid_mode', `不明なガチャモードです: ${mode}`);
  let pool = catalog.weapons;
  if (mode !== 'weapon') {
    const value = catalog.resolveFilter(mode, filter);
    if (!value) throw new DrawError('invalid_filter', `不明な絞り込み条件です: ${filter}`);
    pool = pool.filter((weapon) => weapon[MODE_KEYS[mode]] === value);
  }
  if (Array.isArray(weaponIds)) {
    const allowed = new Set(weaponIds);
    pool = pool.filter((weapon) => allowed.has(weapon.id));
  }
  return pool.filter((weapon) => !excludedUnlocks.includes(weapon.unlock));
}

/**
 * count 本を、ブキ種が重ならないように取る。ブキ種が人数より少ないときだけ重なる。
 * ブキ種ごとに固めて並べ、等間隔に取る。間隔（全ブキなら 4 人で 43.5）より少ないブキ種からは
 * 2 本以上出ず、始点の全通りを足すとどのブキも同じ回数だけ選ばれる。
 * 間隔以上に多いブキ種があると 2 本出てしまうので、そこからは先に 1 本だけ取って除く。
 */
function drawScattered(pool, count, randomInt) {
  const byType = new Map();
  for (const weapon of shuffle(pool, randomInt)) {
    if (!byType.has(weapon.type)) byType.set(weapon.type, []);
    byType.get(weapon.type).push(weapon);
  }
  let groups = shuffle([...byType.values()], randomInt);
  let total = pool.length;
  const drawn = [];
  while (drawn.length < count && groups.length > 0) {
    const large = groups.find((group) => group.length * (count - drawn.length) > total);
    if (!large) break;
    drawn.push(large[0]);
    groups = groups.filter((group) => group !== large);
    total -= large.length;
  }
  const rest = count - drawn.length;
  if (rest === 0) return drawn;
  if (groups.length === 0) {
    const left = pool.filter((weapon) => !drawn.includes(weapon));
    return [...drawn, ...drawScattered(left, rest, randomInt)];
  }
  const line = groups.flat();
  const start = randomInt(line.length);
  return [...drawn, ...Array.from({ length: rest }, (_, i) => line[Math.floor((start + i * line.length) / rest)])];
}

/**
 * count 本を抽選する。どのブキも同じ確率で出る。
 * allowSameType が false なら、ブキ種もできるだけ重ねない。
 * allowDuplicates は 1 本ずつ別々に引くので、ブキ種も重なりうる。
 */
function draw(pool, count, { allowDuplicates = false, allowSameType = false, randomInt = secureInt } = {}) {
  if (pool.length === 0) throw new DrawError('empty_pool', '対象の武器がありません');
  if (allowDuplicates) return Array.from({ length: count }, () => pool[randomInt(pool.length)]);
  if (pool.length < count) {
    throw new DrawError('not_enough_weapons', `対象の武器が ${pool.length} 種で、${count} 人分に足りません`);
  }
  if (allowSameType) return shuffle(pool, randomInt).slice(0, count);
  return shuffle(drawScattered(pool, count, randomInt), randomInt);
}

module.exports = { MODES, DrawError, selectPool, draw };
