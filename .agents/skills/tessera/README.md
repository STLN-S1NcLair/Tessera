# Tessera AI tools

Requires Tessera 0.4.0 or later and Node.js 20+. Windows x64 is the supported desktop release.

1. Download the matching Tessera-ai ZIP from the GitHub release and extract it. The ZIP contains a `tessera/` folder.
2. For Codex, copy that folder into your user skills directory (on Windows, `%USERPROFILE%\.codex\skills\tessera`). Open a new session and invoke `$tessera`.
3. Optionally configure a local stdio MCP server in your MCP client's configuration. For Codex, add the following to config.toml if there is no existing tessera entry. Replace the sample script path with the actual absolute path.

```toml
[mcp_servers.tessera]
command = "node"
args = ["C:/Users/YOUR_NAME/.codex/skills/tessera/scripts/tessera-mcp.mjs"]
```

4. In Tessera, enable **AI ON**. Turn it OFF to disconnect. The agent and Tessera need to run as the same local user.

CLI usage from the extracted tessera directory:

```powershell
node scripts/tessera-cli.mjs status
node scripts/tessera-cli.mjs get_state
node scripts/tessera-cli.mjs tools
```

The CLI and MCP access the same live project, not a separate copy. Edits check the project's revision and participate in palette Undo/Redo. Explicitly authorize local PNG import and file export. Saved projects are not overwritten by AI palette edits automatically. If Aseprite LIVE is enabled, the active palette can also update the captured selection; disable LIVE before experimenting if that is not desired. AI access is opt-in, local only, and no network service is started. Only enable it while working with trusted local agents.

The complete skill and operation schema are in SKILL.md and scripts/schema.mjs. License: MIT (see LICENSE in the ZIP or the Tessera repository).
