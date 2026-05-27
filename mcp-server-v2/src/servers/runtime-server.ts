// src/servers/runtime-server.ts
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { existsSync, unlinkSync } from "node:fs";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PaseBridge } from "../core/pase-bridge.js";
import { TomcatSpy } from "../core/tomcat-spy.js";
import { DbClient } from "../core/db-client.js";
import { BuildGuard } from "../core/build-guard.js";

// 工具注册函数
import { executeScriptTool, executeScript } from "../tools/runtime/execute-script.js";
import { sqlQueryTool, executeSqlQuery } from "../tools/runtime/sql-query.js";
import { startWorkflowTool, executeStartWorkflow } from "../tools/runtime/workflow.js";
import { searchOrgTool, executeSearchOrg, getOrgDetailsTool, executeGetOrgDetails, getManagerChainTool, executeGetManagerChain } from "../tools/runtime/org-tools.js";
import { clearCacheTool, executeClearCache, generateSsoUrlTool, executeGenerateSsoUrl } from "../tools/runtime/system-tools.js";
import { syncMultiLangTool, executeSyncMultiLang } from "../tools/runtime/i18n-tools.js";
import { registerRebuildServer } from "../tools/pde/rebuild-server.js";
import { searchLogsTool, executeSearchLogs } from "../tools/runtime/search-logs.js";

async function main() {
  const db = new DbClient();
  const tomcat = new TomcatSpy(db);
  const pase = new PaseBridge();
  const guard = new BuildGuard(path.join(__dirname, "../../"));

  // ── 问候语 ──────────────────────────────────────────────────────────
  console.error(`🚀 Agentflow Runtime Server 启动成功 (PID: ${process.pid})`);
  
  // 启动即视为新生命周期，清除之前的重启锁定
  if (existsSync(path.join(__dirname, "../../.mcp_restart_lock"))) {
    unlinkSync(path.join(__dirname, "../../.mcp_restart_lock"));
    console.error(`🔓 检测到新进程启动，已解除重启锁定。`);
  }

  const server = new McpServer({
    name: "agentflow-runtime",
    version: "2.0.0",
  });

  // ── 状态检查 ──────────────────────────────────────────────────────────
  const checkHealth = () => guard.check();

  // ── 工具注册 ──────────────────────────────────────────────────────────
  registerRebuildServer(server, guard);

  server.tool(
    executeScriptTool.name,
    executeScriptTool.description,
    executeScriptTool.schema,
    async (args) => {
      checkHealth();
      return await executeScript(args, (pase as any).bridge);
    }
  );
  
  server.tool(sqlQueryTool.name, sqlQueryTool.description, sqlQueryTool.schema, async (args) => {
    checkHealth();
    return await executeSqlQuery(args, db);
  });

  server.tool(startWorkflowTool.name, startWorkflowTool.description, startWorkflowTool.schema, async (args) => {
    checkHealth();
    return await executeStartWorkflow(args, (pase as any).bridge);
  });

  server.tool(searchOrgTool.name, searchOrgTool.description, searchOrgTool.schema, async (args) => {
    checkHealth();
    return await executeSearchOrg(args, db);
  });

  server.tool(getOrgDetailsTool.name, getOrgDetailsTool.description, getOrgDetailsTool.schema, async (args) => {
    checkHealth();
    return await executeGetOrgDetails(args, db);
  });

  server.tool(getManagerChainTool.name, getManagerChainTool.description, getManagerChainTool.schema, async (args) => {
    checkHealth();
    return await executeGetManagerChain(args, db);
  });

  server.tool(clearCacheTool.name, clearCacheTool.description, clearCacheTool.schema, async (args) => {
    checkHealth();
    return await executeClearCache(args, pase);
  });

  server.tool(generateSsoUrlTool.name, generateSsoUrlTool.description, generateSsoUrlTool.schema, async (args) => {
    checkHealth();
    return await executeGenerateSsoUrl(args, tomcat);
  });

  server.tool(syncMultiLangTool.name, syncMultiLangTool.description, syncMultiLangTool.schema, async (args) => {
    checkHealth();
    return await executeSyncMultiLang(args, db);
  });

  server.tool(
    searchLogsTool.name,
    searchLogsTool.description,
    searchLogsTool.schema,
    async (args) => {
      checkHealth();
      return await executeSearchLogs(args);
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((e) => {
  console.error("[agentflow-runtime] Fatal error:", e);
  process.exit(1);
});
