---
name: tessera
description: Tesseraの起動中のパレット、素材、ヴァリアント、OKLCH/RGB/HSV曲線、輪郭色、テクスチャ比較をCLIまたはMCPから直接読み取り・編集する。Tesseraでの配色制作、パレット生成、比較・PNG/JSON出力に使用し、画面操作やスクリーンショットを必要としない。
---

# Tessera

Use the running Tessera desktop app as the authoritative palette document. Prefer the configured Tessera MCP tools; if absent, use the included CLI with Node.js. There is no need to use Computer Use, inspect screenshots, edit the WebView's localStorage, or patch Tessera's source code.

## Connection and edits

1. Call `status`. If disconnected, ask the user to start Tessera and turn **AI ON** in its toolbar; never start a hidden substitute project or modify files to force-enable access. If the user asks to launch Tessera with AI control enabled, the desktop executable accepts the explicit --ai launch argument. Do not close an existing project merely to enable AI.
2. Call `get_state` to obtain actual palette IDs, parent/variant relations, source colors, comparison order and revision.
3. Use `create_palette`, `create_variant`, `edit_palette` or `adjust_palette`. Every mutation requires the most recent `expectedRevision`. Supply HEX values or nodes with L 0–1, C 0–0.4, H degrees, and nondecreasing L. Keep existing samples and outline roles unless the task asks to change them. An outline count of 0 disables generated outlines. Prefer a variant for experimental changes.
4. For subsequent edits use the returned revision; refresh after manual changes. A revision conflict or timeout is not permission to repeat a mutation blindly: retrieve the latest state, verify what applied, and adapt.
   For whole-palette adjustment, hueShift is the signed change (degrees) in the dark-to-light hue difference, centered around the midpoint; h is the uniform hue rotation.
5. Verify resulting `colors` and `outlineColors` from `get_state` or mutation results. Use `set_comparison` to compare selected palette IDs and `get_preview` for pixels if the task calls for visual judgment.
6. Palette mutations are one Undo step each; `undo`/`redo` follow normal Tessera history. Comparison/source changes are separate view/image operations, not palette Undo.

Import only a user-authorized local PNG with `import_texture`. Respect selections and don't initiate Aseprite LIVE from this interface. If LIVE is already ON, changing the active palette can affect the captured Aseprite selection, as with a human edit.

Use `export_project` or `export_preview` only when the user requests a file, with their chosen path. Existing files are protected unless explicit overwrite is requested. Export does not change the app's current Ctrl+S destination. Never send project contents or textures to another service without authorization.

## CLI fallback

The bundled scripts are relative to this skill directory:

```powershell
node "<skill directory>/scripts/tessera-cli.mjs" status
node "<skill directory>/scripts/tessera-cli.mjs" get_state
node "<skill directory>/scripts/tessera-cli.mjs" tools
```

The `tools` output is the machine-readable argument schema. For a mutation, pass JSON safely through standard input (replace IDs/revision with actual state):

```powershell
@'
{"expectedRevision":"<revision>","paletteId":"<palette-id>","patch":{"count":7,"outlineCount":2}}
'@ | node "<skill directory>/scripts/tessera-cli.mjs" edit_palette --stdin
```

Use `tessera-mcp.mjs` as a local stdio MCP server if the host supports MCP. The CLI and MCP share the same operations and validation; no browser or network is required.
