const { test, expect } = require('./fixtures');

test.beforeEach(async ({ request }) => {
  await request.post('/api/gacha/clear', { data: {} });
  const saved = await request.post('/api/settings', {
    data: {
      playerCount: 1, playerNames: ['', '', '', ''], gachaMode: 'weapon', selectedWeapons: null,
      overlayEnabled: true, widgetEnabled: true, skipAnimation: true, viewerEnabled: false,
    },
  });
  expect(saved.ok()).toBe(true);
});

test('回した結果が全画面にそろい、選んだ人だけ引き直せる', async ({ page: dashboard, context }) => {
  const dialogs = [];
  const [overlay, widget] = await Promise.all([context.newPage(), context.newPage()]);
  for (const page of [dashboard, overlay, widget]) page.on('dialog', (d) => { dialogs.push(d.message()); return d.dismiss(); });
  await Promise.all([dashboard.goto('/dashboard'), overlay.goto('/overlay'), widget.goto('/widget')]);

  await dashboard.getByRole('radio', { name: '4人' }).check();
  const name = dashboard.getByLabel('1人目');
  await name.fill('<img src=x onerror=1>');
  await name.blur();
  await expect(widget.locator('.slot')).toHaveCount(0);
  await dashboard.getByTestId('random-gacha-button').click();

  await expect(overlay.locator('#stage.is-visible .card')).toHaveCount(4);
  await expect(overlay.locator('.player').first()).toHaveText('<img src=x onerror=1');
  const names = dashboard.locator('.result strong');
  await expect(names).toHaveCount(4, { timeout: 12_000 });
  await expect(widget.locator('.slot img')).toHaveCount(4);
  expect(dialogs).toEqual([]);

  const before = await names.allTextContents();
  await dashboard.locator('.result input').nth(1).check();
  await dashboard.getByRole('button', { name: /選んだ 1 人/ }).click();
  await expect(overlay.locator('#stage.is-visible .card')).toHaveCount(1);
  await expect(names).toHaveCount(4, { timeout: 12_000 });
  const after = await names.allTextContents();
  expect(after.map((n, i) => n === before[i])).toEqual([true, false, true, true]);
});

test('外部ツールの操作で、OBS の表示が切り替わる', async ({ page: widget, context, request }) => {
  const overlay = await context.newPage();
  await Promise.all([widget.goto('/widget'), overlay.goto('/overlay')]);
  await request.post('/api/gacha', { data: {} });
  await expect(overlay.locator('#stage.is-visible')).toBeVisible();
  await request.post('/api/settings', { data: { overlayEnabled: false } });
  await expect(overlay.locator('#stage')).toBeHidden();
  await expect(widget.locator('.slot img')).toBeVisible();
  await request.post('/api/settings', { data: { widgetEnabled: false } });
  await expect(widget.locator('#slots')).toBeHidden();
});

test('絞り込みとブキの選択が抽選に効き、読み直しても残る', async ({ page }) => {
  await page.goto('/dashboard');
  await page.getByRole('radio', { name: 'スペシャル', exact: true }).check();
  await page.getByRole('radio', { name: 'テイオウイカ' }).check();
  await expect(page.locator('.result-kit').first()).toBeHidden();
  await page.getByTestId('random-gacha-button').click();
  await expect(page.locator('.result-kit')).toContainText('テイオウイカ', { timeout: 8000 });
  await page.reload();
  await expect(page.getByRole('radio', { name: 'テイオウイカ' })).toBeChecked();
  await expect(page.locator('.result-kit')).toContainText('テイオウイカ');

  await page.getByRole('button', { name: '対象のブキを選ぶ' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'すべて外す' }).click();
  await dialog.getByRole('button', { name: 'この内容にする' }).click();
  await expect(page.getByTestId('random-gacha-button')).toBeDisabled();
});

test('視聴者は許可されたときだけ回せる', async ({ page: viewer, request, viewerURL }) => {
  await viewer.goto(viewerURL);
  await expect(viewer.getByRole('button', { name: /ガチャを回す/ })).toHaveCount(0);
  await request.post('/api/settings', { data: { viewerEnabled: true, allowedGachaModes: ['weapon'] } });
  await viewer.getByRole('button', { name: /ガチャを回す/ }).click();
  await expect(viewer.locator('.result strong')).toBeVisible({ timeout: 8000 });
});

for (const width of [360, 768, 1280]) {
  test(`幅 ${width}px で横にはみ出さない`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/dashboard', '/viewer']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    }
  });
}

test('サーバーが新しい版になったら、開いたままの OBS の画面が 1 回だけ読み直す', async ({ context, app }) => {
  for (const name of ['overlay', 'widget']) {
    const page = await context.newPage();
    // 1 回目だけ、前の版の画面だったことにする
    await page.addInitScript(() => {
      const loads = Number(sessionStorage.loads || 0) + 1;
      sessionStorage.loads = loads;
      document.addEventListener('readystatechange', () => { if (loads === 1) document.documentElement.dataset.build = 'old'; }, { once: true });
    });
    await page.goto(`/${name}`);
    await page.waitForFunction(() => sessionStorage.loads === '2');
    await expect.poll(() => app.control.inject('/health').then((r) => r.json().clients[name])).toBe(1);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => sessionStorage.loads)).toBe('2');
    await page.close();
  }
});

test('演出とウィジェットで、同じ人のインクが同じ色になる', async ({ page: overlay, context, request }) => {
  const widget = await context.newPage();
  await request.post('/api/settings', { data: { playerCount: 4 } });
  await Promise.all([overlay.goto('/overlay'), widget.goto('/widget')]);
  const colors = (page, selector) => page.locator(selector).evaluateAll((nodes) => nodes.map((node) => node.style.getPropertyValue('--ink-base')));
  const spin = async (data, count) => {
    await expect.poll(async () => (await (await request.get('/api/state')).json()).gacha.phase, { timeout: 12_000 }).toBe('idle');
    const { gachaId } = await (await request.post('/api/gacha', { data })).json();
    expect(gachaId).toBeTruthy();
    await expect(overlay.locator('#stage.is-visible .card')).toHaveCount(count);
    const shown = await colors(overlay, '.card');
    await expect(widget.locator('.slot:not(.is-spinning)')).toHaveCount(4, { timeout: 12_000 });
    return shown;
  };
  const all = await spin({}, 4);
  expect(new Set(all).size).toBe(4);
  expect(await colors(widget, '.slot')).toEqual(all);
  // 引き直した人も、前の色のまま
  expect(await spin({ players: [1, 3] }, 2)).toEqual([all[1], all[3]]);
  expect(await colors(widget, '.slot')).toEqual(all);
});
