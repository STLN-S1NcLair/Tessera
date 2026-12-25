## Tessera v0.3.0

### What's new

- Curve-based OKLCH / RGB / HSV palette editing, independent outline shades, and exact source-outline mapping.
- Material and variant palettes, direct texture comparison, real-time recoloring during curve edits, and diagonal pixel-art palette sheets with transparent PNG export.
- Aseprite LIVE: import a selection from the current RGB layer/frame and preview the selected texture-comparison palette in Aseprite. The docked controls can keep or restore the original colors.
- Native project open/save dialogs, direct overwrite (Ctrl+S), Save As (Ctrl+Shift+S), shortcuts, and inline palette name editing (F2).
- Updated demonstration project and texture.

### Downloads

- **Tessera_0.3.0_x64-setup.exe** — Windows 10/11 x64 installer; Microsoft Edge WebView2 required. The installer is unsigned.
- **Tessera-bridge-v0.5.0.aseprite-extension** — optional Aseprite 1.3 extension. Also included with the installer resources; install it manually via Aseprite's Extensions preferences, then restart Aseprite.
- **third-party-licenses.zip** and **SHA256SUMS.txt** — license notices and SHA-256 checksums.

### Aseprite LIVE の使い方

AsepriteでRGB画像の編集可能なレイヤー・フレームを開き、通常の選択ツールで範囲を選択します。Tesseraで比較パレットを選び、左下のLIVE ONを押すと選択範囲が取り込まれます。LIVE OFFは変更色を保持、「元に戻す」は元の色を復元します。Asepriteの画像は自動保存されません。

### Upgrade notes

Existing JSON projects remain supported; older generation modes migrate to editable curves. Back up important project and sprite files. Bridge 0.5.0 replaces the experimental persistent-region workflow with a single captured selection. Linked cels, indexed/gray sprites, and selections over 32 distinct colors are not supported by LIVE.

MIT license. No external service is required.
