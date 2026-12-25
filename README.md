# Tessera

Tessera は、ピクセルアートやゲーム用テクスチャの配色制作を支援する独立アプリです。

中心機能は素材別のパレット生成、OKLCH を用いた階調設計、実画像への適用と比較です。将来的に Aseprite 拡張との連携を検討します。

- [設計方針・仕様](DESIGN.md)
- [初期プロトタイプの操作方法・制約](PROTOTYPE.md)
## ダウンロード

[GitHub Releases](https://github.com/STLN-S1NcLair/Tessera/releases) から Windows x64 用インストーラーを入手できます。試作段階のため重要な制作データは JSON でバックアップしてください。インストーラーは未署名です。

## デスクトップ版

- Tauri 2 + Rust、Vanilla JS、Liner CSS（frame-css）を同梱。外部サーバーなしで実行。
- 初回ビルドには Node.js、Rust MSVC、Visual Studio C++ Build Tools、WebView2 が必要。
- `npm run desktop` でフロントエンド生成・コンパイル・起動。
- `npm run build` と `npm run preview` でローカルのブラウザー確認（127.0.0.1:4389）。
- `node core-test.cjs` で色計算テスト。Playwrightで `TESSERA_TEST_URL=http://127.0.0.1:4389/` を指定して `node smoke-test.cjs`。
- 共通デザインは `vendor/frame-css` の Git submodule を参照。ビルド時にそのコミットの liner-css スキル同梱物（CSS、フォント、アイコン、ライセンス）を `dist/liner-css` に取り込みます。Tessera固有の配置は tessera.css に分離。アプリ稼働中は外部サーバーへアクセスしません。
- 初回クローン後は `git submodule update --init --recursive` で記録済みのバージョンを取得。
- 最新の frame-css を採用するときは `npm run design:update`（masterを取得して再ビルド）。動作確認後、Tessera側の `vendor/frame-css` の参照コミットをコミットすると、他の環境も同じデザインを再現できます。既定のビルドはネット接続なしでピン留め済みの資材を使用します。

## リリースビルド

Windows x64: `npm ci` の後、`npm run release:windows` で NSIS インストーラーを生成します。出力は `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。バージョンと一致する `vX.Y.Z` タグを push すると GitHub Actions がテスト・Windows インストーラーのビルドを行い、インストーラー・ライセンス文書・SHA256 チェックサムの添付を検証してから自動公開します。通常のブランチ push では公開しません。既に公開済みのリリースは上書きしません。リリース説明は `RELEASE_NOTES.md` と GitHub の自動生成変更履歴を組み合わせます。初回配布用の日本語説明は [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md) を参照してください。

## ライセンス

Tessera 本体は [MIT](LICENSE)。Liner CSS、Tabler Icons、UDEV Gothic および Rust の依存パッケージはそれぞれのライセンスに従います。リリースビルドでは `scripts/collect-licenses.cjs` が第三者ライセンス・正確なバージョンのソース参照を生成し、インストーラーへ同梱します。
