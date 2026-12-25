const test = require('node:test');
const assert = require('node:assert/strict');
const { createTunnel, SERVICES } = require('../infrastructure/tunnel');

const script = (code) => ({ fake: { name: 'fake', command: () => [process.execPath, ['-e', code]], url: (t) => t.match(/https:\S+/)?.[0], missing: 'ない' } });

test('URL を受け取ったら接続中になり、止めたらプロセスも終わる', async () => {
  const tunnel = createTunnel({ services: script("process.on('SIGTERM',()=>{});console.log('https://a.example');setInterval(()=>{},1e3)"), killAfter: 100 });
  const seen = [];
  tunnel.onChange(() => seen.push(tunnel.getStatus().status));
  await tunnel.start(1);
  assert.equal(tunnel.getStatus().url, 'https://a.example');
  await assert.rejects(tunnel.start(1), /すでに/);
  await tunnel.stop(); // SIGTERM を無視しても、強制終了で戻ってくる
  assert.equal(tunnel.getStatus().url, null);
  assert.deepEqual(seen, ['connecting', 'connected', 'disconnected']);
});

test('公開中に切れても落ちず、切れたことを知らせる', async () => {
  const tunnel = createTunnel({ services: script("console.log('https://a.example');setTimeout(()=>process.exit(1),50)") });
  await tunnel.start(1);
  await new Promise((resolve) => { tunnel.onChange(resolve); });
  assert.equal(tunnel.getStatus().status, 'disconnected');
});

test('コマンドがない・すぐ終わる・URL が来ないときは、理由を返して元へ戻る', async () => {
  const missing = createTunnel({ services: { x: { command: () => ['no-such-command-xyz', []], url: () => null, missing: '入れてください' } } });
  await assert.rejects(missing.start(1), /入れてください/);
  await assert.rejects(createTunnel({ services: script("console.error('拒否された');process.exit(1)") }).start(1), /拒否された/);
  const silent = createTunnel({ services: script('setInterval(()=>{},1e3)'), startTimeout: 100, killAfter: 100 });
  await assert.rejects(silent.start(1), /受け取れません/);
  assert.equal(silent.getStatus().status, 'disconnected');
});

test('各サービスの出力から URL を読み取る', () => {
  assert.equal(SERVICES['localhost-run'].url('abc.lhr.life tunneled with tls termination, https://abc.lhr.life'), 'https://abc.lhr.life');
  assert.equal(SERVICES['localhost-run'].url('https://localhost.run/docs/'), undefined);
  assert.equal(SERVICES.bore.url('listening at bore.pub:40123'), 'http://bore.pub:40123');
});
