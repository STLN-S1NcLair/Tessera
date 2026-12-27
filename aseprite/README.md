# Tessera Bridge 0.5.1

[日本語](README.ja.md)

A local Aseprite extension for live Tessera palette comparisons and selection recoloring.

## Install
Download `Tessera-bridge-v0.5.1.aseprite-extension` from [Releases](https://github.com/STLN-S1NcLair/Tessera/releases), add it via Aseprite's Preferences > Extensions, and restart Aseprite. It is also bundled with the Tessera installer.

The extension supports English and Japanese; use File > Scripts > Tessera: Language / 言語 to select a language. Restart Aseprite to refresh command labels.

## LIVE
1. In Aseprite, select a region on an editable RGB cel.
2. Click a comparison panel in Tessera, then LIVE ON. The selection is imported automatically.
3. Edit the palette or select another comparison panel to update the selection.
4. LIVE OFF retains the colors; Restore restores the captured colors and stops LIVE. Save manually in Aseprite.

The extension preserves transparency and pixels outside the selection. Works with the current layer and frame, up to 32 opaque colors and 4,194,304 pixels. Indexed/grayscale images, linked cels and tilemaps are not supported. Direct edits or Undo in the selection pause or stop sync to prevent overwrites. Sync is local, and Aseprite files are never saved automatically.

The legacy manual apply command is available under File > Scripts > Tessera: Apply palettes. Old region guides can be removed via Tessera: remove old region guides.

## Build
`npm run build:bridge` creates the extension in dist-aseprite. Bridge and Tessera versions are independent.

MIT license. [Aseprite Lua API](https://www.aseprite.org/api/).
