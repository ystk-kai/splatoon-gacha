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

test('ブキ種の本数に関係なく、どのブキも同じ確率で出る', () => {
  for (const [count, options] of [[1, {}], [4, {}], [4, { allowSameType: true }], [4, { allowDuplicates: true }]]) {
    const counts = new Map(data.weapons.map((w) => [w.id, 0]));
    const rounds = 60_000 / count;
    const first = {};
    for (let i = 0; i < rounds; i++) {
      const drawn = draw(data.weapons, count, options);
      for (const { id } of drawn) counts.set(id, counts.get(id) + 1);
      first[drawn[0].type] = (first[drawn[0].type] || 0) + 1;
    }
    // 期待値は約 345、標準偏差は約 19。6σ を超えたら偏っている
    const expected = 60_000 / 174;
    for (const [id, n] of counts) assert.ok(Math.abs(n - expected) < 6 * Math.sqrt(expected), `${count}人 ${id}: ${n}`);
    // 人の順番でも偏らない。シューターは 174 種のうち 40 種
    const shooter = (rounds * 40) / 174;
    assert.ok(Math.abs(first.shooter - shooter) < 6 * Math.sqrt(shooter), `${count}人の 1 人目: ${first.shooter}`);
  }
});

test('全ブキから 4 人分を重複なしで引くと、ブキ種が重ならない', () => {
  for (let i = 0; i < 2000; i++) assert.equal(new Set(draw(data.weapons, 4).map((w) => w.type)).size, 4);
});

test('同じブキ種を許すと 2 人まで重なり、許さなければ偏った対象でも重ならない', () => {
  const types = (pool, options) => new Set(draw(pool, 4, options).map((w) => w.type)).size;
  const free = Array.from({ length: 500 }, () => draw(data.weapons, 4, { allowSameType: true }));
  assert.ok(free.some((drawn) => new Set(drawn.map((w) => w.type)).size < 4));
  assert.ok(free.every((drawn) => new Set(drawn).size === 4));
  const most = (drawn) => Math.max(...drawn.map((w) => drawn.filter((other) => other.type === w.type).length));
  assert.equal(Math.max(...free.map(most)), 2);

  const of = (type, n) => data.weapons.filter((w) => w.type === type).slice(0, n);
  const skewed = [...of('shooter', 40), ...of('brush', 1), ...of('roller', 2), ...of('charger', 1)];
  const two = [...of('shooter', 40), ...of('brush', 1)];
  for (let i = 0; i < 500; i++) {
    assert.equal(types(skewed), 4);
    assert.ok(most(draw(skewed, 4, { allowSameType: true })) <= 2);
    assert.equal(types(two), 2, 'ブキ種が足りないときは、あるだけ散らす');
    assert.equal(new Set(draw(two, 4)).size, 4);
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
