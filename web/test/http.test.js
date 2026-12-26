const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const WebSocket = require('ws');
const { createApp } = require('../app');

async function setup(t, { spinMs = 10 } = {}) {
  const tunnel = {
    started: null,
    getStatus: () => ({ status: 'disconnected', serviceType: 'bore', url: 'https://secret.example', needsIp: false }),
    getAvailableServices: () => [],
    start: async (port) => { tunnel.started = port; },
    stop: async () => {},
    setServiceType: () => {},
    onChange: () => {},
  };
  const app = createApp({ store: { load: () => null, save: () => {} }, tunnel, gacha: { spinMs, overlayTimeoutMs: 1000 } });
  await Promise.all([app.control.listen({ port: 0 }), app.open.listen({ port: 0, host: '127.0.0.1' })]);
  const port = app.control.server.address().port;
  const openPort = app.open.server.address().port;
  t.after(() => app.close());
  const call = (p, path, { body, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port: p, path, method: body === undefined ? 'GET' : 'POST',
        headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } }, (response) => {
        let text = '';
        response.on('data', (chunk) => { text += chunk; });
        response.on('end', () => {
          let json = null;
          try { json = JSON.parse(text); } catch { /* HTML */ }
          resolve({ status: response.statusCode, json, text });
        });
      });
      request.on('error', reject);
      request.end(body === undefined ? undefined : JSON.stringify(body));
    });
  const socket = (p, role, headers) => {
    const ws = new WebSocket(`ws://127.0.0.1:${p}/ws?role=${role}`, { headers });
    const messages = [];
    const waiters = [];
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw));
      waiters.forEach((check) => check());
    });
    const until = (predicate) => new Promise((resolve) => {
      const check = () => { const found = messages.find(predicate); if (found) resolve(found); };
      waiters.push(check);
      check();
    });
    return { ws, messages, until, opened: new Promise((resolve) => { ws.on('open', () => resolve(true)); ws.on('error', () => resolve(false)); }) };
  };
  return { app, tunnel, port, openPort, call, socket };
}

test('画面と束ねたファイルがすべて返る', async (t) => {
  const { port, openPort, call } = await setup(t);
  for (const name of ['dashboard', 'viewer', 'overlay', 'widget']) {
    for (const path of [`/${name}`, `/assets/${name}.js`, `/assets/${name}.css`]) assert.equal((await call(port, path)).status, 200, path);
  }
  assert.doesNotMatch((await call(port, '/dashboard')).text, /https?:\/\//, '外部の CDN に頼らない');
  assert.equal((await call(openPort, '/viewer')).status, 200);
});

test('外部ツールから、状態の取得・表示の切り替え・ガチャの実行ができる', async (t) => {
  const { port, call } = await setup(t, { spinMs: 60_000 });
  assert.equal((await call(port, '/health')).json.app, 'splatoon-gacha');
  assert.equal((await call(port, '/api/settings', { body: { widgetEnabled: false } })).status, 200);
  assert.equal((await call(port, '/api/state')).json.settings.widgetEnabled, false);
  assert.equal((await call(port, '/api/gacha/assign', { body: { player: 0, weaponId: 'nope' } })).status, 400);
  const assigned = await call(port, '/api/gacha/assign', { body: { player: 0, weaponId: (await call(port, '/api/weapons')).json.weapons[0].id } });
  assert.equal(assigned.json.weapons.length, 1);
  const spin = await call(port, '/api/gacha', { body: {} });
  assert.equal(spin.status, 200);
  assert.equal(spin.json.weapons.length, 1);
  assert.equal((await call(port, '/api/gacha', { body: {} })).status, 409);
  assert.equal((await call(port, '/api/settings', { body: { playerCount: 99 } })).status, 400);
});

test('他サイトからの操作と、知らない Host を断る', async (t) => {
  const { port, call, socket } = await setup(t);
  const own = `http://127.0.0.1:${port}`;
  for (const origin of ['https://evil.example', 'http://127.0.0.1:1', 'null']) {
    assert.equal((await call(port, '/api/gacha', { body: {}, headers: { Origin: origin } })).status, 403, origin);
    assert.equal(await socket(port, 'dashboard', { Origin: origin }).opened, false, origin);
  }
  assert.equal((await call(port, '/api/state', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await call(port, '/api/gacha', { body: {}, headers: { Origin: own } })).status, 200);
});

test('公開用の待受には、操作画面も設定もない', async (t) => {
  const { openPort, call, socket } = await setup(t);
  for (const path of ['/dashboard', '/overlay', '/widget', '/api/state', '/api/tunnel/status', '/health']) {
    assert.equal((await call(openPort, path)).status, 404, path);
  }
  for (const path of ['/api/settings', '/api/gacha', '/api/gacha/assign', '/api/gacha/stop', '/api/gacha/clear', '/api/players/remove', '/api/tunnel/start']) {
    assert.equal((await call(openPort, path, { body: {} })).status, 404, path);
  }
  const { ws } = socket(openPort, 'dashboard');
  assert.equal(await new Promise((resolve) => { ws.on('close', resolve); }), 1008);
});

test('トンネルには公開用のポートだけを渡し、要求からは変えられない', async (t) => {
  const { port, openPort, tunnel, call } = await setup(t);
  await call(port, '/api/tunnel/start', { body: { port } });
  assert.equal(tunnel.started, openPort);
});

test('視聴者は、許可されたときに許可されたモードだけ回せる', async (t) => {
  const { app, openPort, call, socket } = await setup(t);
  const spin = (body) => call(openPort, '/api/viewer/gacha', { body });
  assert.equal((await spin({})).json.code, 'viewer_disabled');
  app.settings.update({ viewerEnabled: true, allowedGachaModes: ['weapon'], playerNames: ['ひみつ', '', '', ''] });
  assert.equal((await spin({ mode: 'sub', filter: 'torpedo' })).json.code, 'mode_not_allowed');
  assert.equal((await spin({ mode: 'weapon' })).status, 200);

  const viewer = socket(openPort, 'viewer', { Origin: 'https://abc.lhr.life', Host: 'abc.lhr.life' });
  await viewer.until((m) => m.type === 'viewer-state');
  assert.doesNotMatch(JSON.stringify(viewer.messages), /secret\.example|tunnel/, 'トンネルの情報を視聴者に送らない');
  viewer.ws.close();
});

test('オーバーレイに結果が届き、完了の知らせで全画面に確定する', async (t) => {
  const { port, call, socket } = await setup(t);
  const overlay = socket(port, 'overlay');
  const widget = socket(port, 'widget');
  const [display] = await Promise.all([overlay.until((m) => m.type === 'display'), widget.until((m) => m.type === 'display')]);
  assert.equal(display.data.playerCount, 1, 'オーバーレイは、溜めの前に人数を知っておく');
  const { json } = await call(port, '/api/gacha', { body: {} });
  const shown = await overlay.until((m) => m.type === 'gacha-result');
  assert.equal(shown.data.gachaId, json.gachaId);
  // ウィジェットからの知らせは信用しない
  widget.ws.send(JSON.stringify({ type: 'overlay-animation-completed', data: { gachaId: json.gachaId } }));
  overlay.ws.send('壊れた JSON');
  assert.equal((await call(port, '/api/state')).json.gacha.phase, 'showing');
  overlay.ws.send(JSON.stringify({ type: 'overlay-animation-completed', data: { gachaId: json.gachaId } }));
  const update = await widget.until((m) => m.type === 'widget-update');
  assert.deepEqual(update.data.result.weapons, json.weapons);
});
