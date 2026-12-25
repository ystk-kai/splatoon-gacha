// ystk-obs-tools のプラグインとして動くときの入口。scripts/build-plugin.mjs が 1 つのファイルに束ねる。
//   YSTK_PLUGIN_DATA: 設定を置く場所（プラグインを新しくしても残る）
//   YSTK_PLUGIN_PORT: 待ち受ける番号（plugin.toml の url の番号）
//   標準入力が閉じたら終わる（ystk-obs-tools が止めるときと、落ちたとき）

const fs = require('fs');
const path = require('path');
const { run } = require('./server');
const { toAssets } = require('./http/build-assets');

const built = path.join(__dirname, 'assets');
run({
  port: Number(process.env.YSTK_PLUGIN_PORT),
  settingsFile: path.join(process.env.YSTK_PLUGIN_DATA || __dirname, 'settings.json'),
  assets: toAssets(fs.readdirSync(built).map((name) => ({ name, body: fs.readFileSync(path.join(built, name)) }))),
  // つなぐのは自分のトンネルだけなので、空いている番号でよい。ほかのアプリとの取り合いで起動に失敗しない。
  publicPort: 0,
  onStop: (stop) => process.stdin.on('end', stop).on('error', stop).resume(),
});
