// ウィジェットのインク。出し続ける画面なので、動いていない間は描画を止めておく。

const { test, expect, fakeGpu } = require('./fixtures');

test.use({ viewport: { width: 420, height: 240 } }); // インクをソフトウェアで描くので、小さくする

let ids;
test.beforeEach(async ({ request }) => {
  await request.post('/api/gacha/clear', { data: {} });
  const saved = await request.post('/api/settings', {
    data: { playerCount: 2, playerNames: ['', '', '', ''], gachaPlayers: [true, true, true, true], gachaMode: 'weapon', selectedWeapons: null, excludedUnlocks: [], overlayEnabled: true, widgetEnabled: true, skipAnimation: false },
  });
  expect(saved.ok()).toBe(true);
  ids = (await (await request.get('/api/weapons')).json()).weapons.map((weapon) => weapon.id);
});
const assign = (request, player, weaponId) => request.post('/api/gacha/assign', { data: { player, weaponId } });
const frames = (page) => page.evaluate(() => window.frames_);
/** 描画が止まるまで待つ。 */
const settled = (page) => expect.poll(async () => {
  const before = await frames(page);
  await page.waitForTimeout(400);
  return (await frames(page)) - before;
}, { timeout: 15_000 }).toBe(0);
/** インクのうち、地の色そのままの画素の割合。つやと影が無ければ、縁を除いて 1 に近い。 */
const flatness = async (page) => page.evaluate(async (data) => {
  const image = new Image();
  image.src = `data:image/png;base64,${data}`;
  await image.decode();
  const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
  context.drawImage(image, 0, 0);
  const bases = [...document.querySelectorAll('.slot')].map((slot) => slot.style.getPropertyValue('--ink-base').match(/\w\w/g).map((hex) => parseInt(hex, 16)));
  const { data: pixels } = context.getImageData(0, 0, image.width, image.height);
  let solid = 0;
  let same = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 255) continue;
    solid++;
    if (bases.some((base) => base.every((value, at) => Math.abs(value - pixels[i + at]) <= 2))) same++;
  }
  return same / solid;
}, (await ink(page)).toString('base64'));
const ink = (page) => page.locator('#ink').screenshot({ omitBackground: true });

test('抽選中とブキが変わったときだけインクが動き、収まると絵を残して止まる', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await fakeGpu(page, 'real');
  await page.goto('/widget');
  await page.addStyleTag({ content: '#slots { visibility: hidden; }' }); // インクだけを見る
  const blank = await ink(page);
  await assign(request, 0, ids[0]);
  await expect(page.locator('body.is-inked .slot')).toHaveCount(1);
  await settled(page);
  const first = await ink(page);
  expect(first.equals(blank)).toBe(false);
  expect(await flatness(page)).toBeGreaterThan(0.95); // 落ち着いたら、つやも影も無い

  // 名前を変えただけでは、弾けない
  await request.post('/api/settings', { data: { playerNames: ['あ', '', '', ''] } });
  await expect(page.locator('.player')).toHaveText('あ');
  await expect(page.locator('.is-new')).toHaveCount(0);

  await assign(request, 1, ids[1]);
  await expect(page.locator('.slot.is-new')).toHaveCount(1);
  const popping = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(popping + 2);
  await settled(page);

  await request.post('/api/gacha', { data: { players: [1] } });
  await expect(page.locator('.is-spinning')).toHaveCount(1);
  const before = await frames(page);
  await expect.poll(() => frames(page)).toBeGreaterThan(before + 2);
  await expect.poll(() => flatness(page)).toBeLessThan(0.8); // 抽選中は、つやが戻る
  await expect(page.locator('.is-spinning')).toHaveCount(0, { timeout: 12_000 });
  await settled(page);
  expect(await flatness(page)).toBeGreaterThan(0.95);

  await request.post('/api/gacha/clear', { data: {} });
  await expect(page.locator('.slot')).toHaveCount(0);
  await expect.poll(async () => (await ink(page)).equals(blank)).toBe(true);
  expect(errors).toEqual([]);
});

test('インクを描けない環境と、途中で描けなくなったときは、平らなインクで出す', async ({ page, context, request }) => {
  await assign(request, 0, ids[0]);
  const plain = await context.newPage();
  await fakeGpu(plain, 'none');
  await fakeGpu(page, 'real');
  await Promise.all([page.goto('/widget'), plain.goto('/widget')]);
  await expect(plain.locator('.splat')).toBeVisible();
  await expect(page.locator('.slot')).toHaveCount(1);
  await expect(page.locator('.splat')).toBeHidden();
  await page.evaluate(() => document.getElementById('ink').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(page.locator('.splat')).toBeVisible();
});
