# Tessera

[English](README.md)

日本語 / 英語を切替可能。上部で表示言語を選択し再起動すると適用されます。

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

Bridge 0.5.1 は通常のAseprite選択ツールと連携します。拡張は本体インストーラーにも同梱されますが、AsepriteのExtensionsから手動でインストールし、再起動してください。操作方法・制約は [Aseprite Bridge](aseprite/README.ja.md) を参照してください。

素材パレットの輪郭色は独立した階調として保持され、指定された元画像色のみ輪郭色に変換します。斜めパレットは透明PNGとして出力できます。

## テクスチャの部分置換

比較パネルを右クリック、または調整アイコンから「部分置換」を開き、+ でルールを追加します。1つの比較パネルに複数のルールを設定できます。

- 置換元は元画像の色を複数選択するか、既存の素材パレット・ヴァリアントを指定します。元画像のRGBと完全一致した色だけが対象です。
- 置換先は素材パレット・ヴァリアントを選択するか、素材一覧から選択欄へドラッグします。未指定色と透明度は維持します。色が重複すると上のルールが優先され、一度置換した色を再度置換することはありません。
- 比較、PNG出力、選択中の比較パネルのAseprite LIVE同期で同じルールを使います。LIVEは既存Bridge 0.5.1の選択範囲の最大32色という制限に従います。
- 設定はプロジェクトに保存され、Undo/Redoで戻せます。「全体置換に戻す」で通常の比較へ戻ります。素材一覧のヴァリアントを右クリックして「独立した素材にする」と、親を削除せずに独立化できます。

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

Download **Tessera-ai-v0.5.0.zip** (or the matching future release asset) from [GitHub Releases](https://github.com/STLN-S1NcLair/Tessera/releases). It includes the Tessera skill, CLI, stdio MCP server, setup guide and MIT license. The same skill and scripts are bundled in the Windows installer under `ai/tessera/`. See [AI setup](.agents/skills/tessera/README.md). Node.js 20+ and a running Tessera 0.4.0+ with AI ON are required. No agent configuration is changed automatically.


## テクスチャ生成（試作）

ツールバーの「テクスチャ生成」から比較元画像または1～8枚の参考画像を読み込み、石材・鉱物または木材・板材を新規生成します。参考画像の明度分布、方向性、境界密度などを取得し、パターンをプロシージャルに合成します。参考画像の断片を貼り付ける方式ではありません。

- 板材8～128px・石材8～32px、最大8候補、シード、参考画像からの模様の流れの推定・手動方向指定、回転・反転、スケール、密度、変化量、階調、色のまとまり、素材別設定。木材は面・暗い目地・互い違いの縦継ぎ目と線状の階調、石材は方向性のある層・領域で合成します。色のまとまりは最小連結領域の目安（1～6px）で、既に十分つながっている色領域は平坦化しません。
- マスクを自動推定し、固定・消去ブラシで修正。固定箇所は構造維持度に従って元画像の階調に近づけます。
- 単独と混在用のシームレス生成、3×3敷き詰めプレビュー。混在用は共通境界を優先するため、境界付近の変化量が抑えられます。
- 模様と色を分けて保持し、選択素材・ヴァリアントの採用色のみを使用します。個別PNG・セットPNG（スプライトシート）出力または比較元画像への採用が可能です。
- 現時点は試験機能。生成設定・参考画像・マスクは作業中のセッションに保持され、プロジェクトJSONへの保存は未対応です。

素材パレットの画像抽出アイコンまたは比較元画像の右クリックから画像抽出、各採用色の右クリックまたはダブルクリックから共有カラーピッカーで個別調整が可能。色変更に合わせて曲線を更新し、他の採用色を維持します。Deleteはフォーカス中の素材・採用色・制御点を削除します。色調整のHue Shiftは暗部から明部の色相差を増減します。ネイティブ版のPNG/GPL/JSON出力は毎回保存ダイアログを表示します（プロジェクトのCtrl+S上書きとは独立）。

生成画面では、評価を通過した板材の木目学習と、石材の領域・配色学習のみを選べます。石材は横の連なり、連結重視、局所パターン、層状パターンの4方式です。評価の過程で試した未採用方式は開発用に留めています。

### 参照領域・配色学習 (試験機能)
石材に対して明暗を3領域に分割し、方向・間隔・隣接模様を学習して新しい領域を生成した後、各領域内に選択パレットの階調を割り当てます。生成方式の「領域・配色学習」を選び、領域方式を自動または手動で設定します。8〜32px対応。参考画像を複数追加した場合は候補ごとに代表画像を選びます。シードにより別の模様になります。元画像の自動固定は行わず、必要に応じて構造マスクを明示的に適用できます。学習用のMinecraftの画像はリポジトリや配布物に含めません。
