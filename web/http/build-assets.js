// web/client を束ねた JS・CSS。外部の CDN には頼らない。

const path = require('path');
const { PAGES } = require('./pages');

const CLIENT = path.join(__dirname, '../client');

function bundleClient() {
  // 配る形（プラグイン）では束ね終わっているので、esbuild が無くても動くよう、使うときに読む。
  const esbuild = require('esbuild');
  const { outputFiles } = esbuild.buildSync({
    entryPoints: Object.keys(PAGES).flatMap((name) => [
      path.join(CLIENT, `${name}.${PAGES[name].react ? 'jsx' : 'js'}`),
      path.join(CLIENT, `${name}.css`),
    ]),
    bundle: true,
    minify: true,
    write: false,
    outdir: '/',
    jsx: 'automatic',
    target: ['chrome103'], // 古い OBS に入っているブラウザでも動く範囲
    define: { 'process.env.NODE_ENV': '"production"' },
    external: ['/fonts/*', '/images/*'],
  });
  return outputFiles.map((file) => ({ name: path.basename(file.path), body: Buffer.from(file.contents) }));
}

/** 束ねたファイルを、名前から引ける形にする。 */
function toAssets(files) {
  return new Map(files.map(({ name, body }) => [
    name,
    { body, type: name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' },
  ]));
}

module.exports = { bundleClient, toAssets };
