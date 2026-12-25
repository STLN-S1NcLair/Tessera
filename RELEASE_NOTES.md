## Tessera v0.4.0

### What's new

- AI editing through a local CLI and stdio MCP server, without screen automation.
- Read and edit the open project, generate material and variant palettes, adjust curves, hue, outline colors, and compare textures.
- Export PNG previews or JSON projects. Revision checks guard against conflicting manual edits; palette edits support Undo/Redo.
- The **AI ON** toolbar toggle enables connection to the live editor. Disabled by default; no external server is required.
- Codex skill included in a standalone ZIP and in the Windows installer resources.

### Downloads

- **Tessera_0.4.0_x64-setup.exe**: unsigned Windows 10/11 x64 installer, requires Microsoft Edge WebView2.
- **Tessera-ai-v0.4.0.zip**: Tessera skill, CLI, MCP server, setup guide and MIT license. Requires Node.js 20+ and a running Tessera with AI ON.
- **Tessera-bridge-v0.5.0.aseprite-extension**: optional Aseprite extension, also included with the installer. Install manually from Aseprite Extensions preferences.
- **third-party-licenses.zip** and **SHA256SUMS.txt**: license notices and file checksums.

### AI setup

Extract the AI ZIP; see tessera/README.md. Copy the tessera skill into your Codex skills directory, or configure scripts/tessera-mcp.mjs as a local stdio MCP server. Then enable AI ON in Tessera. Agent configuration is not changed automatically.

### Upgrade notes

Existing JSON projects remain supported. Back up important project and Aseprite files. AI editing works within the active app; save the project deliberately using Ctrl+S. Bridge 0.5.0 remains unchanged.

MIT license. Local/offline workflow.
