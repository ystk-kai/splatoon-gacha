// 武器データの唯一の読み口。名前・ID の対応表はすべて weapons.json に置き、コードには書かない。

const TABLES = { sub: 'subWeapons', special: 'specialWeapons', 'weapon-type': 'types' };

function unique(items, key, label) {
  const seen = new Set();
  for (const item of items) {
    if (!item[key]) throw new Error(`${label} の ${key} が空です: ${JSON.stringify(item)}`);
    if (seen.has(item[key])) throw new Error(`${label} の ${key} が重複しています: ${item[key]}`);
    seen.add(item[key]);
  }
  return seen;
}

function createCatalog(data) {
  const typeIds = unique(data.types, 'id', '武器種');
  unique(data.subWeapons, 'id', 'サブ');
  unique(data.specialWeapons, 'id', 'スペシャル');
  const subNames = unique(data.subWeapons, 'name', 'サブ');
  const specialNames = unique(data.specialWeapons, 'name', 'スペシャル');
  const unlockIds = unique(data.unlocks, 'id', '入手条件');
  unique(data.weapons, 'id', '武器');
  unique(data.weapons, 'name', '武器');
  for (const weapon of data.weapons) {
    if (!typeIds.has(weapon.type)) throw new Error(`${weapon.name}: 不明な武器種 ${weapon.type}`);
    if (!subNames.has(weapon.subWeapon)) throw new Error(`${weapon.name}: 不明なサブ ${weapon.subWeapon}`);
    if (weapon.unlock && !unlockIds.has(weapon.unlock)) throw new Error(`${weapon.name}: 不明な入手条件 ${weapon.unlock}`);
    if (!specialNames.has(weapon.specialWeapon)) throw new Error(`${weapon.name}: 不明なスペシャル ${weapon.specialWeapon}`);
  }

  return {
    data,
    weapons: data.weapons,
    /** 絞り込みの ID を weapons の値に直す。知らない ID は null。 */
    resolveFilter(mode, id) {
      const entry = data[TABLES[mode]]?.find((item) => item.id === id);
      if (!entry) return null;
      return mode === 'weapon-type' ? entry.id : entry.name;
    },
  };
}

module.exports = { createCatalog };
