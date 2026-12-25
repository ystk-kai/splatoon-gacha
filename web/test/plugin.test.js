// ystk-obs-tools のプラグインとして配る形で、起動・設定の保存・終了を確かめる。

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const freePort = async () => {
  const server = net.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
};

test('束ねたものだけで動き、標準入力が閉じると終わる', async (t) => {
  const { buildApp, manifest } = await import('../../scripts/build-plugin.mjs');
  // リポジトリの外に置き、node_modules に頼っていないことも確かめる
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gacha-plugin-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await buildApp(path.join(dir, 'app'));
  const data = path.join(dir, 'data');
  const port = await freePort();
  const child = spawn(process.execPath, ['app/plugin.cjs'], {
    cwd: dir,
    env: { YSTK_PLUGIN_DATA: data, YSTK_PLUGIN_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGKILL'));
  let output = '';
  child.stderr.on('data', (chunk) => { output += chunk; });
  await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => assert.fail(output))]);

  const get = (route) => fetch(`http://127.0.0.1:${port}${route}`);
  assert.equal((await (await get('/health')).json()).weaponsCount, 174);
  // 定義に書いた道が、実際にある
  const { text } = await manifest();
  assert.ok(!text.includes('@version@'));
  for (const [, route] of text.matchAll(/^(?:state|page|path) = "([^"]+)"/gm)) {
    if (route.startsWith('/api/gacha') || route === '/api/settings') continue; // POST の道
    assert.equal((await get(route)).status, 200, route);
  }
  for (const route of ['/assets/dashboard.js', '/assets/overlay.css', '/images/multiple_capsules.png']) {
    assert.equal((await get(route)).status, 200, route);
  }
  const saved = await fetch(`http://127.0.0.1:${port}/api/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ skipAnimation: true }),
  });
  assert.equal(saved.status, 200);

  child.stdin.end();
  const [code] = await once(child, 'exit');
  assert.equal(code, 0, output);
  assert.equal(JSON.parse(await fs.readFile(path.join(data, 'settings.json'), 'utf8')).skipAnimation, true);
});
