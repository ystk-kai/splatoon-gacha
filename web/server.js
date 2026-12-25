const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const { createApp } = require('./app');
const { createJsonStore } = require('./infrastructure/json-store');
const { createTunnel } = require('./infrastructure/tunnel');

// 別の PC の OBS から使うときだけ、HOST=0.0.0.0 と ALLOWED_HOSTS=<この PC の IP> を設定する。
const host = process.env.HOST || '127.0.0.1';
const allowedHosts = (process.env.ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean);

/** onStop には、終わらせる合図が来たときに呼ぶ関数を渡す（プラグインとして動くとき）。 */
async function start({ port = Number(process.env.PORT) || 3000, settingsFile = path.join(__dirname, '.data/settings.json'), assets, onStop, publicPort = port + 1 } = {}) {
  const tunnel = createTunnel();
  const app = createApp({
    store: createJsonStore(process.env.SETTINGS_FILE || settingsFile),
    tunnel,
    allowedHosts,
    cdnBaseUrl: process.env.CDN_BASE_URL || '',
    assets,
  });
  await app.open.listen({ port: Number(process.env.PUBLIC_PORT) || publicPort, host: '127.0.0.1' });
  await app.control.listen({ port, host });

  for (const [label, name] of [['ダッシュボード', 'dashboard'], ['OBS オーバーレイ', 'overlay'], ['OBS ウィジェット', 'widget']]) {
    console.log(`${label}: http://localhost:${port}/${name}`);
  }
  console.log(`視聴者画面（トンネルで公開するのはこの待受だけ）: http://localhost:${app.open.server.address().port}/viewer`);

  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await tunnel.stop().catch(() => {});
    await app.close();
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
  onStop?.(stop);
}

function run(options) {
  start(options).catch((error) => {
    console.error(error.code === 'EADDRINUSE' ? `ポート ${error.port} は使用中です。PORT / PUBLIC_PORT で変えられます。` : error);
    process.exit(1);
  });
}

module.exports = { run };
if (require.main === module) run();
