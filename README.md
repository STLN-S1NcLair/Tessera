# Tessera

[日本語](README.ja.md) | [Download for Windows](https://github.com/STLN-S1NcLair/Tessera/releases)

Tessera is a free, local palette studio for pixel art and game textures. Design color ramps in OKLCH, compare material palettes on actual textures, and recolor an Aseprite selection live. It is open source under the MIT license.

## Features

- Smooth L-C curve editing, independent hue controls and editable sampling positions. OKLCH, RGB and HSV blending.
- Named material palettes and independent variants; separate outline colors.
- Extract colors from images and import/export GIMP GPL palettes, JSON projects and PNG palette boards.
- Drag palettes to texture comparison cards. Compare several materials, or replace only selected source colors with multiple mapping rules per card.
- Optional live selection synchronization with Aseprite. Source alpha and pixels outside the selection are preserved.
- Experimental reference-based tile synthesis with stone and plank methods, masks and tiling previews.
- Optional local CLI/MCP editing for AI-assisted workflows; no cloud service is required.

## Install and get started

1. Download the Windows x64 installer from [Releases](https://github.com/STLN-S1NcLair/Tessera/releases). It is unsigned and requires Microsoft Edge WebView2.
2. Open Tessera. The interface uses Japanese on Japanese systems and English otherwise. Select **System**, **日本語** or **English** in the toolbar, save your project, then restart Tessera to apply the choice.
3. Open a texture or start with the demo. Choose or create a material palette, edit the L-C curve, and drag palettes onto the comparison area.
4. Right-click a comparison and choose **Partial replacement** to map specific source colors. Rules are evaluated in order, using exact source RGB values; unmatched pixels and transparency are kept.
5. Save important work as a JSON project (Ctrl+S). Existing projects remain compatible.

| Shortcut | Action |
| --- | --- |
| Ctrl+S / Ctrl+Shift+S | Save / Save As |
| Ctrl+O | Open project |
| Ctrl+N / Ctrl+W | New / Close project |
| Ctrl+Z / Ctrl+Y | Undo / Redo |
| F2 | Rename selected material or variant |

## Aseprite and AI

Install the optional [Tessera Bridge](aseprite/README.md) from Releases via Aseprite's Extensions preferences. Select an editable RGB cel and region, then click LIVE ON in Tessera. Select a comparison card to assign its colors; change the palette to see updates. LIVE OFF retains the current colors, while Restore restores the captured colors and stops LIVE. Save manually in Aseprite. See the Bridge guide for limits and safety behavior.

For AI editing, turn on **AI ON**, then use the local CLI or MCP tools. The release AI ZIP contains a skill, CLI, MCP server and setup guide. The current CLI requires Node.js 20+; no network service or screen control is needed. See the [Japanese developer guide](README.ja.md#aiからの操作cli--mcp) or [.agents/skills/tessera](.agents/skills/tessera).

## Development

Use Node.js, Rust MSVC, Visual Studio C++ Build Tools and WebView2 on Windows.

- `git submodule update --init --recursive` to obtain the pinned frame-css assets.
- `npm ci`, then `npm run desktop` to build and run; `npm run preview` for local browser preview.
- `npm test`, `npm run build`, `npm run test:browser` to run tests.
- English localization is maintained in `locales-en.json` and compiled from the same frontend source; `locale-smoke.cjs` verifies both languages.
- `npm run release:windows` packages the app. Version-matching vX.Y.Z tags trigger the tested Windows release workflow.

[Design](DESIGN.md) · [Prototype notes](PROTOTYPE.md) · [License](LICENSE)

Tessera ships bundled third-party notices for Liner CSS, Tabler Icons, UDEV Gothic and Rust dependencies. The experimental generator is an auxiliary tool; it does not include Minecraft assets.
