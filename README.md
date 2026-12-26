# Splatoon Gacha

スプラトゥーン3 の配信で使う、ブキのランダム選択ツールです。ダッシュボードで回した結果を、OBS と視聴者の画面に出します。

![ダッシュボード](assets/dashboard.png)

- ブキのデータは Ver. 12.0.1 の 174 種（`web/data/weapons.json`）
- 1〜4 人分を一度に抽選し、1 人だけ引き直せる。どのブキも同じ確率で出る
- 全員のブキ種を分けるか、同じブキ種（2 人まで）や同じブキの重なりを許すかを選べる
- 抜けた人だけを外せる。ほかの人の名前とブキはそのままで、戻すと名前も戻る
- ガチャをせずに、1 人ずつ手でブキを決めて OBS に出せる。「ガチャに参加」を外した人のブキは、回しても変わらない
- サブ・スペシャル・ブキ種での絞り込みと、対象のブキの個別選択
- 持っていない人がいるかもしれないブキ（サイド・オーダー、レイダース、ヒーローモードの報酬）をまとめて抽選から省く
- OBS 用の画面は 2 つ。回したときの演出（オーバーレイ）と、いまのブキの常時表示（ウィジェット）
- 視聴者が自分の画面から回せる（配信者が許可したときだけ）
- HTTP で外部のツールから操作できる

## 使う

Node.js 20 以上が必要です。

```bash
npm install
npm start
```

| 画面 | URL | 用途 |
|---|---|---|
| ダッシュボード | http://localhost:3000/dashboard | 抽選と設定 |
| オーバーレイ | http://localhost:3000/overlay | OBS のブラウザソース（1920×1080） |
| ウィジェット | http://localhost:3000/widget | OBS のブラウザソース（1920×1080） |
| 視聴者画面 | http://localhost:3001/viewer | 視聴者に公開する画面 |

オーバーレイを OBS に入れていないときも抽選できます。演出を待たずに結果が出ます。

オーバーレイのインクは GPU で描きます。OBS の詳細設定で、ブラウザソースのハードウェアアクセラレーションを有効にしておいてください（既定で有効）。無効のときは配信の CPU を使わないよう、インクを省いてブキの絵と名前だけを動かします。

### 視聴者に公開する

ダッシュボードの「視聴者の参加」で許可してから「公開する」を押すと、視聴者に渡す URL が出ます。外から届くのは視聴者画面だけのポート（3001）で、ダッシュボードと設定には届きません。

| サービス | 必要なもの | 注意 |
|---|---|---|
| localhost.run（既定） | ssh | URL は数時間で変わる |
| bore.pub | `cargo install bore-cli` | 通信が暗号化されない |
| localtunnel | なし | 最初の画面で、この PC のグローバル IP アドレスの入力が要る |

## ystk-obs-tools から操作する

ystk-obs-tools には、プラグインの zip として入れます。Node.js も同梱するので、使う PC にこのリポジトリは要りません。

```bash
npm run plugin   # dist-plugin/splatoon-gacha-<版>.zip を作る（初回だけ nodejs.org から node.exe を取得）
```

できた zip を ystk-obs-tools の「プラグイン」へドロップすると、起動・抽選・管理画面・OBS への配置がその画面でできます。プラグインは 3230 番で待ち受けるので、開発中の `npm start`（3000 番）と同時に動かせます。設定も別に保存します。

定義は [integrations/ystk-obs-tools/plugin.toml](integrations/ystk-obs-tools/plugin.toml) です。

## 外部のツールから操作する

この PC の中からだけ使えます。`POST` には `Content-Type: application/json` を付けます。

| 道 | 中身 |
|---|---|
| `GET /health` | `app` が `splatoon-gacha` なら起動中 |
| `GET /api/state` | 設定・抽選の状態・つながっている画面の数。`gacha.result.weapons` は人の順で、決まっていない人は `null` |
| `POST /api/gacha` | 抽選する。本文は `{}` でよく、保存済みの設定で回る。`players: [1]` で 2 人目だけ引く |
| `POST /api/gacha/assign` | 1 人分のブキを手で決める。例: `{"player": 1, "weaponId": "…"}`（ID は `GET /api/weapons`）。`weaponId` が `null` なら外す |
| `POST /api/gacha/stop` | 回している途中のガチャを取り消す。ブキは回す前のまま。回していなければ何もしない |
| `POST /api/players/remove` | 1 人をメンバーから外し、後ろの人を前へ詰める。例: `{"player": 1}` |
| `POST /api/gacha/clear` | 全員のブキを外す |
| `POST /api/settings` | 設定の一部を変える。例: `{"overlayEnabled": false}` |

```bash
curl -X POST -H 'Content-Type: application/json' -d '{}' http://127.0.0.1:3000/api/gacha
```

回している途中に重ねて回すと 409 を返します。

## 設定

`web/.env.example` を `web/.env` に写して書き換えます。ダッシュボードで変えた設定は `web/.data/settings.json` に残ります。

別の PC の OBS から開くときは `HOST=0.0.0.0` と `ALLOWED_HOSTS=<この PC の IP>` を設定します。認証はないので、信頼できるネットワークに限ってください。

## 開発

```bash
npm run test:web   # サーバーと抽選のテスト
npm run test:e2e   # ブラウザのテスト（初回は npm run install-playwright）
npm run test:run   # src/ のテスト
npm run build      # src/ の型の確認とビルド
```

```
web/
  domain/          抽選とブキのデータの検証
  application/     設定と、抽選の進行
  infrastructure/  設定の保存とトンネル
  http/            接続元の確認・WebSocket・画面の組み立て
  client/          各画面（起動時に esbuild でまとめる）
  data/            ブキのデータ
  app.js           HTTP の道と、各部品の接続
```

抽選と設定はサーバーだけが決めます。画面は HTTP で頼み、結果を WebSocket で受け取ります。

`src/` と `src-tauri/` は別に作られたデスクトップアプリです。`npm run tauri:dev` で起動します。

### ブキを足す

`web/data/weapons.json` に追記し、同じ ID の画像を `web/public/images/weapons/` に置きます。サブ・スペシャルの名前が表にないときは起動時に止まります。

### ポートが使用中のとき

`PORT` と `PUBLIC_PORT` で変えられます。

```bash
PORT=3100 npm start
```
