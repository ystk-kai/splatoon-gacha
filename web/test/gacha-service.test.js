const test = require('node:test');
const assert = require('node:assert/strict');
const { createCatalog } = require('../domain/weapon-catalog');
const { createSettings } = require('../application/settings');
const { createGachaService } = require('../application/gacha-service');

const catalog = createCatalog(require('../data/weapons.json'));

function setup(t, { overlay = false, saved = null, overlayTimeoutMs = 500 } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = { value: saved, load: () => store.value, save: (v) => { store.value = v; } };
  const settings = createSettings({ catalog, store });
  const sent = [];
  const gacha = createGachaService({
    catalog, settings, hasOverlay: () => overlay, broadcast: (m) => sent.push(m), spinMs: 100, overlayTimeoutMs,
  });
  return { settings, gacha, sent, store, tick: (ms) => t.mock.timers.tick(ms), types: () => sent.map((m) => m.type) };
}

test('オーバーレイがなければ、時間切れを待たずに結果を出す', (t) => {
  const { gacha, tick, types } = setup(t);
  gacha.spin();
  assert.equal(gacha.getState().phase, 'spinning');
  tick(100);
  assert.equal(gacha.getState().phase, 'idle');
  assert.equal(gacha.getState().result.count, 1);
  assert.deepEqual(types(), ['gacha-started', 'gacha-completed', 'widget-update']);
});

test('オーバーレイがあれば演出の完了を待ち、違う ID の知らせは無視する', (t) => {
  const { gacha, tick } = setup(t, { overlay: true });
  const { gachaId, weapons } = gacha.spin();
  tick(100);
  assert.equal(gacha.getState().phase, 'showing');
  assert.equal(gacha.getState().result, null, '演出が終わるまで結果を明かさない');
  gacha.complete('other');
  assert.equal(gacha.getState().phase, 'showing');
  gacha.complete(gachaId);
  assert.deepEqual(gacha.getState().result.weapons, weapons);
});

test('演出が終わらなければ時間切れで戻り、また回せる', (t) => {
  const { gacha, tick, types } = setup(t, { overlay: true });
  gacha.spin();
  tick(100);
  tick(500);
  assert.ok(types().includes('gacha-failed'));
  assert.doesNotThrow(() => gacha.spin());
});

test('途中で止めると、抽選中でも演出中でも回す前のブキに戻り、すぐ回せる', (t) => {
  const { gacha, sent, tick, types } = setup(t, { overlay: true });
  assert.equal(gacha.stop(), false);
  assert.deepEqual(types(), [], '回していなければ何も知らせない');
  gacha.assign(0, catalog.weapons[0].id);
  for (const wait of [50, 150]) {
    const { gachaId } = gacha.spin();
    tick(wait);
    assert.equal(gacha.getState().phase, wait === 50 ? 'spinning' : 'showing');
    assert.equal(gacha.stop(), true);
    assert.equal(sent.at(-1).data.reason, 'stopped');
    gacha.complete(gachaId); // 止めたあとに届いた完了の知らせでは、確定しない
    tick(1000);
    assert.equal(gacha.getState().phase, 'idle');
    assert.deepEqual(gacha.getState().result.weapons, [catalog.weapons[0]]);
  }
});

test('回している間は二重に回せない', (t) => {
  const { gacha } = setup(t);
  gacha.spin();
  assert.throws(() => gacha.spin(), { code: 'busy' });
});

test('引き直しは選んだ人だけを変え、ほかの人とは重ならない', (t) => {
  const { gacha, settings, tick } = setup(t);
  settings.update({ playerCount: 4 });
  gacha.spin();
  tick(100);
  for (let i = 0; i < 50; i++) {
    const before = gacha.getState().result.weapons;
    gacha.spin({ players: [1, 3] });
    tick(100);
    const after = gacha.getState().result.weapons;
    assert.equal(after[0], before[0]);
    assert.equal(after[2], before[2]);
    assert.notEqual(after[1].id, before[1].id);
    assert.equal(new Set(after.map((w) => w.id)).size, 4);
  }
  for (const players of [[], [4], [-1], ['1'], [0.5]]) assert.throws(() => gacha.spin({ players }), { code: 'invalid_players' });
});

test('インクの色は、どの通知でも同じで、引き直しでは変わらない', (t) => {
  const { gacha, settings, sent, tick } = setup(t, { overlay: true });
  settings.update({ playerCount: 4 });
  const run = (options) => {
    sent.length = 0;
    const { gachaId } = gacha.spin(options);
    tick(100);
    gacha.complete(gachaId);
    const colored = sent.filter((m) => ['gacha-started', 'gacha-result', 'widget-update'].includes(m.type));
    assert.equal(colored.length, 3);
    assert.equal(new Set(colored.map((m) => m.data.palette)).size, 1);
    return { palette: colored[0].data.palette, players: colored[1].data.players };
  };
  const first = run();
  assert.deepEqual(first.players, [0, 1, 2, 3]);
  assert.deepEqual(run({ players: [3, 1] }), { palette: first.palette, players: [1, 3] });
  settings.update({ playerCount: 3 });
  gacha.refresh();
  assert.equal(gacha.getResultMessage().data.palette, first.palette);
  assert.notEqual(run().palette, first.palette, '全員分を引くと、次の色になる');
});

test('ガチャをせずに、1 人ずつブキを決めて外せる', (t) => {
  const { gacha, settings, sent, types } = setup(t, { overlay: true });
  settings.update({ playerCount: 3 });
  const [a, b] = catalog.weapons;
  gacha.assign(2, a.id);
  assert.deepEqual(types(), ['widget-update'], '演出は出さない');
  assert.deepEqual(gacha.getState().result.weapons, [null, null, a]);
  const { palette } = sent[0].data;
  gacha.assign(0, b.id);
  assert.equal(sent.at(-1).data.palette, palette, '人が増えても、出ている色は変えない');
  settings.update({ playerCount: 4 });
  gacha.refresh();
  assert.deepEqual(gacha.getState().result.weapons, [b, null, a, null]);
  for (const player of [4, -1, '0', undefined]) assert.throws(() => gacha.assign(player, a.id), { code: 'invalid_players' });
  for (const id of ['nope', undefined, 1]) assert.throws(() => gacha.assign(0, id), { code: 'invalid_weapon' });
  gacha.assign(0, null);
  gacha.assign(2, null);
  assert.equal(gacha.getState().result, null);
  assert.equal(types().at(-1), 'gacha-state-reset');
  gacha.spin();
  assert.throws(() => gacha.assign(0, a.id), { code: 'busy' });
});

test('参加しない人のブキは、回しても変わらず、ほかの人とも重ならない', (t) => {
  const { gacha, settings, sent, tick } = setup(t);
  settings.update({ playerCount: 3, gachaPlayers: [true, false, true, true] });
  const mine = catalog.weapons[0];
  gacha.assign(1, mine.id);
  const { palette } = sent[0].data;
  for (let i = 0; i < 30; i++) {
    const { players } = gacha.spin();
    assert.deepEqual(players, [0, 2]);
    const started = sent.at(-1).data;
    assert.deepEqual([started.selectedPlayerIndices, started.palette], [[0, 2], palette]);
    tick(100);
    const { weapons } = gacha.getState().result;
    assert.equal(weapons[1], mine);
    assert.equal(new Set(weapons.map((w) => w.id)).size, 3);
  }
  // まだだれも持っていなくても、選んだ人だけ引ける
  gacha.clear();
  gacha.spin({ players: [1] });
  tick(100);
  assert.deepEqual(gacha.getState().result.weapons.map(Boolean), [false, true, false]);
  settings.update({ gachaPlayers: [false, false, false, true] });
  assert.throws(() => gacha.spin(), { code: 'no_players' });
  assert.throws(() => settings.update({ gachaPlayers: [true] }));
});

test('条件を省くと保存済みの設定で回る', (t) => {
  const { gacha, settings } = setup(t);
  settings.update({ gachaMode: 'special', filters: { special: 'kraken_royale' }, playerCount: 3 });
  const { weapons } = gacha.spin();
  assert.equal(weapons.length, 3);
  assert.ok(weapons.every((w) => w.specialWeapon === 'テイオウイカ'));
});

test('設定は検証して保存し、壊れた項目だけを読み飛ばす', (t) => {
  t.mock.method(console, 'warn', () => {});
  const { settings, store } = setup(t, { saved: { playerCount: 9, widgetEnabled: false, unknown: 1 } });
  assert.equal(settings.get().playerCount, 1);
  assert.equal(settings.get().widgetEnabled, false);
  for (const bad of [{ playerCount: 5 }, { playerCount: '2' }, { nope: true }, { __proto__: null, constructor: 1 }, { filters: { sub: 'x' } }, null, []]) {
    assert.throws(() => settings.update(bad));
  }
  settings.update({ filters: { sub: 'torpedo' }, playerNames: ['あ'.repeat(30)] });
  assert.equal(settings.get().filters.special, 'trizooka');
  assert.equal(store.value.playerNames[0].length, 20);
  settings.update({ selectedWeapons: catalog.weapons.map((w) => w.id) });
  assert.equal(settings.get().selectedWeapons, null, '全選択は「全武器」として保存し、追加された武器も対象にする');
});

test('1 人を外すと、残った人の名前・ブキ・参加の設定がついたまま詰まり、人数を戻すと同じ名前で戻る', (t) => {
  const { gacha, settings, tick } = setup(t);
  settings.update({ playerCount: 4, playerNames: ['A', 'B', 'C', 'D'], gachaPlayers: [true, true, false, true] });
  const [a, b, c, d] = catalog.weapons;
  [a, b, c, d].forEach((w, i) => gacha.assign(i, w.id));

  settings.update(gacha.removePlayer(1));
  gacha.refresh();
  assert.deepEqual(gacha.getState().result.playerNames, ['A', 'C', 'D']);
  assert.deepEqual(gacha.getState().result.weapons, [a, c, d]);
  assert.deepEqual(settings.get().gachaPlayers, [true, false, true, true]);

  settings.update(gacha.removePlayer(0));
  gacha.refresh();
  assert.deepEqual(settings.get().playerNames, ['C', 'D', 'A', 'B']);
  settings.update({ playerCount: 3 });
  gacha.refresh();
  assert.deepEqual(gacha.getState().result.playerNames, ['C', 'D', 'A'], '最後に抜けた人から戻る');
  assert.deepEqual(gacha.getState().result.weapons, [c, d, null]);

  for (const bad of [-1, 3, '0', undefined]) assert.throws(() => gacha.removePlayer(bad), { code: 'invalid_players' });
  gacha.spin();
  assert.throws(() => gacha.removePlayer(0), { code: 'busy' });
  tick(100);
  settings.update({ playerCount: 1 });
  assert.throws(() => gacha.removePlayer(0), { code: 'last_player' });
});

test('全員で回し直すと、直前のブキは続けて出ない', (t) => {
  const { gacha, settings, tick } = setup(t);
  settings.update({ playerCount: 4, selectedWeapons: catalog.weapons.slice(0, 8).map((w) => w.id) });
  let before = [];
  for (let i = 0; i < 20; i++) {
    const { weapons } = gacha.spin();
    tick(100);
    assert.ok(weapons.every((w) => !before.includes(w.id)));
    before = weapons.map((w) => w.id);
  }
});

test('1 人だけ引き直しても、許していなければほかの人とブキ種が重ならない', (t) => {
  const { gacha, settings, tick } = setup(t);
  settings.update({ playerCount: 4 });
  gacha.spin();
  tick(100);
  const clash = () => {
    let clashes = 0;
    for (let i = 0; i < 200; i++) {
      gacha.spin({ players: [i % 4] });
      tick(100);
      if (new Set(gacha.getState().result.weapons.map((w) => w.type)).size < 4) clashes++;
    }
    return clashes;
  };
  assert.equal(clash(), 0);
  settings.update({ allowSameType: true });
  assert.ok(clash() > 0);
  // 一部の人だけを引いても、引かない人と合わせて 2 人まで
  for (let i = 0; i < 300; i++) {
    gacha.spin({ players: [[0], [1, 2], [0, 2, 3]][i % 3] });
    tick(100);
    const types = gacha.getState().result.weapons.map((w) => w.type);
    assert.ok(types.every((type) => types.filter((other) => other === type).length <= 2), types.join());
  }
  // 対象が 1 つのブキ種だけでも、引き直せる
  settings.update({ allowSameType: false, gachaMode: 'weapon-type', filters: { 'weapon-type': 'brush' } });
  assert.doesNotThrow(() => gacha.spin({ players: [0] }));
});
