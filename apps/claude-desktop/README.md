# Claude Desktop extension (uns-explorer.mcpb)

Claude Desktop runs local MCP servers over stdio; the UNS-as-Code Explorer app serves its read-only tools over HTTP on this computer only
(`http://127.0.0.1:38795/mcp`, tab "MCP / Claude"). This extension is a dependency-free bridge between the two. Install
`uns-explorer.mcpb` from the release in Claude Desktop (Settings → Extensions), start the Explorer, load the model. The port can be set in
the extension's settings when the app uses another one. Build: zip `manifest.json` and `server/` into `uns-explorer.mcpb`.
