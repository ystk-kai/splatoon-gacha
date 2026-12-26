const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createCatalog } = require('../domain/weapon-catalog');
const { draw, selectPool, DrawError } = require('../domain/draw');
const data = require('../data/weapons.json');

const catalog = createCatalog(data);

test('武器データは 174 種で、対応表と画像がそろっている', () => {
  assert.equal(data.weapons.length, 174);
  const images = path.join(__dirname, '../public/images');
  for (const [folder, items] of [['weapons', data.weapons], ['sub', data.subWeapons], ['special', data.specialWeapons], ['weapon-types', data.types]]) {
    for (const { id } of items) assert.ok(fs.existsSync(path.join(images, folder, `${id}.png`)), `${folder}/${id}`);
  }
  for (const { nameEn } of data.weapons) assert.doesNotMatch(nameEn, /[ぁ-んァ-ヶ一-龠]/);
});

test('照合で見つけた誤りが戻っていない', () => {
  const byId = Object.fromEntries(data.weapons.map((w) => [w.id, w]));
  assert.equal(byId.order_brella_replica.name, 'オーダーシェルター レプリカ');
  assert.equal(byId.order_brella_replica.nameEn, 'Order Brella Replica');
  const { subWeapon, specialWeapon } = byId.plastic_bottle_shot_replica;
  assert.deepEqual([subWeapon, specialWeapon], ['スプラッシュボム', 'トリプルトルネード']);
});

test('不明なサブを持つデータは読み込めない', () => {
  const broken = { ...data, weapons: [{ ...data.weapons[0], subWeapon: 'なぞボム' }] };
  assert.throws(() => createCatalog(broken), /不明なサブ/);
});

test('どの絞り込みにも武器があり、条件に合うものだけを返す', () => {
  for (const [mode, table, key] of [['sub', 'subWeapons', 'subWeapon'], ['special', 'specialWeapons', 'specialWeapon'], ['weapon-type', 'types', 'type']]) {
    for (const item of data[table]) {
      const pool = selectPool(catalog, { mode, filter: item.id });
      assert.ok(pool.length > 0, item.id);
      assert.ok(pool.every((w) => w[key] === (mode === 'weapon-type' ? item.id : item.name)));
    }
  }
  assert.throws(() => selectPool(catalog, { mode: 'sub', filter: 'nope' }), DrawError);
  assert.equal(selectPool(catalog, { weaponIds: [] }).length, 0);
});

test('重複なしでは同じ武器が出ず、足りないときは引かない', () => {
  for (let i = 0; i < 300; i++) assert.equal(new Set(draw(data.weapons, 4).map((w) => w.id)).size, 4);
  assert.throws(() => draw(data.weapons.slice(0, 2), 3), { code: 'not_enough_weapons' });
  assert.equal(draw(data.weapons.slice(0, 1), 4, { allowDuplicates: true }).length, 4);
});

test('対象がちょうど人数分でも、並びは毎回同じにならない', () => {
  const orders = new Set();
  for (let i = 0; i < 100; i++) orders.add(draw(data.weapons.slice(0, 4), 4).map((w) => w.id).join());
  assert.ok(orders.size > 5);
});

test('1 人分の抽選では武器種が均等に出る', () => {
  for (const allowDuplicates of [false, true]) {
    const counts = {};
    const n = 11000;
    for (let i = 0; i < n; i++) {
      const [{ type }] = draw(data.weapons, 1, { allowDuplicates });
      counts[type] = (counts[type] || 0) + 1;
    }
    // 期待値 1000、標準偏差は約 30。±200 は 6σ を超える
    for (const { id } of data.types) assert.ok(Math.abs(counts[id] - n / 11) < 200, `${id}: ${counts[id]}`);
  }
});

test('入手に条件があるブキは、条件ごとにまとめて省ける', () => {
  const byUnlock = (id) => data.weapons.filter((w) => w.unlock === id).map((w) => w.name);
  assert.equal(byUnlock('side-order').length, 12);
  assert.ok(byUnlock('side-order').includes('オクタシューター レプリカ'));
  assert.deepEqual(byUnlock('raiders'), ['PETシューター レプリカ']);
  assert.deepEqual(byUnlock('hero-mode'), ['ヒーローシューター レプリカ']);
  // レプリカはどれも条件付き。ブキを足したときの付け忘れに気付くため
  assert.ok(data.weapons.every((w) => /レプリカ$/.test(w.name) === Boolean(w.unlock)));

  const pool = selectPool(catalog, { excludedUnlocks: ['side-order', 'raiders'] });
  assert.equal(pool.length, 174 - 13);
  assert.ok(pool.some((w) => w.id === 'hero_shot_replica'));
  // 個別に選んだブキでも、省く設定が優先される
  assert.equal(selectPool(catalog, { weaponIds: ['order_shot_replica'], excludedUnlocks: ['side-order'] }).length, 0);
});
