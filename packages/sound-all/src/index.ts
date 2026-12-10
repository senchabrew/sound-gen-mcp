/**
 * sound-gen 統合 MCP サーバー。
 * gemini-tts (読み上げ音声) と elevenlabs-sfx (効果音) を 1 サーバーにまとめる。
 * さらに parse-script (脚本→スプレッドシート) を MCP プロンプトとして提供する。
 * APIキーは各ツール実行時に env から遅延読み込み (未設定なら該当ツールのみエラー)。
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tools as ttsTools, callTool as ttsCall } from "../../gemini-tts/src/index.js";
import { tools as sfxTools, callTool as sfxCall } from "../../elevenlabs-sfx/src/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ttsNames = new Set(ttsTools.map((t) => t.name));
const sfxNames = new Set(sfxTools.map((t) => t.name));

const PARSE_SCRIPT_DESC =
  "Google Docs の脚本を Google スプレッドシートに構造化する手順書を返す。ユーザーが脚本のパース / スプシ化 / セリフ・SE・BGM の抽出を求めたら、まずこのツールを呼んで手順を取得し、それに従って実行すること (「Google (社内)」拡張のツールを使用)。";

function readParseScript(): string {
  return readFileSync(join(__dirname, "parse-script.md"), "utf8");
}

// モデルから見える「手順書を返すツール」。MCPプロンプト(ユーザーが / で呼ぶ)と両対応。
const metaTools = [
  {
    name: "parse-script",
    description: PARSE_SCRIPT_DESC,
    inputSchema: { type: "object", properties: {} },
  },
];

const server = new Server(
  { name: "sound-gen", version: "1.0.1" },
  { capabilities: { tools: {}, prompts: {} } },
);

// ---- ツール ----
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [...metaTools, ...ttsTools, ...sfxTools],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  if (name === "parse-script") {
    return { content: [{ type: "text", text: readParseScript() }] };
  }
  if (ttsNames.has(name)) return ttsCall(name, args);
  if (sfxNames.has(name)) return sfxCall(name, args);
  throw new Error(`Unknown tool: ${name}`);
});

// ---- プロンプト (parse-script: 脚本→スプレッドシート) ----
// SKILL.md 相当を MCP プロンプトとしても提供 (ユーザーが / で呼ぶ用)。
server.setRequestHandler(ListPromptsRequestSchema, async () => ({
  prompts: [{ name: "parse-script", description: PARSE_SCRIPT_DESC }],
}));

server.setRequestHandler(GetPromptRequestSchema, async (req) => {
  if (req.params.name !== "parse-script") {
    throw new Error(`Unknown prompt: ${req.params.name}`);
  }
  const text = readFileSync(join(__dirname, "parse-script.md"), "utf8");
  return {
    description: PARSE_SCRIPT_DESC,
    messages: [{ role: "user", content: { type: "text", text } }],
  };
});

const transport = new StdioServerTransport();
await server.connect(transport);
