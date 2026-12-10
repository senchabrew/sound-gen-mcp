# @senchabrew/gemini-tts-mcp

An MCP (Model Context Protocol) server that wraps **Google Gemini TTS** (the newest flash TTS model by default) for use with Claude Code, Claude Desktop, Cowork, or any MCP-compliant client.

Generate natural-sounding speech audio from text, with 30+ prebuilt voices and natural-language direction prompts (e.g. *"in a frustrated tone"*, *"slowly and clearly"*).

## Installation

Add the server to your client's MCP configuration. For Claude Desktop, edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS):

```json
{
  "mcpServers": {
    "voice": {
      "command": "npx",
      "args": ["-y", "@senchabrew/gemini-tts-mcp"],
      "env": {
        "GEMINI_API_KEY": "AIza..."
      }
    }
  }
}
```

Get a Gemini API key at <https://aistudio.google.com/apikey>. Restart your client to load the server.

### Choosing the model

When `GEMINI_TTS_MODEL` is unset, the server asks the Gemini API for its model list on the first `generate-voice` call and picks the newest **flash** TTS model (`gemini-<version>-flash-tts`). Lite and Pro models are not picked. If the newest version has both a stable and a preview model, the stable one wins. The chosen model is reused until the server restarts, and every `generate-voice` result reports it in `model`.

Set `GEMINI_TTS_MODEL` to pin a model, for example to keep the voice from changing when Google releases a new version:

```json
"env": {
  "GEMINI_API_KEY": "AIza...",
  "GEMINI_TTS_MODEL": "gemini-3.8-flash-tts"
}
```

The value is passed to the API as-is. An unknown model name fails with the API's HTTP error.

Requires Node.js 20 or later.

## Tools

### `generate-voice`

Generate speech audio and save it as a WAV file. If Gemini returns a complete WAV, it is saved as-is; raw PCM is wrapped as 24 kHz, mono, 16-bit.

**Input**:

| Field | Type | Required | Description |
|---|---|---|---|
| `prompt` | string | yes | The full TTS prompt. Embed direction in the prefix, then the speech text in quotes — e.g. `「明るい声で：「こんにちは、今日もよろしくお願いします」」` |
| `voice_name` | string | yes | One of the 30 prebuilt voices (see `list-voices`). |
| `output_path` | string | yes | Absolute path where the WAV file will be written. Parent directories are auto-created. |

**Output**:

```json
{ "success": true, "output_path": "/path/to/out.wav", "model": "gemini-3.8-flash-tts", "duration_ms": 3175 }
```

On HTTP 429, the server retries up to 3 times with a 60-second backoff before failing.

### `list-voices`

Returns the array of available voice names.

**Input**: none.

**Output**:

```json
{ "voices": ["Zephyr", "Puck", "Charon", "Kore", ...] }
```

## Available voices

```
Zephyr, Puck, Charon, Kore, Fenrir, Leda, Orus, Aoede,
Callirrhoe, Autonoe, Enceladus, Iapetus, Umbriel, Algieba,
Despina, Erinome, Algenib, Rasalgethi, Laomedeia, Achernar,
Alnilam, Schedar, Gacrux, Pulcherrima, Achird, Zubenelgenubi,
Vindemiatrix, Sadachbia, Sadaltager, Sulafat
```

Refer to the [Gemini TTS docs](https://ai.google.dev/gemini-api/docs/speech-generation) for voice character previews.

## Rate limits

Google's Gemini API rate limits as of 2026:

| Tier | RPM | RPD |
|---|---|---|
| Free | 10 | 250 |
| Paid Tier 1 | 300 | 10,000 |

For Free tier, pace calls at ~7 seconds apart from the calling side. The MCP server itself does not throttle between calls — only retries on 429.

## License

MIT
