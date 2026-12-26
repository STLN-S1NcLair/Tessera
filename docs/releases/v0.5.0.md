## Tessera v0.5.0

### Palette workflow

- Extract palettes directly from images using the material toolbar or source-texture context menu.
- Edit individual adopted colors with the shared color picker; the curve adapts while preserving other adopted colors.
- Delete selected items with Delete and adjust hue-shift intensity in the color adjustment window.
- Native exports open the save dialog so the destination can be chosen.

### Experimental texture generation

- Generate fresh tile patterns from reference images with the selected material palette.
- Includes the tuned plank-grain and stone region/shading methods. Stone offers four region styles and automatic reference-based selection.
- Preview candidate tiles and mixed sets, adjust supported parameters and structure masks, export PNGs or use a candidate as the comparison source.
- Stone supports 8–32 px; planks support 8–128 px. Generator settings and reference masks are session-only. This is an auxiliary experimental feature, not an automatic guarantee of artistic quality. No Minecraft texture assets are included.

### Downloads

- **Tessera_0.5.0_x64-setup.exe**: unsigned Windows 10/11 x64 installer; requires Microsoft Edge WebView2.
- **Tessera-ai-v0.5.0.zip**: skill, CLI, local stdio MCP server, setup guide and MIT license. Requires Node.js 20+ and Tessera with AI ON.
- **Tessera-bridge-v0.5.0.aseprite-extension**: optional Aseprite extension (unchanged), also bundled with the installer.
- **third-party-licenses.zip** and **SHA256SUMS.txt**: license notices and checksums.

Back up important project and Aseprite files before updating. Existing palette projects remain supported. MIT license; local/offline workflow.
