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
 * count 本を抽選する。武器種ごとの本数の差（シューターが多い）で結果が偏らないよう、
 * 武器種を先に選び、その中から武器を選ぶ。重複なしでは武器種もできるだけ散らす。
 */
function draw(pool, count, { allowDuplicates = false, randomInt = secureInt } = {}) {
  if (pool.length === 0) throw new DrawError('empty_pool', '対象の武器がありません');
  if (!allowDuplicates && pool.length < count) {
    throw new DrawError('not_enough_weapons', `対象の武器が ${pool.length} 種で、${count} 人分に足りません`);
  }

  const groups = new Map();
  for (const weapon of pool) {
    if (!groups.has(weapon.type)) groups.set(weapon.type, []);
    groups.get(weapon.type).push(weapon);
  }

  if (allowDuplicates) {
    const types = [...groups.values()];
    return Array.from({ length: count }, () => {
      const group = types[randomInt(types.length)];
      return group[randomInt(group.length)];
    });
  }

  const remaining = [...groups.values()].map((group) => shuffle(group, randomInt));
  const result = [];
  while (result.length < count) {
    for (const group of shuffle(remaining.filter((g) => g.length > 0), randomInt)) {
      result.push(group.pop());
      if (result.length === count) break;
    }
  }
  return result;
}

module.exports = { MODES, DrawError, selectPool, draw };
