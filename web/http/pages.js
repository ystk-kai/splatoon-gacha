// 画面の外枠。中身の JS・CSS は build-assets.js が束ねる。

const PAGES = {
  dashboard: { title: 'ダッシュボード', body: '<div id="root"></div>', react: true },
  viewer: { title: '視聴者ガチャ', body: '<div id="root"></div>', react: true },
  overlay: { title: 'オーバーレイ', body: '<canvas id="ink" aria-hidden="true"></canvas><main id="stage"></main>' },
  widget: { title: 'ウィジェット', body: '<canvas id="ink" aria-hidden="true"></canvas><main id="slots"></main>' },
};

const escapeAttribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function renderPage(name, { cdnBaseUrl, build }) {
  const page = PAGES[name];
  return `<!DOCTYPE html>
<html lang="ja" data-image-base="${escapeAttribute(cdnBaseUrl.replace(/\/$/, ''))}" data-build="${build}">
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

module.exports = { PAGES, renderPage };
