// オーバーレイの演出のうち、見た目では気付きにくい壊れ方を確かめる。
// 本物のサーバーで回し、演出の時間だけ時計を進めて飛ばす。

const { test, expect } = require('./fixtures');

const LONGEST = ['order_charger_replica', 'order_slosher_replica', 'tenta_sorella_brella', 'order_stringer_replica'];

test.use({ viewport: { width: 640, height: 360 } }); // インクをソフトウェアで描くテストがあるので、小さくする

let errors;
test.beforeEach(async ({ page, request }) => {
  await request.post('/api/gacha/clear', { data: {} });
  const saved = await request.post('/api/settings', {
    data: { playerCount: 2, playerNames: ['', '', '', ''], gachaMode: 'weapon', selectedWeapons: null, overlayEnabled: true, skipAnimation: false },
  });
  expect(saved.ok()).toBe(true);
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
});
test.afterEach(() => expect(errors).toEqual([]));

/**
 * 試験環境に GPU があるかどうかで結果が変わらないよう、GPU の状態を決めて開く。
 * real: GPU がある（試験環境ではソフトウェアで代わりに描かせる）、software: ソフトウェア描画しかない、none: WebGL が無い
 */
async function openOverlay(page, { gpu = 'none' } = {}) {
  await page.clock.install();
  await page.addInitScript((kind) => {
    window.frames_ = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => request((now) => { window.frames_++; draw(now); });
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function patched(type, options) {
      if (type === 'webgl2' && kind === 'none') return null;
      return getContext.call(this, type, options && { ...options, failIfMajorPerformanceCaveat: false });
    };
    const { getParameter } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.getParameter = function patched(name) {
      const { UNMASKED_RENDERER_WEBGL } = this.getExtension('WEBGL_debug_renderer_info') ?? {};
      if (name !== UNMASKED_RENDERER_WEBGL) return getParameter.call(this, name);
      return kind === 'real' ? 'ANGLE (Test GPU, Direct3D11)' : 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)';
    };
  }, gpu);
  await page.goto('/overlay');
  await page.evaluate(() => document.fonts.ready);
}

const spin = async (request) => expect((await request.post('/api/gacha', { data: {} })).ok()).toBe(true);
const phase = async (request) => (await (await request.get('/api/state')).json()).gacha.phase;
const shot = (page) => page.screenshot({ omitBackground: true });
const tense = (page) => page.locator('body.is-tense');
const cards = (page) => page.locator('#stage.is-visible .card');

/** 何も映らず、描画も止まった状態に戻ったか。 */
async function expectClean(page, blank) {
  // 長く待つと、溜めが自分で諦めて片付くのを「止まった」と見誤る
  await expect(cards(page)).toHaveCount(0, { timeout: 1500 });
  await expect(tense(page)).toHaveCount(0, { timeout: 1500 });
  await expect.poll(async () => (await shot(page)).equals(blank)).toBe(true);
  const before = await page.evaluate(() => window.frames_);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.frames_)).toBe(before);
}

test('インクは抽選の間だけ動き、終わると跡も描画も残さない', async ({ page, request }) => {
  await openOverlay(page, { gpu: 'real' });
  const blank = await shot(page);
  await expectClean(page, blank);

  await spin(request);
  await expect(tense(page)).toHaveCount(1);
  await expect.poll(async () => (await shot(page)).equals(blank)).toBe(false);
  expect(await page.evaluate(() => window.frames_)).toBeGreaterThan(0);
  await expect(cards(page)).toHaveCount(2);
  await page.setViewportSize({ width: 360, height: 640 }); // 途中で大きさが変わっても、最後まで進む
  await page.setViewportSize({ width: 640, height: 360 });
  expect(await phase(request)).toBe('showing');
  await page.clock.fastForward(10_000);
  await expect.poll(() => phase(request)).toBe('idle');
  await expectClean(page, blank);
});

test('途中で止めると、溜めも結果も残らず、次の抽選が 1 つだけ出る', async ({ page, request }) => {
  await openOverlay(page, { gpu: 'real' });
  const blank = await shot(page);

  await spin(request);
  await expect(tense(page)).toHaveCount(1);
  await request.post('/api/gacha/clear', { data: {} });
  await expectClean(page, blank);

  await spin(request);
  await expect(cards(page)).toHaveCount(2);
  await request.post('/api/settings', { data: { overlayEnabled: false } });
  await expectClean(page, blank);

  await request.post('/api/settings', { data: { overlayEnabled: true, playerCount: 1 } });
  await spin(request);
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator('.card')).toHaveCount(1);
});

test('途中で切れてつなぎ直しても、前の演出が次の抽選に重ならない', async ({ page, request }) => {
  let disconnect;
  await page.routeWebSocket(/role=overlay/, (overlay) => {
    const server = overlay.connectToServer();
    server.onMessage((message) => overlay.send(message));
    overlay.onMessage((message) => server.send(message));
    disconnect = () => Promise.all([overlay.close(), server.close()]);
  });
  await openOverlay(page, { gpu: 'real' });
  const blank = await shot(page);
  await spin(request);
  await expect(cards(page)).toHaveCount(2);
  await disconnect();
  await expect.poll(() => phase(request)).toBe('idle'); // 見せる相手がいなくなると、サーバーは待たずに確定する
  await expect.poll(async () => (await (await request.get('/api/state')).json()).clients.overlay).toBe(1);

  await request.post('/api/settings', { data: { playerCount: 1 } });
  await spin(request);
  await expect(page.locator('.card')).toHaveCount(0); // 前の結果は、次の溜めが始まるときに消える
  await expect(cards(page)).toHaveCount(1);
  await page.clock.fastForward(10_000);
  await expect.poll(() => phase(request)).toBe('idle');
  await expectClean(page, blank);
});

test('結果が届かないときは、完了を知らせずに片付ける', async ({ page, request }) => {
  const sent = [];
  await page.routeWebSocket(/role=overlay/, (overlay) => {
    const server = overlay.connectToServer();
    server.onMessage((message) => { if (JSON.parse(message).type !== 'gacha-result') overlay.send(message); });
    overlay.onMessage((message) => sent.push(message));
  });
  await openOverlay(page, { gpu: 'real' });
  const blank = await shot(page);
  await spin(request);
  await expect(tense(page)).toHaveCount(1);
  await page.clock.fastForward(5000);
  await expectClean(page, blank);
  // 知らせると、サーバーがまだ回している抽選を終わったことにしてしまう
  expect(sent).toEqual([]);
});

test('描画が止まっていても結果を出し、完了を知らせる', async ({ page, request }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'requestAnimationFrame', { get: () => () => 0, set: () => {} }));
  await openOverlay(page, { gpu: 'real' });
  await spin(request);
  await expect(cards(page)).toHaveCount(2);
  await page.clock.fastForward(10_000);
  await expect.poll(() => phase(request)).toBe('idle');
  expect(await page.evaluate(() => window.frames_)).toBe(0);
});

test('描画の文脈を失っても、ブキの絵と名前で最後まで出す', async ({ page, request }) => {
  await openOverlay(page, { gpu: 'real' });
  await spin(request);
  await expect(page.locator('.is-painted')).toHaveCount(2);
  const art = page.locator('.art').first();
  await expect(art).toBeHidden(); // ここまでは、インクの側が絵を描いている
  await page.evaluate(() => document.getElementById('ink').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(art).toBeVisible();
  await expect(page.locator('.weapon').first()).toBeVisible();
  await page.clock.fastForward(10_000);
  await expect.poll(() => phase(request)).toBe('idle');
});

for (const [title, gpu] of [['WebGL が無い環境', 'none'], ['ソフトウェア描画しかない環境', 'software']]) {
  test(`${title}では、見えない溜めや破裂を待たずに結果を出す`, async ({ page, request }) => {
    await openOverlay(page, { gpu });
    await spin(request);
    await page.waitForTimeout(500);
    await expect(tense(page)).toHaveCount(0); // 溜めが見えないのに、画面だけ暗くしない
    await expect(cards(page)).toHaveCount(2);
    await expect(page.locator('.art').first()).toBeVisible();
    const delays = await page.evaluate(() => document.querySelector('.weapon').getAnimations().map((animation) => animation.effect.getTiming().delay));
    expect(Math.max(...delays)).toBeLessThan(400);
    expect(await page.evaluate(() => window.frames_)).toBe(0);
    await page.clock.fastForward(10_000);
    await expect.poll(() => phase(request)).toBe('idle');
  });
}

for (const [title, prepare] of [
  ['演出なしの設定', (page, request) => request.post('/api/settings', { data: { skipAnimation: true } })],
  ['動きを減らす設定', (page) => page.emulateMedia({ reducedMotion: 'reduce' })],
]) {
  test(`${title}では、溜めも動きもなく結果だけを出す`, async ({ page, request }) => {
    await prepare(page, request);
    await openOverlay(page, { gpu: 'real' });
    const blank = await shot(page);
    await spin(request);
    await page.waitForTimeout(700);
    await expectClean(page, blank); // 結果を待つ間は何も映さない
    await expect(cards(page)).toHaveCount(2);
    expect(await page.evaluate(() => [document.getAnimations().length, window.frames_])).toEqual([0, 0]);
    await expect(page.locator('.art').first()).toBeVisible();
    await page.clock.fastForward(6000);
    await expect.poll(() => phase(request)).toBe('idle');
    await expectClean(page, blank);
  });
}

test('いちばん長いブキ名とプレイヤー名でも、1 行のまま画面に収まる', async ({ page, request }) => {
  await request.post('/api/settings', {
    data: {
      playerCount: 4, skipAnimation: true, allowDuplicates: false, selectedWeapons: LONGEST,
      playerNames: ['W'.repeat(20), 'あいうえおかきくけこさしすせそたちつてと', '👩‍👩‍👧🦑🐙イカタコ', '煌めく彗星の鳳凰院纏'],
    },
  });
  await openOverlay(page);
  await spin(request);
  await expect(cards(page)).toHaveCount(4);
  for (const [width, height] of [[1920, 1080], [1080, 1920], [640, 360]]) {
    await page.setViewportSize({ width, height });
    const broken = () => page.evaluate(() => [...document.querySelectorAll('.player, .weapon, .kit')].filter((node) => {
      const { left, top, right, bottom } = node.getBoundingClientRect();
      const wrapped = node.offsetHeight > parseFloat(getComputedStyle(node).fontSize) * 2.4;
      return wrapped || left < 0 || top < 0 || right > innerWidth || bottom > innerHeight;
    }).map((node) => node.textContent));
    await expect.poll(broken, `${width}x${height}`).toEqual([]);
  }
});
