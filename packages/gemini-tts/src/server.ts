/**
 * 単体の MCP サーバーとして stdio で起動する入口。npm の bin はこのファイルをバンドルしたもの。
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { callTool, tools } from "./index.js";

const server = new Server(
  { name: "sound-voice-mcp", version: "0.2.1" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async (req) =>
  callTool(req.params.name, req.params.arguments),
);

await server.connect(new StdioServerTransport());
