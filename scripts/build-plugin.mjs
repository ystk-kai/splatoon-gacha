// ystk-obs-tools のプラグインの zip を dist/ に作る。
// 使う PC に Node.js が無くても動くよう、Windows 用の node.exe を一緒に入れる。

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { zipSync } from 'fflate';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// 版を上げるときは、https://nodejs.org/dist/<版>/SHASUMS256.txt の win-x64/node.exe の値も替える。
const NODE = {
  version: 'v26.15.1',
  sha256: 'b1ace379282a421fdd144e7b4b6870bec23daba268f8919e3405b307d7c5500e',
};

/** サーバーと画面を dir に束ねる。node_modules が無くても動く。 */
export async function buildApp(dir) {
  const { bundleClient } = require('../web/http/build-assets.js');
  await esbuild.build({
    entryPoints: [path.join(root, 'web/plugin.js')],
    outfile: path.join(dir, 'plugin.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node26',
    external: ['esbuild'], // 画面は束ね終わっているので使わない
    logLevel: 'warning',
  });
  await fs.cp(path.join(root, 'web/public'), path.join(dir, 'public'), { recursive: true });
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  for (const { name, body } of bundleClient()) await fs.writeFile(path.join(dir, 'assets', name), body);
}

export async function manifest() {
  const { version } = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  const text = await fs.readFile(path.join(root, 'integrations/ystk-obs-tools/plugin.toml'), 'utf8');
  return { version, text: text.replace('@version@', version) };
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function nodeRuntime() {
  const cache = path.join(root, 'node_modules/.cache/plugin', NODE.version);
  const sources = {
    'node.exe': `https://nodejs.org/dist/${NODE.version}/win-x64/node.exe`,
    'LICENSE-node.txt': `https://raw.githubusercontent.com/nodejs/node/${NODE.version}/LICENSE`,
  };
  await fs.mkdir(cache, { recursive: true });
  const files = {};
  for (const [name, url] of Object.entries(sources)) {
    const file = path.join(cache, name);
    files[name] = await fs.readFile(file).catch(() => download(url));
    if (name === 'node.exe' && createHash('sha256').update(files[name]).digest('hex') !== NODE.sha256) {
      await fs.rm(file, { force: true });
      throw new Error('node.exe の中身が、決めた版のものと違います');
    }
    await fs.writeFile(file, files[name]);
  }
  return files;
}

async function main() {
  const dist = path.join(root, 'dist-plugin');
  const app = path.join(dist, 'app');
  await fs.rm(app, { recursive: true, force: true });
  await buildApp(app);
  const { version, text } = await manifest();
  const files = { 'plugin.toml': Buffer.from(text), ...(await nodeRuntime()) };
  for (const entry of await fs.readdir(app, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(dist, file).split(path.sep).join('/')] = await fs.readFile(file);
  }
  const output = path.join(dist, `splatoon-gacha-${version}.zip`);
  await fs.writeFile(output, zipSync(files, { level: 6 }));
  const size = (await fs.stat(output)).size;
  console.log(`${output}（${(size / 1024 / 1024).toFixed(1)} MB、${Object.keys(files).length} ファイル）`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
