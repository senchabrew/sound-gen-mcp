/**
 * Gemini TTS MCP server for sound-generator plugin.
 *
 * Tools:
 *   - generate-voice: 完成済みプロンプトと voice 名を受け取り、Gemini TTS で
 *                     PCM を取得して WAV (24kHz/mono/16-bit) に保存
 *   - list-voices:    利用可能な Gemini voice 一覧を返す
 *
 * Auth: GEMINI_API_KEY 環境変数
 * Transport: stdio
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const GEMINI_API_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/" +
  "gemini-2.5-flash-preview-tts:generateContent";

const AVAILABLE_VOICES = [
  "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede",
  "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
  "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar",
  "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi",
  "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
] as const;

const BACKOFF_429_MS = 60_000;
const MAX_RETRIES = 3;

interface GeminiResponse {
  candidates: Array<{
    content: {
      parts: Array<{
        inlineData?: { mimeType: string; data: string };
      }>;
    };
  }>;
}

class HTTPError extends Error {
  constructor(public status: number, public body: string) {
    super(`HTTP ${status}: ${body.slice(0, 200)}`);
  }
}

async function callGeminiTTS(
  prompt: string,
  voiceName: string,
  apiKey: string,
): Promise<Uint8Array> {
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const res = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new HTTPError(res.status, text);
  }

  const data = (await res.json()) as GeminiResponse;
  const inline = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) {
    throw new Error("Gemini response missing inlineData");
  }

  // base64 → Uint8Array
  return Buffer.from(inline.data, "base64");
}

/**
 * Build a WAV file from raw PCM (signed 16-bit little-endian, mono, 24000 Hz).
 */
function pcmToWav(pcm: Uint8Array): Buffer {
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcm.length;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcm]);
}

async function generateVoice(args: {
  prompt: string;
  voice_name: string;
  output_path: string;
}): Promise<{ output_path: string; duration_ms: number }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY env var is required");
  }
  if (!args.prompt || !args.voice_name || !args.output_path) {
    throw new Error("prompt / voice_name / output_path are all required");
  }
  if (!AVAILABLE_VOICES.includes(args.voice_name as typeof AVAILABLE_VOICES[number])) {
    throw new Error(
      `Unknown voice_name: ${args.voice_name}. Use list-voices to see options.`,
    );
  }

  const started = Date.now();
  let attempt = 0;
  let pcm: Uint8Array;
  while (true) {
    attempt += 1;
    try {
      pcm = await callGeminiTTS(args.prompt, args.voice_name, apiKey);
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

  const wav = pcmToWav(pcm);
  await mkdir(dirname(args.output_path), { recursive: true });
  await writeFile(args.output_path, wav);

  return {
    output_path: args.output_path,
    duration_ms: Date.now() - started,
  };
}

const server = new Server(
  { name: "sound-voice-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "generate-voice",
      description:
        "Gemini TTS でセリフ音声を生成し、WAV ファイル (24kHz/mono/16-bit) として指定パスに保存する。429 は内部で最大 3 回バックオフリトライ。",
      inputSchema: {
        type: "object",
        properties: {
          prompt: {
            type: "string",
            description:
              "完成済みの TTS プロンプト (例: '緊迫した状況で：「今の、緊急速報メールね。」')",
          },
          voice_name: {
            type: "string",
            description: "Gemini voice 名 (list-voices で取得)",
            enum: [...AVAILABLE_VOICES],
          },
          output_path: {
            type: "string",
            description:
              "出力 WAV の絶対パス。親ディレクトリは自動作成。Cowork とのマウント共有領域内を指定",
          },
        },
        required: ["prompt", "voice_name", "output_path"],
      },
    },
    {
      name: "list-voices",
      description: "利用可能な Gemini TTS voice 名の一覧を返す",
      inputSchema: { type: "object", properties: {} },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;

  if (name === "list-voices") {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ voices: AVAILABLE_VOICES }, null, 2),
        },
      ],
    };
  }

  if (name === "generate-voice") {
    try {
      const result = await generateVoice(
        args as { prompt: string; voice_name: string; output_path: string },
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
