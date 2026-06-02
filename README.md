# sound-gen-mcp

MCP servers for AI audio generation. Wrappers around **Google Gemini TTS** (Google AI Studio) and **ElevenLabs Sound Effects** to provide first-class tool integration in Claude Code / Cowork / any MCP-compliant client.

## Packages

| Package | What it does |
|---|---|
| [`@senchabrew/gemini-tts-mcp`](./packages/gemini-tts) | Generate speech audio (WAV) from text via Google Gemini TTS (`gemini-2.5-flash-preview-tts`). Supports 30+ voices and natural-language direction prompts. |
| [`@senchabrew/elevenlabs-sfx-mcp`](./packages/elevenlabs-sfx) | Generate SFX / ambience audio (128 kbps MP3) from English prompts via ElevenLabs Sound Effects API. |

## Quick start

Add to your `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "voice": {
      "command": "npx",
      "args": ["-y", "@senchabrew/gemini-tts-mcp"],
      "env": { "GEMINI_API_KEY": "YOUR_GEMINI_KEY" }
    },
    "sfx": {
      "command": "npx",
      "args": ["-y", "@senchabrew/elevenlabs-sfx-mcp"],
      "env": { "ELEVENLABS_API_KEY": "YOUR_ELEVENLABS_KEY" }
    }
  }
}
```

API key obtain:

- Gemini: <https://aistudio.google.com/apikey>
- ElevenLabs: <https://elevenlabs.io/app/settings/api-keys>

Restart Claude Desktop and the tools `mcp__voice__generate-voice`, `mcp__sfx__generate-sfx` become available.

## Development

```bash
pnpm install
pnpm build           # esbuild bundles both packages
```

Each package builds to a single file (`dist/index.js`, ~540 KB including `@modelcontextprotocol/sdk`) so it runs with `node` only — no `node_modules` needed at runtime.

## License

MIT
