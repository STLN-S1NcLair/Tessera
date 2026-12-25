# Tessera

Tessera は、ピクセルアートやゲーム用テクスチャの配色制作を支援する独立アプリです。

中心機能は素材別のパレット生成、OKLCH を用いた階調設計、実画像への適用と比較です。Aseprite Bridge による選択範囲のリアルタイム配色も利用できます。

- [設計方針・仕様](DESIGN.md)
- [初期プロトタイプの操作方法・制約](PROTOTYPE.md)
## ダウンロード

[GitHub Releases](https://github.com/STLN-S1NcLair/Tessera/releases) から Windows x64 用インストーラーを入手できます。試作段階のため重要な制作データは JSON でバックアップしてください。インストーラーは未署名です。

## デスクトップ版

- Tauri 2 + Rust、Vanilla JS、Liner CSS（frame-css）を同梱。外部サーバーなしで実行。
- 初回ビルドには Node.js、Rust MSVC、Visual Studio C++ Build Tools、WebView2 が必要。
- `npm run desktop` でフロントエンド生成・コンパイル・起動。
- `npm run build` と `npm run preview` でローカルのブラウザー確認（127.0.0.1:4389）。
- npm test で色計算テスト。npm run build と npm run test:browser でブラウザー回帰テスト。
- 共通デザインは `vendor/frame-css` の Git submodule を参照。ビルド時にそのコミットの liner-css スキル同梱物（CSS、フォント、アイコン、ライセンス）を `dist/liner-css` に取り込みます。Tessera固有の配置は tessera.css に分離。アプリ稼働中は外部サーバーへアクセスしません。
- 初回クローン後は `git submodule update --init --recursive` で記録済みのバージョンを取得。
- 最新の frame-css を採用するときは `npm run design:update`（masterを取得して再ビルド）。動作確認後、Tessera側の `vendor/frame-css` の参照コミットをコミットすると、他の環境も同じデザインを再現できます。既定のビルドはネット接続なしでピン留め済みの資材を使用します。

## リリースビルド

Windows x64: `npm ci` の後、`npm run release:windows` で NSIS インストーラーを生成します。出力は `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。バージョンと一致する `vX.Y.Z` タグを push すると GitHub Actions がテスト・Windows インストーラーのビルドを行い、インストーラー・Aseprite Bridge・ライセンス文書・SHA256 チェックサムの添付を検証してから自動公開します。通常のブランチ push では公開しません。既に公開済みのリリースは上書きしません。リリース説明は `RELEASE_NOTES.md` と GitHub の自動生成変更履歴を組み合わせます。初回配布用の日本語説明は [docs/releases/v0.2.0.md](docs/releases/v0.2.0.md) を参照してください。

## ライセンス

Tessera 本体は [MIT](LICENSE)。Liner CSS、Tabler Icons、UDEV Gothic および Rust の依存パッケージはそれぞれのライセンスに従います。リリースビルドでは `scripts/collect-licenses.cjs` が第三者ライセンス・正確なバージョンのソース参照を生成し、インストーラーへ同梱します。

## Aseprite Bridge

Bridge 0.5.0 は通常のAseprite選択ツールと連携します。拡張は本体インストーラーにも同梱されますが、AsepriteのExtensionsから手動でインストールし、再起動してください。操作方法・制約は [Aseprite Bridge](aseprite/README.md) を参照してください。

素材パレットの輪郭色は独立した階調として保持され、指定された元画像色のみ輪郭色に変換します。斜めパレットは透明PNGとして出力できます。

## ショートカットキー

| キー | 操作 |
| --- | --- |
| Ctrl+S | 現在のファイルに上書き保存（初回は保存先選択） |
| Ctrl+Shift+S | 名前を付けて保存 |
| Ctrl+O | プロジェクトを開く |
| Ctrl+N | 新規プロジェクト（編集中は保存確認） |
| Ctrl+W | プロジェクトを閉じる（保存確認） |
| Ctrl+Z | 元に戻す |
| Ctrl+Y / Ctrl+Shift+Z | やり直す |
| F2 | 選択した素材・ヴァリアントの名前を変更（素材一覧） |

## AIからの操作（CLI / MCP）

Tesseraを起動して上部の **AI ON** を有効にすると、現在のプロジェクトがローカルCLIとMCPに公開されます。AI OFFで接続を停止します。起動時はOFFです。AI制御を明示的に許可して起動する場合は、Tesseraの実行ファイルに --ai を渡せます。外部ネットワークやスクリーン操作は使いません。

- `npm run ai:cli -- status` : 接続確認
- `npm run ai:cli -- get_state` : 現在のパレット、色、比較・revision
- `npm run ai:cli -- tools` : すべての操作とJSON引数のスキーマ
- `npm run ai:mcp` : stdio MCPサーバー（Node.js 20以上）

CLIとMCPの実体は [.agents/skills/tessera](.agents/skills/tessera/SKILL.md) にあります。Codexのスキルとしても配置できます。MCPホストではNodeをコマンドに指定し、`.agents/skills/tessera/scripts/tessera-mcp.mjs` の絶対パスを引数にします。状態取得後のrevisionを変更多段階の競合防止に使用し、パレット変更はUndo/Redoに対応します。テクスチャは明示指定したPNGのみ取り込め、JSON/PNG出力も指定先のみです。既存ファイルの上書きは明示指定が必要です。

MCPの通信は公式の[stdio仕様](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)に基づき、旧initialize方式と新server/discover方式の両方を扱います。


### Standalone AI tools

Download **Tessera-ai-v0.4.0.zip** (or the matching future release asset) from [GitHub Releases](https://github.com/STLN-S1NcLair/Tessera/releases). It includes the Tessera skill, CLI, stdio MCP server, setup guide and MIT license. The same skill and scripts are bundled in the Windows installer under `ai/tessera/`. See [AI setup](.agents/skills/tessera/README.md). Node.js 20+ and a running Tessera 0.4.0+ with AI ON are required. No agent configuration is changed automatically.
