// src/servers/doc-server.ts
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { existsSync, unlinkSync } from "node:fs";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { DocParser } from "../docs/doc-parser.js";
import { BuildGuard } from "../core/build-guard.js";

// 工具注册函数
import { searchDocsTool, executeSearchDocs, inspectDocTool, executeInspectDoc } from "../tools/doc/api-browser.js";
import { registerRebuildServer } from "../tools/pde/rebuild-server.js";

async function main() {
  const docParser = new DocParser(path.join(__dirname, "../../docs"));
  const guard = new BuildGuard(path.join(__dirname, "../../"));

  // ── 问候语 ──────────────────────────────────────────────────────────
  console.error(`🚀 Agentflow Doc Server 启动成功 (PID: ${process.pid})`);
  
  // 启动即视为新生命周期，清除之前的重启锁定
  if (existsSync(path.join(__dirname, "../../.mcp_restart_lock"))) {
    unlinkSync(path.join(__dirname, "../../.mcp_restart_lock"));
    console.error(`🔓 检测到新进程启动，已解除重启锁定。`);
  }

  const server = new McpServer({ name: "agentflow-doc", version: "2.0.0" });

  const checkHealth = () => guard.check();

  // ── 工具注册 ──────────────────────────────────────────────────────────
  registerRebuildServer(server, guard);

  server.tool(searchDocsTool.name, searchDocsTool.description, searchDocsTool.schema, async (args) => {
    checkHealth();
    return await executeSearchDocs(args, docParser);
  });
  
  server.tool(inspectDocTool.name, inspectDocTool.description, inspectDocTool.schema, async (args) => {
    checkHealth();
    return await executeInspectDoc(args, docParser);
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error("[agentflow-doc] Fatal error:", e);
  process.exit(1);
});
