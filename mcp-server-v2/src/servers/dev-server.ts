/**
 * @fileoverview agentflow-dev MCP Server 入口
 *
 * 职责：PDE 开发态工具集
 * 连接依赖：PDE Bridge TCP（端口 19090）
 *
 * 工具列表：
 *   list_projects          — 列出所有项目
 *   pull_project           — 全量同步项目到本地
 *   push_to_pde            — 推送脚本回数据库
 *   create_script          — 创建符合规范的本地脚本（含命名校验）
 *   inspect_artifact      — 检查组件/流程节点/表单的所有属性
 *   update_property       — 安全修改属性
 *   execute_pde_script     — PDE IDE 自动化
 *   ping_pde              — 测试 PDE Bridge 连接
 *   rebuild_server         — 重建 MCP Server
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { existsSync, unlinkSync } from "node:fs";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../../.env") });

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PDEBridge } from "../core/pde-bridge.js";
import { ShadowFS } from "../core/shadow-fs.js";
import { TemplateEngine } from "../core/template-engine.js";
import { BuildGuard } from "../core/build-guard.js";

// 工具注册函数
import { registerPullProject }    from "../tools/pde/pull-project.js";
import { registerPushToPde }      from "../tools/pde/push-to-pde.js";
import { registerCreateScript }   from "../tools/pde/create-script.js";
import { registerInspect, registerUpdate } from "../tools/pde/inspect-update.js";
import { registerListProjects }   from "../tools/pde/list-projects.js";
import { registerExecutePde }     from "../tools/pde/execute-pde.js";
import { registerPingDev }        from "../tools/pde/ping.js";
import { registerRebuildServer }  from "../tools/pde/rebuild-server.js";

async function main() {
  const bridge = new PDEBridge();
  // 使用绝对路径以防 process.cwd() 不确定
  const projectsRoot = process.env.PROJECTS_ROOT || path.join(__dirname, "../../../projects");
  const shadow = new ShadowFS(projectsRoot);
  const templates = new TemplateEngine(path.join(__dirname, "../templates"));
  const guard = new BuildGuard(path.join(__dirname, "../../"));

  // ── 问候语 ──────────────────────────────────────────────────────────
  console.error(`🚀 Agentflow Dev Server 启动成功 (PID: ${process.pid})`);
  
  // 启动即视为新生命周期，清除之前的重启锁定
  if (existsSync(path.join(__dirname, "../../.mcp_restart_lock"))) {
    unlinkSync(path.join(__dirname, "../../.mcp_restart_lock"));
    console.error(`🔓 检测到新进程启动，已解除重启锁定。`);
  }

  const server = new McpServer({
    name: "agentflow-dev",
    version: "2.0.0",
  });

  // ── 状态检查 ──────────────────────────────────────────────────────────
  // 如果之前构建失败，除了 rebuild_dev_server 以外的工具都应拒绝服务
  const checkHealth = () => guard.check();

  // ── 工具注册 ──────────────────────────────────────────────────────────
  registerListProjects(server, bridge, templates, checkHealth);
  registerPullProject(server, bridge, shadow, checkHealth);
  registerPushToPde(server, bridge, shadow, templates, checkHealth);
  registerCreateScript(server, shadow, checkHealth);
  registerInspect(server, bridge, templates, checkHealth);
  registerUpdate(server, bridge, templates, checkHealth);
  registerExecutePde(server, bridge, checkHealth);
  registerPingDev(server, bridge, checkHealth);
  registerRebuildServer(server, guard);

  // ── 启动 ──────────────────────────────────────────────────────────────
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[agentflow-dev] MCP Server v2 started.");
}

main().catch((e) => {
  console.error("[agentflow-dev] Fatal error:", e);
  process.exit(1);
});
