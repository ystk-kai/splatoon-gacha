# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要
Splatoon配信用ランダム武器選択ツール。OBSでのオーバーレイ表示とガチャ機能を提供するWebアプリケーション。

## アーキテクチャ
- **サーバー**（`web/`）: Node.js + Fastify 5。抽選と設定の正本。画面と外部ツールは HTTP で頼み、WebSocket は通知に使う（例外はオーバーレイの演出完了の知らせ）
- **待受は 2 つ**: 操作用 `127.0.0.1:3000`（全機能、Host と Origin を確かめる）と、公開用 `127.0.0.1:3001`（視聴者画面だけ。トンネルはここへつなぐ）
- **画面**（`web/client/`）: ダッシュボードと視聴者画面は React、OBS 用の 2 画面は素の JavaScript。起動時に esbuild でまとめる
- **デスクトップアプリ**（`src/`・`src-tauri/`）: 別に作られた React/TypeScript の UI を Tauri が表示する。`web/client/` とは共通化していない

```
web/domain/          抽選とブキのデータの検証（入出力なし）
web/application/     設定と、抽選の進行
web/infrastructure/  設定の保存とトンネル
web/http/            接続元の確認・WebSocket・画面の組み立て
web/client/          各画面
web/data/weapons.json  ブキのデータの正本（src/ もここを読む）
integrations/        外部ツール用の定義ファイル（ystk-obs-tools のプラグイン）
scripts/             プラグインの zip を作る処理
```

## コマンド
```bash
npm install
npm start            # サーバーを起動
npm run test:web     # サーバーと抽選のテスト
npm run test:e2e     # ブラウザのテスト（初回は npm run install-playwright）
npm run plugin       # ystk-obs-tools のプラグインの zip を dist-plugin/ に作る
npm run test:run     # src/ のテスト（Vitest）
npm run build        # src/ の型の確認とビルド
npm run tauri:dev    # デスクトップアプリ
```

## 守ること
- 公開用の待受に、操作の API や設定・トンネルの情報を足さない（`web/test/http.test.js` で確かめている）
- プレイヤー名は利用者の入力。`innerHTML` に入れない
- ブキ・サブ・スペシャル・ブキ種の名前は `web/data/weapons.json` だけに書く。画面には `/api/weapons` で渡す
- 外部ツールが使う道（`/health`・`/api/state`・`/api/gacha`・`/api/gacha/assign`・`/api/gacha/stop`・`/api/gacha/clear`・`/api/players/remove`・`/api/settings`）の形を変えるときは、`integrations/` も直す
- 画面の色は `web/client/base.css` のトークンから取る。装飾フォントは見出しとボタンと OBS 用の画面だけに使う

## コミットルール
このプロジェクトは **Conventional Commits** に準拠します。

### コミットメッセージ形式
```
<type>(<scope>): <description>

[optional body]
```

### Type一覧
- `feat`: 新機能の追加
- `fix`: バグ修正
- `docs`: ドキュメントの変更
- `style`: コードの意味に影響しない変更（フォーマット、セミコロン等）
- `refactor`: バグ修正でも新機能追加でもないコード変更
- `perf`: パフォーマンス改善
- `test`: テストの追加・修正
- `chore`: ビルドプロセスやツールの変更

### 例
```
feat(dashboard): ガチャボタンにアニメーション効果を追加
fix(websocket): 接続エラー時の再接続処理を修正
docs: README.mdにセットアップ手順を追加
```
