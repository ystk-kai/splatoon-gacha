// 画面の外枠と、web/client を束ねた JS・CSS。外部の CDN には頼らない。

const path = require('path');
const esbuild = require('esbuild');

const CLIENT = path.join(__dirname, '../client');
const PAGES = {
  dashboard: { title: 'ダッシュボード', body: '<div id="root"></div>', react: true },
  viewer: { title: '視聴者ガチャ', body: '<div id="root"></div>', react: true },
  overlay: { title: 'オーバーレイ', body: '<div id="ink" aria-hidden="true"></div><main id="stage"></main>' },
  widget: { title: 'ウィジェット', body: '<main id="slots"></main>' },
};

function buildAssets() {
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
  return new Map(
    outputFiles.map((file) => [
      path.basename(file.path),
      { body: Buffer.from(file.contents), type: file.path.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' },
    ]),
  );
}

const escapeAttribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function renderPage(name, { cdnBaseUrl }) {
  const page = PAGES[name];
  return `<!DOCTYPE html>
<html lang="ja" data-image-base="${escapeAttribute(cdnBaseUrl.replace(/\/$/, ''))}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title} | Splatoon Gacha</title>
<link rel="icon" href="/images/multiple_capsules.png">
<link rel="stylesheet" href="/assets/${name}.css">
</head>
<body class="page-${name}">
${page.body}
<script src="/assets/${name}.js" defer></script>
</body>
</html>`;
}

module.exports = { buildAssets, renderPage };
