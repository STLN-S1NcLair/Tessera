# Tessera Bridge 0.5.1 (Aseprite 1.3.x)

[English](README.md) | File > Scripts > Tessera: Language / 言語 で英語・日本語を切り替えできます。メニュー名は再起動後に反映されます。

Tesseraの配色を、同じPCで開いているAsepriteの現在のRGBセルへ反映する拡張です。ネットワークは使用しません。

## インストール

1. GitHub Releasesから Tessera-bridge-v0.5.1.aseprite-extension を取得（Windowsインストーラーの付属リソースにも同梱）。
2. AsepriteのPreferences > Extensionsから拡張ファイルを追加し、Asepriteを再起動。

## LIVE

1. Asepriteで編集可能なRGBレイヤー・フレームを開き、通常の選択ツールで範囲を選択。
2. Tesseraで素材またはヴァリアントの比較カードを選び、左下の **LIVE ON** を押す。選択範囲が自動で比較元画像になり、現在の比較カードの配色が反映される。
3. 別の比較カードをクリックすると割り当てを変更できる。曲線や配色を編集するとリアルタイムで反映。
4. **LIVE OFF** で現在の色を保持、**元に戻す** で取り込み前の色を復元して停止。別範囲を取り込むにはOFFにしてから再度ON。
5. 満足したらAseprite側で手動保存。

複数のAsepriteインスタンスで選択がある場合は、接続先の一覧から対象を選択します。1回のLIVEセッションにつき1つの選択範囲を取り込みます。透明ピクセルと選択範囲外は維持されます。元画像の色チップで輪郭色を指定できます。

## 制約と安全性

- RGBの編集可能な現在のセル、最大32種類の非透明色、最大4,194,304ピクセル。リンクされたセル・インデックスカラー・グレースケールは未対応。
- 選択範囲内で直接編集やUndoを行った場合は上書きを拒否します。別文書の表示中は一時停止します。
- 元画像はメモリーに保持され、Asepriteの保存は自動では行いません。新規セッション・切断後は古い取り込みの復元状態は残りません。
- ローカル同期データと切り出しPNGはアプリデータフォルダー内でやりとりします。
- 過去の永続領域・ガイド方式は試作として終了しています。旧ガイドが残っている場合は File > Scripts > Tessera: remove old region guides でTesseraが生成したガイドのみを削除できます。

## パッケージ作成

npm run build:bridge を実行すると dist-aseprite/Tessera-bridge.aseprite-extension が生成されます。Tessera本体のバージョンとBridgeのバージョンは独立しています。

MIT license. Aseprite Lua API: https://www.aseprite.org/api/
