const { test, expect } = require('./fixtures');

test.beforeEach(async ({ request }) => {
  await request.post('/api/gacha/clear', { data: {} });
  const saved = await request.post('/api/settings', {
    data: {
      playerCount: 1, playerNames: ['', '', '', ''], gachaPlayers: [true, true, true, true], gachaMode: 'weapon', selectedWeapons: null, excludedUnlocks: [],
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
  const name = dashboard.getByLabel('1人目の名前');
  await name.fill('<img src=x onerror=1>');
  await name.blur();
  await expect(widget.locator('.slot')).toHaveCount(0);
  await dashboard.getByTestId('random-gacha-button').click();

  await expect(overlay.locator('#stage.is-visible .card')).toHaveCount(4);
  await expect(overlay.locator('.player').first()).toHaveText('<img src=x onerror=1');
  const names = dashboard.locator('.player-weapon strong');
  await expect(names).toHaveCount(4, { timeout: 12_000 });
  await expect(widget.locator('.slot img')).toHaveCount(4);
  expect(dialogs).toEqual([]);

  const before = await names.allTextContents();
  await dashboard.getByTestId('player-card').nth(1).getByRole('button', { name: '引き直す' }).click();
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
  await expect(page.locator('.player-weapon small').first()).toBeHidden();
  await page.getByTestId('random-gacha-button').click();
  await expect(page.locator('.player-weapon')).toContainText('テイオウイカ', { timeout: 8000 });
  await page.reload();
  await expect(page.getByRole('radio', { name: 'テイオウイカ' })).toBeChecked();
  await expect(page.locator('.player-weapon')).toContainText('テイオウイカ');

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
    await page.goto('/dashboard');
    await page.getByRole('button', { name: 'ブキを選ぶ', exact: true }).click();
    expect(await page.getByRole('dialog').evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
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

test('ガチャをせずにブキを選ぶと、ウィジェットにすぐ出る', async ({ page: dashboard, context, request }) => {
  await request.post('/api/settings', { data: { playerCount: 3 } });
  const widget = await context.newPage();
  await Promise.all([dashboard.goto('/dashboard'), widget.goto('/widget')]);
  const cards = dashboard.getByTestId('player-card');
  const picker = dashboard.getByRole('dialog');

  // ひらがなで探し、Enter で決める
  await cards.nth(2).getByRole('button', { name: 'ブキを選ぶ', exact: true }).click();
  await picker.getByRole('searchbox').fill('すぷらろーらー');
  await picker.getByRole('searchbox').press('Enter');
  await expect(picker).toBeHidden();
  await expect(cards.nth(2).locator('strong')).toHaveText('スプラローラー');
  await expect(widget.locator('.slot')).toHaveCount(1);
  await expect(widget.locator('.slot .player')).toHaveText('Player 3');

  // ブキ種で絞って押す
  await cards.nth(0).getByRole('button', { name: 'ブキを選ぶ', exact: true }).click();
  await expect(picker.getByText('最近選んだブキ')).toBeVisible();
  await picker.getByRole('button', { name: 'チャージャー', exact: true }).click();
  await picker.getByRole('button', { name: 'スプラチャージャー', exact: true }).click();
  await expect(widget.locator('.slot')).toHaveCount(2);
  const colors = (page, selector, style) => page.locator(selector).evaluateAll((nodes, key) => nodes.map((n) => getComputedStyle(n)[key]), style);
  const onCards = await colors(dashboard, '.player-splat', 'backgroundColor');
  expect(await colors(widget, '.splat', 'backgroundColor')).toEqual([onCards[0], onCards[2]]);

  // 参加しない人のブキは、回しても残る
  await cards.nth(2).getByRole('checkbox', { name: 'ガチャに参加' }).uncheck();
  await dashboard.getByRole('button', { name: '2人でガチャを回す' }).click();
  await expect(widget.locator('.slot:not(.is-spinning)')).toHaveCount(3, { timeout: 12_000 });
  await expect(cards.nth(2).locator('strong')).toHaveText('スプラローラー');

  await cards.nth(2).getByRole('button', { name: 'ブキを外す' }).click();
  await expect(widget.locator('.slot')).toHaveCount(2);
  await expect(cards.nth(2)).toContainText('ブキは決まっていません');
});

test('持っていない人がいるブキを省くと、抽選の対象と一覧から消え、手では選べる', async ({ page, request }) => {
  await page.goto('/dashboard');
  await expect(page.locator('.pool')).toContainText('174 種が対象');
  await page.getByRole('switch', { name: /オーダー系/ }).uncheck();
  await page.getByRole('switch', { name: /PETシューター/ }).uncheck();
  await expect(page.locator('.pool')).toContainText('161 種が対象');
  await expect.poll(async () => (await (await request.get('/api/state')).json()).settings.excludedUnlocks).toEqual(['side-order', 'raiders']);

  await page.getByRole('button', { name: '対象のブキを選ぶ' }).click();
  await page.getByRole('searchbox').fill('オーダー');
  await expect(page.locator('.weapon-list')).toContainText('合うブキはありません');
  await page.getByRole('button', { name: 'この内容にする' }).click();
  await expect(page.locator('.pool')).toContainText('161 種が対象');

  const refused = await request.post('/api/gacha', { data: { weaponIds: ['order_shot_replica'] } });
  expect(refused.status()).toBe(422);
  expect((await request.post('/api/gacha/assign', { data: { player: 0, weaponId: 'order_shot_replica' } })).ok()).toBe(true);
});

test('回している途中で止めると、画面もウィジェットも回す前のブキに戻る', async ({ page, context, request }) => {
  const { weapons } = await (await request.get('/api/weapons')).json();
  await request.post('/api/gacha/assign', { data: { player: 0, weaponId: weapons[0].id } });
  const widget = await context.newPage();
  await Promise.all([page.goto('/dashboard'), widget.goto('/widget')]);
  const stop = page.getByRole('button', { name: 'ガチャを止める' });
  await expect(widget.locator('.slot')).toHaveCount(1);
  await expect(stop).toHaveCount(0);

  await page.getByTestId('random-gacha-button').click();
  await expect(widget.locator('.is-spinning')).toHaveCount(1);
  await stop.click();
  await expect(page.getByRole('alert')).toHaveText('ガチャを止めました。ブキは回す前のままです。');
  await expect(stop).toHaveCount(0);
  await expect(page.getByTestId('random-gacha-button')).toBeEnabled();
  await expect(page.locator('.player-cards')).toContainText(weapons[0].name);
  await expect(widget.locator('.is-spinning')).toHaveCount(0);
  await expect(widget.locator(`.slot img[src$="/${weapons[0].id}.png"]`)).toBeVisible();
});

test('狭い窓でも、プレイヤーのカードは 2 列のまま枠に収まる', async ({ page, request }) => {
  const { weapons } = await (await request.get('/api/weapons')).json();
  const longest = [...weapons].sort((a, b) => b.name.length - a.name.length).slice(0, 4);
  await request.post('/api/settings', { data: { playerCount: 4 } });
  for (const [player, { id }] of longest.entries()) await request.post('/api/gacha/assign', { data: { player, weaponId: id } });
  for (const width of [360, 480, 640, 920, 921, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard');
    const cards = page.getByTestId('player-card');
    await expect(cards).toHaveCount(4);
    await expect(cards.first().locator('.kit img')).toHaveCount(2);
    const boxes = await cards.evaluateAll((nodes) => nodes.map((node) => {
      const { top, right } = node.getBoundingClientRect();
      const spills = [...node.querySelectorAll('.button, .kit > span, .player-weapon')].some((part) => part.getBoundingClientRect().right > right || part.scrollWidth > part.clientWidth + 1);
      return { top, spills };
    }));
    expect(boxes[0].top, `${width}px`).toBe(boxes[1].top);
    expect(boxes[2].top, `${width}px`).toBe(boxes[3].top);
    expect(boxes.map((box) => box.spills), `${width}px`).toEqual([false, false, false, false]);
  }
});

test('抜けた人だけを外すと、残った人の名前とブキはそのままで、あとから戻せる', async ({ page, context, request }) => {
  await request.post('/api/settings', { data: { playerCount: 4, playerNames: ['A', 'B', 'C', 'D'] } });
  const { weapons } = await (await request.get('/api/weapons')).json();
  for (let i = 0; i < 4; i++) await request.post('/api/gacha/assign', { data: { player: i, weaponId: weapons[i].id } });
  const widget = await context.newPage();
  await widget.goto('/widget');
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'B をメンバーから外す' }).click();

  const cards = page.getByTestId('player-card');
  await expect(cards).toHaveCount(3);
  for (const [i, name, weapon] of [[0, 'A', weapons[0]], [1, 'C', weapons[2]], [2, 'D', weapons[3]]]) {
    await expect(cards.nth(i).getByRole('textbox')).toHaveValue(name);
    await expect(cards.nth(i).locator('.player-weapon strong')).toHaveText(weapon.name);
  }
  await expect(widget.locator('.player')).toHaveText(['A', 'C', 'D']);

  await page.getByRole('button', { name: 'B を戻す' }).click();
  await expect(cards).toHaveCount(4);
  await expect(cards.nth(3).getByRole('textbox')).toHaveValue('B');
  await expect(widget.locator('.player')).toHaveText(['A', 'C', 'D']);
});

test('同じブキ種の重複は切り替えて保存でき、同じブキを許す間は入ったまま動かせない', async ({ page, request }) => {
  await request.post('/api/settings', { data: { allowSameType: false, allowDuplicates: false } });
  await page.goto('/dashboard');
  const sameType = page.getByRole('switch', { name: /^同じブキ種の重複を許可/ });
  const sameWeapon = page.getByRole('switch', { name: '同じブキの重複を許可', exact: true });
  await expect(sameType).not.toBeChecked();
  await sameWeapon.check();
  await expect(sameType).toBeChecked();
  await expect(sameType).toBeDisabled();
  await sameWeapon.uncheck();
  await expect(sameType).not.toBeChecked();
  await sameType.check();
  await expect.poll(async () => (await (await request.get('/api/state')).json()).settings.allowSameType).toBe(true);
  await page.reload();
  await expect(sameType).toBeChecked();
  await request.post('/api/settings', { data: { allowSameType: false } });
});
