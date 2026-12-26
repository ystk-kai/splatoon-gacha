const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { buildSync } = require('esbuild');

/** 画面のコードは ES modules なので、束ねてから読む。 */
function load(name) {
  const entry = path.join(__dirname, '../client/overlay', name);
  const { outputFiles: [file] } = buildSync({ entryPoints: [entry], bundle: true, format: 'cjs', write: false });
  const loaded = { exports: {} };
  new Function('module', 'exports', file.text)(loaded, loaded.exports);
  return loaded.exports;
}
const { planReveal, stillDuration, CHARGE } = load('timeline.js');
const { createLayout } = load('layout.js');
const COUNTS = [1, 2, 3, 4];

test('結果が届いてから 13 秒以内に終わり、全員分を 3 秒以上読める', () => {
  for (const count of COUNTS) {
    assert.ok(stillDuration(count) >= 3000 && stillDuration(count) <= 13000);
    for (const inked of [true, false]) {
      const { read, exit, end } = planReveal(count, inked);
      assert.ok(exit - read >= 3000, `${count} 人: 静止 ${exit - read}ms`);
      assert.ok(end <= 13000, `${count} 人: 全体 ${end}ms`);
    }
  }
});

test('1 人ずつ順に出て、出そろってから静止に入る', () => {
  for (const count of COUNTS) {
    for (const inked of [true, false]) {
      const { turns, read, exit, gone, end } = planReveal(count, inked);
      assert.equal(turns.length, count);
      turns.forEach((turn, i) => {
        assert.ok(turn.start <= turn.lock && turn.lock < turn.pop && turn.pop < turn.name && turn.name < turn.kit && turn.kit < read);
        if (i) assert.ok(turn.start > turns[i - 1].pop, '前の人が出てから次の人に移る');
      });
      assert.ok(read < exit && exit < gone && gone < end);
    }
  }
});

test('光過敏への配慮: 溜めの影は 1 秒に 5 回までしか変わらず、最後の影は破裂の前に決まっている', () => {
  const { firstShape, shapeSteps, full, giveUp } = CHARGE;
  const times = [firstShape];
  for (let i = 0; times.at(-1) < giveUp; i++) times.push(times.at(-1) + shapeSteps[Math.min(i, shapeSteps.length - 1)]);
  for (const from of times) assert.ok(times.filter((at) => at >= from && at < from + 1000).length <= 5);
  const lastShape = times.filter((at) => at < full).at(-1);
  assert.ok(full - lastShape >= 400, `最後の影から結果まで ${full - lastShape}ms`);
});

test('どの人数と画面の形でも、置き場所が画面に収まって重ならない', () => {
  for (const count of COUNTS) {
    for (const [width, height] of [[1920, 1080], [1080, 1920], [800, 800], [400, 300], [1920, 360]]) {
      const { slots, size, cardWidth } = createLayout(count, width, height);
      const label = `${count} 人 ${width}x${height}`;
      assert.equal(slots.length, count);
      slots.forEach(({ x, y, art }, i) => {
        assert.ok(x - art / 2 >= 0 && x + art / 2 <= width && y - art / 2 >= 0 && y + size * 0.55 <= height, `${label}: ${i + 1} 人目がはみ出す`);
        for (const other of slots.slice(i + 1)) assert.ok(Math.abs(other.x - x) >= cardWidth * 0.99 || Math.abs(other.y - y) >= size * 0.99, `${label}: 重なる`);
      });
    }
  }
});
