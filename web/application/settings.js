// 配信者の設定。サーバーが正本を持ち、ファイルへ保存する。画面や外部ツールは変更を頼むだけにする。

const { MODES } = require('../domain/draw');

const MAX_NAME_LENGTH = 20;

const DEFAULTS = {
  playerCount: 1,
  playerNames: ['', '', '', ''],
  gachaPlayers: [true, true, true, true], // false の人は、回してもブキを変えない
  gachaMode: 'weapon',
  filters: { sub: 'splat_bomb', special: 'trizooka', 'weapon-type': 'shooter' },
  selectedWeapons: null, // null は「全武器」。武器が増えても自動で対象に入る
  excludedUnlocks: [], // 抽選から省く入手条件。selectedWeapons とは別に持ち、選び直しても残す
  allowDuplicates: false,
  allowSameType: false, // 同じブキ種を 2 人まで出してよいか
  overlayEnabled: true,
  widgetEnabled: true,
  skipAnimation: false,
  viewerEnabled: false,
  allowedGachaModes: [],
};

class SettingsError extends Error {}

const isBoolean = (value) => typeof value === 'boolean';

function createSettings({ catalog, store }) {
  const unlockIds = catalog.data.unlocks.map((unlock) => unlock.id);
  const validators = {
    playerCount: (v) => Number.isInteger(v) && v >= 1 && v <= 4,
    playerNames: (v) => Array.isArray(v) && v.length <= 4 && v.every((n) => typeof n === 'string'),
    gachaPlayers: (v) => Array.isArray(v) && v.length === 4 && v.every(isBoolean),
    gachaMode: (v) => MODES.includes(v),
    filters: (v) =>
      v && typeof v === 'object' && !Array.isArray(v) &&
      Object.entries(v).every(([mode, id]) => mode in DEFAULTS.filters && catalog.resolveFilter(mode, id)),
    selectedWeapons: (v) => v === null || (Array.isArray(v) && v.every((id) => typeof id === 'string')),
    excludedUnlocks: (v) => Array.isArray(v) && v.every((id) => unlockIds.includes(id)),
    allowDuplicates: isBoolean,
    allowSameType: isBoolean,
    overlayEnabled: isBoolean,
    widgetEnabled: isBoolean,
    skipAnimation: isBoolean,
    viewerEnabled: isBoolean,
    allowedGachaModes: (v) => Array.isArray(v) && v.every((mode) => MODES.includes(mode)),
  };
  const weaponIds = new Set(catalog.weapons.map((w) => w.id));

  const normalize = {
    playerNames: (v) => Array.from({ length: 4 }, (_, i) => [...(v[i] || '')].slice(0, MAX_NAME_LENGTH).join('')),
    filters: (v, before) => ({ ...before, ...v }),
    selectedWeapons: (v) => {
      if (v === null) return null;
      const ids = [...new Set(v)].filter((id) => weaponIds.has(id));
      return ids.length === weaponIds.size ? null : ids;
    },
    excludedUnlocks: (v) => unlockIds.filter((id) => v.includes(id)),
    allowedGachaModes: (v) => MODES.filter((mode) => v.includes(mode)),
  };

  let current = structuredClone(DEFAULTS);

  function merge(patch) {
    const next = { ...current };
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(validators, key)) throw new SettingsError(`不明な設定です: ${key}`);
      if (!validators[key](value)) throw new SettingsError(`設定の値が正しくありません: ${key}`);
      next[key] = normalize[key] ? normalize[key](value, current[key]) : value;
    }
    return next;
  }

  // 保存ファイルは項目ごとに読む。1 つ壊れていても、ほかの設定は残す。
  for (const [key, value] of Object.entries(store.load() || {})) {
    try {
      current = merge({ [key]: value });
    } catch (error) {
      console.warn(`保存済みの設定を読み飛ばしました: ${error.message}`);
    }
  }

  return {
    get: () => current,
    update(patch) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new SettingsError('設定の形が正しくありません');
      current = merge(patch);
      store.save(current);
      return current;
    },
  };
}

module.exports = { createSettings, SettingsError, DEFAULTS, MAX_NAME_LENGTH };
