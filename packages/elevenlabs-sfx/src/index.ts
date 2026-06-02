/**
 * ElevenLabs Sound Effects MCP server for sound-generator plugin.
 *
 * Tools:
 *   - generate-sfx: 英語プロンプト + 秒数 + prompt_influence で SE/AMB を生成し、
 *                   128kbps MP3 (output_format=mp3_44100_128) として保存
 *
 * Auth: ELEVENLABS_API_KEY 環境変数
 * Transport: stdio
 *
 * 出力 bitrate は AURIS 再生互換性のため 128kbps に固定。
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const ELEVENLABS_URL = "https://api.elevenlabs.io/v1/sound-generation";
const OUTPUT_FORMAT = "mp3_44100_128";

const BACKOFF_429_MS = 10_000;
const MAX_RETRIES = 3;

class HTTPError extends Error {
  constructor(public status: number, public body: string) {
    super(`HTTP ${status}: ${body.slice(0, 200)}`);
  }
}

async function callElevenLabs(
  promptEn: string,
  durationSeconds: number,
  promptInfluence: number,
  apiKey: string,
): Promise<Uint8Array> {
  const body = JSON.stringify({
    text: promptEn,
    duration_seconds: durationSeconds,
    prompt_influence: promptInfluence,
  });

  const url = `${ELEVENLABS_URL}?output_format=${OUTPUT_FORMAT}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new HTTPError(res.status, text);
  }

  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

async function generateSfx(args: {
  prompt_en: string;
  duration_seconds: number;
  prompt_influence?: number;
  output_path: string;
}): Promise<{ output_path: string; duration_ms: number; bytes: number }> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    throw new Error("ELEVENLABS_API_KEY env var is required");
  }
  if (!args.prompt_en || !args.output_path) {
    throw new Error("prompt_en / output_path are required");
  }
  if (
    typeof args.duration_seconds !== "number" ||
    args.duration_seconds <= 0 ||
    args.duration_seconds > 22
  ) {
    throw new Error("duration_seconds must be a number between 0 and 22");
  }
  const influence = args.prompt_influence ?? 0.4;
  if (influence < 0 || influence > 1) {
    throw new Error("prompt_influence must be between 0 and 1");
  }

  const started = Date.now();
  let attempt = 0;
  let audio: Uint8Array;
  while (true) {
    attempt += 1;
    try {
      audio = await callElevenLabs(
        args.prompt_en,
        args.duration_seconds,
        influence,
        apiKey,
      );
      break;
    } catch (e) {
      if (
        e instanceof HTTPError &&
        e.status === 429 &&
        attempt <= MAX_RETRIES
      ) {
        await new Promise((r) => setTimeout(r, BACKOFF_429_MS));
        continue;
      }
      throw e;
    }
  }

  await mkdir(dirname(args.output_path), { recursive: true });
  await writeFile(args.output_path, audio);

  return {
    output_path: args.output_path,
    duration_ms: Date.now() - started,
    bytes: audio.length,
  };
}

const server = new Server(
  { name: "sound-sfx-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "generate-sfx",
      description:
        "ElevenLabs Sound Effects で SE/AMB を生成し、128kbps MP3 (mp3_44100_128) として指定パスに保存する。429 は内部で最大 3 回バックオフリトライ (10s 間隔)。",
      inputSchema: {
        type: "object",
        properties: {
          prompt_en: {
            type: "string",
            description:
              "英語プロンプト (例: 'Emergency alert notification sound, J-Alert style beeping')",
          },
          duration_seconds: {
            type: "number",
            description: "生成する秒数 (0 < x <= 22)。SE は 3、AMB は 15 推奨",
            exclusiveMinimum: 0,
            maximum: 22,
          },
          prompt_influence: {
            type: "number",
            description:
              "0.0〜1.0。プロンプトへの忠実度。SE 推奨 0.4、AMB 推奨 0.25。省略時は 0.4",
            minimum: 0,
            maximum: 1,
            default: 0.4,
          },
          output_path: {
            type: "string",
            description:
              "出力 MP3 の絶対パス。親ディレクトリは自動作成。Cowork とのマウント共有領域内を指定",
          },
        },
        required: ["prompt_en", "duration_seconds", "output_path"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;

  if (name === "generate-sfx") {
    try {
      const result = await generateSfx(
        args as {
          prompt_en: string;
          duration_seconds: number;
          prompt_influence?: number;
          output_path: string;
        },
      );
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ success: true, ...result }, null, 2),
          },
        ],
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({ success: false, error: message }, null, 2),
          },
        ],
      };
    }
  }

  throw new Error(`Unknown tool: ${name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);
