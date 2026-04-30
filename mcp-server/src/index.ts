// src/index.ts
// Agentflow MCP Server — 主入口
// 连线所有 Resources 和 Tools，启动 stdio transport

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { PDEBridge } from "./core/pde-bridge.js";
import { ShadowFS } from "./core/shadow-fs.js";
import { registerResources } from "./resources/pde-resource.js";
import { registerTypeResources } from "./types/type-resource.js";
import { registerFlowsResources } from "./resources/pde-flows.js";
import { registerFormsResources } from "./resources/pde-forms.js";
import { registerContextResources } from "./resources/pde-context.js";
import { registerPushTool, executePushPipeline } from "./tools/push-tool.js";
import {
  buildListProjectsJS,
  buildAllInOneJS,
  buildExportProjectJS,
  buildInspectComponentJS,
  buildUpdateComponentPropertyJS,
  AllInOneResult
} from "./core/pde-templates.js";
import { execFile } from "node:child_process";
import { transpileForRhino } from "./transpiler/rhino-babel.js";
import { parseRhinoError, formatRhinoError } from "./error-parser/java-error.js";
import { executeQuery, formatAsTable } from "./core/db-client.js";
import { createRequire } from "node:module";
import { DocParser } from "./docs/doc-parser.js";
import { parseResourceUri } from "./resources/pde-resource.js";
import fs from "node:fs";
import * as fsPromises from "node:fs/promises";
import path from "node:path";
import * as yaml from "js-yaml";

// 加载 .env 文件（目录不同时逐层向上查找）
{
  const _req = createRequire(import.meta.url);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dotenv: any = _req("dotenv");
    dotenv.config({ path: new URL("../.env", import.meta.url).pathname, quiet: true });
  } catch { /* dotenv 可选，没有.env文件时直接读环境变量 */ }
}

// ─── 环境变量配置 ─────────────────────────────────────────────────────────────

const config = {
  pdeHost:       process.env.PDE_HOST         ?? "localhost",
  pdePort:       parseInt(process.env.PDE_PORT ?? "10001"),
  projectsRoot:  process.env.PROJECTS_ROOT    ?? "/Users/kristian/Developer/workspace/projects",
  webAgendaBase: process.env.WEB_AGENDA_BASE  ?? "http://localhost:8080/WebAgenda",
  timeoutMs:     parseInt(process.env.PDE_TIMEOUT_MS ?? "30000"),
  paseDocRoot:   process.env.PDE_DOC_ROOT    ?? "/Users/kristian/Developer/workspace/doc/PASE",
  wfciDocRoot:   process.env.WFCI_DOC_ROOT    ?? "/Users/kristian/Developer/workspace/doc/WFCI",
  mcpConfigPath: process.env.MCP_CONFIG_PATH  ?? "/Users/kristian/.gemini/antigravity/mcp_config.json",
};

// ─── 服务器初始化 ─────────────────────────────────────────────────────────────

const server = new McpServer({
  name: "agentflow-pde",
  version: "2.0.0",
  description: [
    "Agentflow PDE Native MCP Server v2",
    "— Code Engine (mcp://pde-scripts): ES6+ Babel Transpilation + Source Map Error Loop. THIS SHOULD BE YOUR PRIMARY WAY TO READ/WRITE SCRIPTS.",
    "— Visual Map  (mcp://pde-flows):   Mermaid Flowchart + State Diagram. USE THIS TO UNDERSTAND WORKFLOWS.",
    "— Data Dict   (mcp://pde-forms):   YAML Form Schema + Semantic Field Mapping. USE THIS TO UNDERSTAND FORMS.",
    "— Context Hub (mcp://pde-context): One-shot AI Project Briefing. START HERE FOR NEW PROJECTS.",
    "IMPORTANT: DO NOT TRY TO RUN TERMINAL COMMANDS TO START OR DEBUG THE SERVER. IT IS ALREADY RUNNING.",
  ].join("\n"),
});

const bridge = new PDEBridge({
  host:          config.pdeHost,
  port:          config.pdePort,
  timeoutMs:     config.timeoutMs,
  webAgendaBase: config.webAgendaBase,
});

const shadow = new ShadowFS(config.projectsRoot);
const paseParser = new DocParser(config.paseDocRoot);
const wfciParser = new DocParser(config.wfciDocRoot);

// ─── 注册 Resources ───────────────────────────────────────────────────────────

registerResources(server, bridge, shadow);    // mcp://pde-scripts/{project}/...
registerTypeResources(server);                // mcp://pde-scripts/__types__/...
registerFlowsResources(server, bridge);       // mcp://pde-flows/{project}/{format}
registerFormsResources(server, bridge);       // mcp://pde-forms/{project}/{formName}
registerContextResources(server, bridge, shadow); // mcp://pde-context/{project}

// ─── 注册 Documentation Resources (mcp://docs/...) ───────────────────────────

server.resource(
  "docs-class",
  new ResourceTemplate("mcp://docs/{ns}/class/{className}", { list: undefined }),
  async (uri, vars) => {
    const ns = String(vars.ns);
    const className = String(vars.className);
    const parser = ns === "pase" ? paseParser : wfciParser;
    const detail = await parser.getClassDetail(className);
    if (!detail) return { contents: [{ uri: uri.href, text: `Class ${className} not found in ${ns} docs.` }] };

    const md = [
      `# Class: ${detail.fullName}`,
      `**Package**: ${detail.package}`,
    ];
    if (detail.inheritance) md.push(`**Inherits**: ${detail.inheritance.join(" -> ")}`);
    if (detail.interfaces) md.push(`**Implements**: ${detail.interfaces.join(", ")}`);
    md.push(`\n## Description\n${detail.description}`);
    md.push(`\n## Methods Summary`);
    detail.methods.forEach(m => {
      md.push(`- \`${m.signature}\` — ${m.shortDescription}`);
    });
    md.push(`\n> Use \`mcp://docs/${ns}/method/${className}/{methodName}\` for full details.`);

    return { contents: [{ uri: uri.href, text: md.join("\n") }] };
  }
);

server.resource(
  "docs-method",
  new ResourceTemplate("mcp://docs/{ns}/method/{className}/{methodName}", { list: undefined }),
  async (uri, vars) => {
    const ns = String(vars.ns);
    const className = String(vars.className);
    const methodName = String(vars.methodName);
    const parser = ns === "pase" ? paseParser : wfciParser;
    const detail = await parser.getMethodDetail(className, methodName);
    if (!detail) return { contents: [{ uri: uri.href, text: `Method ${methodName} not found in ${className} (${ns}).` }] };

    const md = [
      `# Method: ${detail.methodName}`,
      `**Class**: ${detail.className}`,
      `\n## Signature\n\`\`\`java\n${detail.signature}\n\`\`\``,
      `\n## Description\n${detail.description}`,
    ];

    if (detail.parameters.length > 0) {
      md.push(`\n## Parameters`);
      detail.parameters.forEach(p => md.push(`- **${p.name}**: ${p.description}`));
    }
    if (detail.returns) md.push(`\n## Returns\n${detail.returns}`);

    return { contents: [{ uri: uri.href, text: md.join("\n") }] };
  }
);

// ─── 注册 Tools ───────────────────────────────────────────────────────────────

registerPushTool(server, bridge, shadow);

server.tool(
  "create_script",
  "在专案中创建规范化脚本文件。",
  {
    projectName: z.string().describe("专案名称"),
    section: z.enum(["表單", "應用程式", "流程"]).describe("专案区域"),
    artName: z.string().describe("具体的表单/应用/流程名"),
    componentId: z.string().describe("组件名或节点名"),
    event: z.string().describe("事件名 (如 actionPerformed, entry, exit, onClick)"),
    type: z.enum(["rhino", "browser"]).describe("环境类型"),
  },
  async ({ projectName, section, artName, componentId, event, type }) => {
    // 统一调用 shadow.uriToLocalPath 进行寻址
    const targetPath = shadow.uriToLocalPath({
      project: projectName,
      artifactType: section,
      nodePath: artName,
      itemName: componentId,
      hook: event
    });

    if (fs.existsSync(targetPath)) throw new Error(`❌ 文件已存在: ${targetPath}`);
    await fsPromises.mkdir(path.dirname(targetPath), { recursive: true });
    
    const template = (section === "流程" || type === "rhino")
      ? `// [Rhino] ${componentId} - ${event}\n\n{ALL:\n    // Logic\n}\n`
      : `// [Browser] ${componentId} - ${event}\n(function() {\n    // Client logic\n})();\n`;
    
    await fsPromises.writeFile(targetPath, template, "utf8");
    return { content: [{ type: "text" as const, text: `✅ 脚本创建成功！\n路径: ${targetPath}` }] };
  }
);
const listProjectsHandler = async () => {
  const res = await bridge.execute(buildListProjectsJS());
  if (!res.success) throw new Error(res.error?.message || "PDE bridge fail");
  const projects = JSON.parse(res.value || "[]");
  if (projects.error) throw new Error(projects.error);

  return {
    content: [{
      type: "text" as const,
      text: (projects as Array<{ id: string; name: string }>)
        .map(p => `${p.id.padEnd(10)} ${p.name}`)
        .join("\n"),
    }],
  };
};

// list_projects — 列出所有 PDE 专案
server.tool(
  "list_projects",
  "列出 PDE 客户端中所有加载的专案 (Discovery Phase: Start here)",
  {},
  listProjectsHandler
);

// clear_cache — 缓存清理
server.tool(
  "clear_cache",
  "清理 Agentflow 服务器缓存（PASE Server 端和/或 Tomcat Web 端）",
  {
    target: z.enum(["pase", "tomcat-form", "all"]).default("all"),
  },
  async ({ target }) => {
    const results: string[] = [];

    if (target === "pase" || target === "all") {
      try {
        // PASE 内部缓存清理：走 Tomcat spy.jsp（不依赖 PDE 是否开启）
        const res = await bridge.executeTomcat(`(function() {
  try {
    // PASE Server cache --- 尝试多种可能的 API 签名
    var loaded = false;
    // 1. EntityModel
    try { Packages.com.flowring.entity.EntityModel.reload(); loaded = true; } catch(e1) {}
    // 2. ProjectModel (SDK pattern)
    if (!loaded) try { Packages.pe.pase.model.ProjectModel.clearCache(); loaded = true; } catch(e2) {}
    // 3. WFCI (getInstance vs getINSTANCE vs static)
    if (!loaded) try {
      var wfci = null;
      try { wfci = Packages.si.wfinterface.WFCI.getINSTANCE(); } catch(e3a) {}
      if (!wfci) try { wfci = Packages.si.wfinterface.WFCI.getInstance(); } catch(e3b) {}
      if (!wfci) try { wfci = Packages.si.wfinterface.WFCI.getWFCI(); } catch(e3c) {}
      if (wfci && typeof wfci.clearCache === 'function') { wfci.clearCache(); loaded = true; }
    } catch(e3) {}
    // 4. ServerConfig reload
    if (!loaded) try { Packages.pe.pase.base.ServerConfig.restart(); loaded = true; } catch(e4a) {}
    if (!loaded) try { Packages.pe.pase.base.ServerConfig.reload(); loaded = true; } catch(e4b) {}
    
    return loaded ? 'SUCCESS' : 'NO_OP: reached fallback';
  } catch(e) { return 'ERROR: ' + e; }
})()`);
        results.push(`PASE Server: ${res.success ? (res.value ?? "OK") : (res.error?.message ?? "FAIL")}`);
      } catch (e: any) {
        results.push(`PASE Server: 失败 - ${e.message}`);
      }
    }

    if (target === "tomcat-form" || target === "all") {
      try {
        // Tomcat 表单缓存：走 Tomcat spy.jsp（不依赖 PDE）
        const res = await bridge.executeTomcat(`(function() {
  try {
    // Tomcat 内的表单定义缓存
    var loaded = false;
    try { Packages.com.flowring.art.ArtifactManager.clearCache(); loaded = true; } catch(e1) {}
    if (!loaded) try { Packages.com.flowring.sz.cache.FormCache.getInstance().clear(); loaded = true; } catch(e2) {}
    return loaded ? 'SUCCESS' : 'NO_OP: no matching form cache API';
  } catch(e) { return 'ERROR: ' + e; }
})()`);
        results.push(`Tomcat Form: ${res.success ? (res.value ?? "OK") : (res.error?.message ?? "FAIL")}`);
      } catch (e: any) {
        results.push(`Tomcat Form: 失败 - ${e.message}`);
      }
    }

    return {
      content: [{
        type: "text" as const,
        text: results.join("\n"),
      }],
    };
  }
);

  server.tool(
    "execute_pde_script",
    "在 PDE (IDE 客户端) 环境中执行 JS 代码。可访问 pde 变量，用于自动化 IDE 操作。",
    {
      code: z.string().describe("JS 代码 (支持 ES6+)")
    },
    async ({ code }) => {
      const { transpiledCode } = await transpileForRhino(code, { sourceMap: true });
      const res = await bridge.execute(transpiledCode);
      if (!res.success) return { isError: true, content: [{ type: "text", text: `❌ PDE 执行失败：${res.error?.message}` }] };
      return { content: [{ type: "text", text: `✅ PDE 执行结果：\n${res.value}` }] };
    }
  );

  server.tool(
    "execute_pase_script",
    "在 PASE Server 或 Tomcat Web 环境中执行 JS 代码。自动注入 Server (PASE) 或 Client (Tomcat) 变量。",
    {
      code: z.string().describe("JS 代码 (支持 ES6+)"),
      target: z.enum(["pase", "tomcat"]).default("pase").describe("目标环境"),
    },
    async ({ code, target }) => {
      const { transpiledCode } = await transpileForRhino(code, { sourceMap: true });
      const res = (target === "tomcat") 
        ? await bridge.executeTomcat(transpiledCode)
        : await bridge.execute(transpiledCode); // 这里的 bridge.execute 会被 Spy 处理注入 Server

      if (!res.success) {
        return { isError: true, content: [{ type: "text", text: `❌ ${target.toUpperCase()} 执行失败：${res.error || "未知错误"}` }] };
      }
      return { content: [{ type: "text", text: `✅ ${target.toUpperCase()} 执行结果：\n${res.value}` }] };
    }
  );


// sql_query — 直连数据库查询（通过 PDE Rhino 调用 WFCI SQL 接口）
server.tool(
  "sql_query",
  "通过 SQL Bridge 执行 SQL 查询（SELECT 用于排查，UPDATE/INSERT 需谨慎）",
  {
    sql:    z.string().describe("SQL 语句"),
    format: z.enum(["table", "json"]).default("json"),
  },
  async ({ sql, format }) => {
    try {
      const result = await executeQuery(sql);

      if (result.rows.length === 0 && (result.rowsAffected?.reduce((a, b) => a + b, 0) ?? 0) === 0) {
        return { content: [{ type: "text" as const, text: "(no rows returned)" }] };
      }

      // 写操作：返回影响行数
      if (result.rows.length === 0 && result.rowsAffected) {
        const affected = result.rowsAffected.reduce((a, b) => a + b, 0);
        return { content: [{ type: "text" as const, text: `✅ Query OK. Rows affected: ${affected}` }] };
      }

      // 读操作：格式化输出
      const text = format === "table"
        ? formatAsTable(result.rows)
        : JSON.stringify(result.rows, null, 2);

      return { content: [{ type: "text" as const, text: `${result.rowCount} row(s)\n\n${text}` }] };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { isError: true, content: [{ type: "text" as const, text: `SQL Query failed: ${msg}` }] };
    }
  }
);

// search_pase_docs — 搜索 PASE (Server/Form API) 文档
server.tool(
  "search_pase_docs",
  "搜索 PASE (Rhino 脚本环境) 类名与方法 (e.g., ServerAPI, dataMap)。此为专案脚本开发的第一参考文档。",
  { query: z.string().describe("搜索关键词") },
  async ({ query }) => {
    const results = await paseParser.searchClasses(query);
    const hint = [
      "⚠️ Agent 必读：Rhino 环境全局变量映射与注入准则",
      "  - Tomcat (Web 表单) 环境：",
      "    * FormAPI  → Form   (Interface) - 仅在表单 Action/Component Action 注入",
      "    * ClientAPI → Client (Interface) - 仅在 Tomcat 端的 Rhino 环境注入",
      "  - PASE (Server 端) 环境：",
      "    * ServerAPI → Server (Interface) - PASE 环境全局注入（含定时任务、全局脚本）",
      "    * Task      → MyTask (Class)     - 仅在节点 Action (Pre/Post/Action) 注入",
      "  - 变量引用：必须直接使用上述变量名。严禁使用类名全称（如 pe.pase.FormAPI）引用。",
      "  - 优先级：Rhino 开发优先参考 PASE Docs，非定制 Java 不参考 WFCI Docs。",
      ""
    ].join("\n");

    if (results.length === 0) return { content: [{ type: "text", text: hint + "No matches found in PASE docs." }] };
    const text = results.map(r => `- [${r.type}] ${r.fullName} (mcp://docs/pase/class/${r.fullName})`).join("\n");
    return { content: [{ type: "text", text: `${hint}Found ${results.length} classes:\n${text}` }] };
  }
);

// search_wfci_docs — 搜索 WFCI (Java External API) 文档
server.tool(
  "search_wfci_docs",
  "搜索 WFCI (外部 Java RMI 接口) 类名与方法 (e.g., WFCI, TaskManager)。仅用于定制 Java 开发参考。",
  { query: z.string().describe("搜索关键词") },
  async ({ query }) => {
    const results = await wfciParser.searchClasses(query);
    const warning = [
      "⚠️ 注意：WFCI (Workflow Command Interface) 是用于外部 Java RMI 的命令接口。",
      "⚠️ 使用准则：",
      "  - 标准 Rhino 脚本开发应优先参考 PASE 接口，避免跨进程调用开销。",
      "  - 核心入口类：si.wfinterface.WFCI, si.wfinterface.WCCI, si.WFCIFactory",
      "  - 使用场景：外部系统集成、独立的 Java 管理工具开发。",
      "\n"
    ].join("\n");

    if (results.length === 0) return { content: [{ type: "text", text: warning + "No matches found in WFCI docs." }] };
    const text = results.map(r => `- [${r.type}] ${r.fullName} (mcp://docs/wfci/class/${r.fullName})`).join("\n");
    return { content: [{ type: "text", text: `${warning}Found ${results.length} classes:\n${text}` }] };
  }
);

// inspect_doc — 获取详细文档
server.tool(
  "inspect_doc",
  "获取指定类或接口的详细文档（描述、继承、方法摘要）",
  {
    ns: z.enum(["pase", "wfci"]).describe("文档命名空间"),
    className: z.string().describe("类名或全名 (e.g., ServerAPI 或 pe.pase.Task)")
  },
  async ({ ns, className }) => {
    const parser = ns === "pase" ? paseParser : wfciParser;
    const detail = await parser.getClassDetail(className);
    if (!detail) return { content: [{ type: "text", text: `❌ 找不到类: ${className} (在 ${ns} 文档中)` }] };

    const md = [
      `# [${ns.toUpperCase()}] Class: ${detail.fullName}`,
      `**Package**: ${detail.package}`,
    ];
    if (detail.inheritance) md.push(`**Inherits**: ${detail.inheritance.join(" -> ")}`);
    if (detail.interfaces) md.push(`**Implements**: ${detail.interfaces.join(", ")}`);
    md.push(`\n## Description\n${detail.description}`);
    md.push(`\n## Methods Summary`);
    detail.methods.forEach(m => {
      md.push(`- \`${m.signature}\` — ${m.shortDescription}`);
    });
    md.push(`\n💡 提示：使用 \`read_resource\` 并传入 \`mcp://docs/${ns}/method/${className}/{methodName}\` 获取具体方法参数详情。`);

    return { content: [{ type: "text", text: md.join("\n") }] };
  }
);


// ping — 连通性测试
server.tool(
  "ping",
  "测试 PDE Bridge 连接状态，返回延迟和版本信息",
  {},
  async () => {
    const status = await bridge.ping();
    const pid = process.pid;
    return {
      content: [{
        type: "text" as const,
        text: [
          status.connected
            ? `✅ PDE Bridge 连通 (${config.pdeHost}:${config.pdePort})`
            : `❌ PDE Bridge 无法连接 (${config.pdeHost}:${config.pdePort})`,
          `延迟: ${status.latencyMs}ms`,
          `PID:  ${pid} (用于验证自重启)`,
          `响应: ${status.raw}`,
          !status.connected ? `\n💡 请确认 PDE (Java 客户端) 正在运行` : "",
        ].filter(Boolean).join("\n"),
      }],
    };
  }
);


// rebuild_server — 重新构建 MCP Server
server.tool(
  "rebuild_server",
  "重新构建 MCP Server（npm run build）。注意：此工具仅限开发调试。构建成功后，请请求人类手动重启 Antigravity 或重载 MCP 服务。",
  {
    confirm: z.literal("yes").describe("必须填 'yes' 确认"),
    isInternalTest: z.boolean().optional().describe("是否为内部开发测试"),
  },
  async ({ confirm: _, isInternalTest }) => {
    const serverRoot = new URL("../", import.meta.url).pathname.replace(/\/dist\/$/, "/").replace(/\/$/, "");
    
    if (!isInternalTest) {
       return {
         content: [{ type: "text", text: "⚠️ 为了系统稳定性，请请求人类协助执行此操作。Agent 不得在非开发模式下自主重启服务器。" }]
       };
    }

    return new Promise((resolve) => {
      execFile("npm", ["run", "build"], { cwd: serverRoot, shell: false }, (err, stdout, stderr) => {
        if (err) {
          resolve({
            isError: true,
            content: [{ type: "text" as const, text: `❌ Build 失败:\n${stderr || err.message}` }],
          });
          return;
        }

        resolve({
          content: [{ 
            type: "text" as const, 
            text: `✅ Build 成功！\n\n输出:\n${stdout}\n\n📢 [重要提示] 自动重启功能已禁用。请人类手动重启 Antigravity 或重载此 MCP 服务以应用更改。` 
          }]
        });
      });
    });
  }
);

// ─── 注册 Organization Tools (mcp://org/...) ───────────────────────────

/**
 * 递归获取组织节点的路径 (ID 路径 和 名称路径)
 * @param cache 可选的名称缓存，用于减少重复查询
 */
async function getOrgNodePath(
  id: string, 
  type: "user" | "dept" | "role" | "prjrole",
  nameCache: Map<string, string> = new Map()
) {
  const idPath: string[] = [];
  const namePath: string[] = [];
  let currentId = id;
  let currentType = type;
  const visited = new Set<string>();

  // 10层安全限制
  for (let i = 0; i < 10; i++) {
    if (!currentId || visited.has(currentId)) break;
    visited.add(currentId);

    let sql = "";
    if (currentType === "user") {
      // 人员不直接参与树形，需要先找其所属职务（取第一个）
      sql = `SELECT TOP 1 RoleID FROM Rol_Mem WHERE MemID = '${currentId}'`;
      const res = await executeQuery(sql);
      if (res.rows.length > 0) {
        idPath.unshift(currentId);
        // 获取用户名 (优先从缓存取)
        let userName = nameCache.get(currentId);
        if (!userName) {
          const userRes = await executeQuery(`SELECT UserName FROM Mem_GenInf WHERE MemID = '${currentId}'`);
          userName = String(userRes.rows[0]?.UserName || currentId);
          nameCache.set(currentId, userName);
        }
        namePath.unshift(userName);
        currentId = String(res.rows[0].RoleID);
        currentType = "role";
        continue;
      }
      break;
    } else if (currentType === "role") {
      idPath.unshift(currentId);
      let roleName = nameCache.get(currentId);
      let depId = "";
      
      const res = await executeQuery(`SELECT RoleName, DepID FROM Rol_GenInf WHERE RoleID = '${currentId}'`);
      if (res.rows.length > 0) {
        roleName = String(res.rows[0].RoleName);
        depId = String(res.rows[0].DepID);
        nameCache.set(currentId, roleName);
        namePath.unshift(roleName);
        currentId = depId;
        currentType = "dept";
        continue;
      }
      break;
    } else if (currentType === "dept") {
      idPath.unshift(currentId);
      let depName = nameCache.get(currentId);
      let parDepId = "";

      const res = await executeQuery(`SELECT DepName, ParDepID FROM Dep_GenInf WHERE DepID = '${currentId}'`);
      if (res.rows.length > 0) {
        depName = String(res.rows[0].DepName);
        parDepId = String(res.rows[0].ParDepID);
        nameCache.set(currentId, depName);
        namePath.unshift(depName);
        currentId = parDepId;
        if (!currentId || currentId === "NULL" || currentId === "0" || currentId === "1") break;
        continue;
      }
      break;
    } else {
      break;
    }
  }

  return {
    idPath: idPath.join("/"),
    namePath: namePath.join(" >> "),
  };
}

server.tool(
  "search_org",
  "模糊搜索组织架构（人员、部门、职务、专案职务）",
  {
    query: z.string().describe("名称、ID 或 LoginID"),
    type: z.enum(["user", "dept", "role", "prjrole", "all"]).default("all"),
  },
  async ({ query, type }) => {
    const results: any[] = [];
    const queryLimit = 5;
    let pathResolvedCount = 0;
    const nameCache = new Map<string, string>();

    // 1. 搜人
    if (type === "user" || type === "all") {
      const users = await executeQuery(`SELECT MemID, UserName, LoginID FROM Mem_GenInf WHERE MemID = '${query}' OR LoginID = '${query}' OR UserName LIKE '%${query}%'`);
      for (const u of users.rows) {
        const canResolve = pathResolvedCount < queryLimit;
        const paths = canResolve ? await getOrgNodePath(String(u.MemID), "user", nameCache) : { idPath: "(见详情)", namePath: "(见详情)" };
        if (canResolve) pathResolvedCount++;
        results.push({ type: "user", id: String(u.MemID), name: String(u.UserName), loginId: String(u.LoginID), ...paths });
      }
    }

    // 2. 搜部门
    if (type === "dept" || type === "all") {
      const depts = await executeQuery(`SELECT DepID, DepName FROM Dep_GenInf WHERE DepID = '${query}' OR DepName LIKE '%${query}%'`);
      for (const d of depts.rows) {
        const canResolve = pathResolvedCount < queryLimit;
        const paths = canResolve ? await getOrgNodePath(String(d.DepID), "dept", nameCache) : { idPath: "(见详情)", namePath: "(见详情)" };
        if (canResolve) pathResolvedCount++;
        results.push({ type: "dept", id: String(d.DepID), name: String(d.DepName), ...paths });
      }
    }

    // 3. 搜职务
    if (type === "role" || type === "all") {
      const roles = await executeQuery(`SELECT RoleID, RoleName FROM Rol_GenInf WHERE RoleID = '${query}' OR RoleName LIKE '%${query}%'`);
      for (const r of roles.rows) {
        const canResolve = pathResolvedCount < queryLimit;
        const paths = canResolve ? await getOrgNodePath(String(r.RoleID), "role", nameCache) : { idPath: "(见详情)", namePath: "(见详情)" };
        if (canResolve) pathResolvedCount++;
        results.push({ type: "role", id: String(r.RoleID), name: String(r.RoleName), ...paths });
      }
    }

    // 4. 搜专案职务
    if (type === "prjrole" || type === "all") {
      const prjRoles = await executeQuery(`SELECT PrjRolID, PrjRolName FROM PrjRol_GenInf WHERE PrjRolID = '${query}' OR PrjRolName LIKE '%${query}%'`);
      for (const pr of prjRoles.rows) {
        results.push({ type: "prjrole", id: pr.PrjRolID, name: pr.PrjRolName, idPath: pr.PrjRolID, namePath: pr.PrjRolName });
      }
    }

    return {
      content: [{
        type: "text",
        text: results.length > 0 ? JSON.stringify(results, null, 2) + "\n\n💡 提示：如需查看更详细字段 (SignLevel/JobLevel) 或成员列表，请使用 get_org_details。" : "未找到匹配结果。"
      }]
    };
  }
);

server.tool(
  "get_org_details",
  "获取组织节点的详细信息（包含职级、签核层级及下级/成员列表）",
  {
    id: z.string().describe("节点 ID"),
    type: z.enum(["user", "dept", "role", "prjrole"]),
  },
  async ({ id, type }) => {
    let details: any = {};
    let children: any[] = [];

    if (type === "user") {
      const res = await executeQuery(`SELECT * FROM Mem_GenInf WHERE MemID = '${id}'`);
      details = res.rows[0] || {};
      // 查找所属职务
      const roles = await executeQuery(`SELECT r.RoleID, r.RoleName FROM Rol_GenInf r JOIN Rol_Mem rm ON r.RoleID = rm.RoleID WHERE rm.MemID = '${id}'`);
      details.Roles = roles.rows;
    } else if (type === "role") {
      const res = await executeQuery(`SELECT * FROM Rol_GenInf WHERE RoleID = '${id}'`);
      details = res.rows[0] || {};
      // 查找成员
      const members = await executeQuery(`SELECT m.MemID, m.UserName, m.LoginID FROM Mem_GenInf m JOIN Rol_Mem rm ON m.MemID = rm.MemID WHERE rm.RoleID = '${id}'`);
      children = members.rows.map(m => ({ ...m, type: "user" }));
    } else if (type === "dept") {
      const res = await executeQuery(`SELECT * FROM Dep_GenInf WHERE DepID = '${id}'`);
      details = res.rows[0] || {};
      // 查找下级部门
      const subDepts = await executeQuery(`SELECT DepID, DepName FROM Dep_GenInf WHERE ParDepID = '${id}'`);
      // 查找部门下的职务
      const roles = await executeQuery(`SELECT RoleID, RoleName FROM Rol_GenInf WHERE DepID = '${id}'`);
      children = [
        ...subDepts.rows.map(d => ({ ...d, type: "dept" })),
        ...roles.rows.map(r => ({ ...r, type: "role" }))
      ];
    } else if (type === "prjrole") {
      const res = await executeQuery(`SELECT * FROM PrjRol_GenInf WHERE PrjRolID = '${id}'`);
      details = res.rows[0] || {};
      // 查找成员
      const members = await executeQuery(`SELECT m.MemID, m.UserName, m.LoginID FROM Mem_GenInf m JOIN PrjRol_Mem prm ON m.MemID = prm.MemID WHERE prm.PrjRolID = '${id}'`);
      children = members.rows.map(m => ({ ...m, type: "user" }));
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify({ details, children }, null, 2)
      }]
    };
  }
);

server.tool(
  "get_manager_chain",
  "追踪指定人员的向上汇报链（汇报线）",
  {
    memId: z.string().describe("人员 MemID"),
  },
  async ({ memId }) => {
    const chain: any[] = [];
    let currentId = memId;
    const visited = new Set<string>();

    for (let i = 0; i < 10; i++) {
        if (visited.has(currentId)) break;
        visited.add(currentId);

        const userRes = await executeQuery(`SELECT MemID, UserName, JobLevel FROM Mem_GenInf WHERE MemID = '${currentId}'`);
        if (userRes.rows.length === 0) break;
        const user = userRes.rows[0];

        // 获取下一级主管 (走 WFCI 接口)
        const nextRes = await bridge.execute(`(wfci.getNextManagerByID('${currentId}') || '') + ''`);
        const nextId = nextRes.success ? nextRes.value : null;

        chain.push({
            level: i,
            id: user.MemID,
            name: user.UserName,
            jobLevel: user.JobLevel,
            nextManagerId: nextId || "(TOP)"
        });

        if (!nextId || nextId === "null" || nextId === "" || nextId === currentId) break;
        currentId = nextId;
    }

    return {
      content: [{
        type: "text",
        text: JSON.stringify(chain, null, 2)
      }]
    };
  }
);

// ─── 注册 Workflow & SSO Tools ──────────────────────────────────────────

server.tool(
  "start_workflow",
  "启动新流程实例",
  {
    prjId: z.string().describe("专案 ID (e.g., PRJ_...)"),
    flowName: z.string().describe("流程定义名称"),
    initDataMap: z.record(z.any()).optional().describe("初始数据 Map (支持基本类型及数组/表格)"),
  },
  async ({ prjId, flowName, initDataMap }) => {
    // 构建 Rhino 脚本进行复杂对象转换
    const script = `
      (function() {
        var dataMap = new java.util.HashMap();
        var rawMap = ${JSON.stringify(initDataMap || {})};
        
        for (var key in rawMap) {
          var val = rawMap[key];
          if (Array.isArray(val)) {
            // 转换为 Vector<HashMap> (用于 Table)
            var vec = new java.util.Vector();
            for (var i = 0; i < val.length; i++) {
              var row = new java.util.HashMap();
              for (var k in val[i]) {
                row.put(k, val[i][k]);
              }
              vec.add(row);
            }
            dataMap.put(key, vec);
          } else {
            dataMap.put(key, val);
          }
        }
        
        var rootTaskId = wfci.createProcess('${prjId}', '${flowName}', dataMap);
        return rootTaskId;
      })();
    `;

    const res = await bridge.execute(script);
    return {
      content: [{
        type: "text",
        text: res.success ? `✅ 流程启动成功。RootTaskID: ${res.value}` : `❌ 启动失败: ${res.error}`
      }]
    };
  }
);

server.tool(
  "get_workflow_instance",
  "追踪流程实例状态与任务树",
  {
    rootTaskId: z.string().describe("根任务 ID"),
  },
  async ({ rootTaskId }) => {
    const sql = `
      SELECT TaskID, TaskName, TaskState, MemberID, RoleID, StartTime, EndTime, ProposerID, ProposerRoleID 
      FROM AFTask 
      WHERE RootTskID = '${rootTaskId}' 
      ORDER BY StartTime ASC
    `;
    const res = await executeQuery(sql);
    
    // 转换状态码
    const stateMap: Record<string, string> = {
      "0": "Initial",
      "1": "Ready (待办)",
      "2": "Running (处理中)",
      "3": "Completed (已完成)",
      "4": "Canceled (取消)",
      "5": "Suspended (暂停)"
    };

    const tasks = res.rows.map(t => ({
      ...t,
      StatusName: stateMap[String(t.TaskState)] || t.TaskState
    }));

    return {
      content: [{
        type: "text",
        text: JSON.stringify(tasks, null, 2)
      }]
    };
  }
);

server.tool(
  "generate_sso_url",
  "生成免密登录 (SSO) 跳转链接",
  {
    targetId: z.string().describe("目标 ID (TaskID, ProID 或 StandaloneAppID)"),
    targetType: z.enum(["task", "workflow", "standalone_app"]).describe("目标类型"),
    loginName: z.string().describe("要模拟登录的 LoginID (如 adm)"),
  },
  async ({ targetId, targetType, loginName }) => {
    let action = "";
    if (targetType === "task") action = `/eform.do?taskID=${targetId}`;
    else if (targetType === "workflow") action = `/APEform.do?action=create&freqapid=${targetId}`;
    else if (targetType === "standalone_app") action = `/apeform.do?freqAPID=${targetId}`;

    const script = `
      (function() {
        var params = "loginName=${loginName}&checkpass=false&LOGIN_FROM_MAIL=true&action=${action}";
        return Packages.com.flowring.util.common.SecurityURL.encode(params);
      })();
    `;

    const res = await bridge.execute(script);
    if (!res.success) {
      const errMsg = res.error ? (res.error.message || JSON.stringify(res.error)) : "Unknown error";
      return { content: [{ type: "text", text: `❌ SSO 生成失败: ${errMsg}` }] };
    }

    const ssoUrl = `http://localhost:8080/WebAgenda/SingleSignon.do?key=${res.value}`;
    
    return {
      content: [{
        type: "text",
        text: `🔗 SSO URL (有效期约 30s):\n${ssoUrl}`
      }]
    };
  }
);

server.tool(
  "search_standalone_app",
  "搜索独立应用程式 (Standalone Applications / MFP)",
  {
    query: z.string().describe("应用名称或 ID"),
  },
  async ({ query }) => {
    const sql = `
      SELECT FreID as FreqapID, Name as FreqapName, ArtID 
      FROM Freqap 
      WHERE FreID = '${query}' OR Name LIKE '%${query}%'
    `;
    const res = await executeQuery(sql);
    
    return {
      content: [{
        type: "text",
        text: JSON.stringify(res.rows, null, 2)
      }]
    };
  }
);

// pull_project — 全量同步
const pullProjectHandler = async ({ projectName }: { projectName: string }) => {
    const res = await bridge.execute(buildAllInOneJS(projectName));
    if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
    const data: AllInOneResult = JSON.parse(res.value || "{}");
    if ((data as any).error) throw new Error((data as any).error);

    const project = data.info.name;
    const prjPath = shadow.getProjectRoot(project);
    await fsPromises.mkdir(prjPath, { recursive: true });

    // 1. 基础元数据
    await fsPromises.writeFile(
      path.join(prjPath, "meta.yaml"),
      yaml.dump({ 
        id: data.info.id, 
        name: data.info.name, 
        start_node_id: data.info.start_node_id,
        entry_node_id: data.info.entry_node_id,
        pulledAt: new Date().toISOString() 
      }),
      "utf-8"
    );

    const stats = { written: 0, skippedManaged: 0, conflicts: 0, metadata: 0, pruned: 0 };
    const writtenDirs = new Set<string>();
    const writtenFiles = new Set<string>();

    /** 写入脚本辅助逻辑 */
    const writeScript = async (artifactType: string, nodePath: string, hook: string, code: string, nodeId?: string, itemName?: string) => {
      const hookKey = itemName ? `${itemName}${hook}` : hook;
      const uri = `mcp://pde-scripts/${encodeURIComponent(project)}/${encodeURIComponent(artifactType)}/${encodeURIComponent(nodePath)}/${encodeURIComponent(hookKey)}.js`;
      const target = parseResourceUri(uri);
      if (nodeId) target.nodeId = nodeId;
      const status = await shadow.getScriptSyncStatus(target);
      await fsPromises.appendFile(path.join(prjPath, "pull_debug.log"), `HOOK: ${nodePath}/${hook} (Managed: ${status.isManaged}, InSync: ${status.isInSync})\n`);
      const localPath = shadow.uriToLocalPath(target);
      
      writtenFiles.add(path.normalize(localPath));

      if (status.isManaged) {
        // 即使是已托管的文件，其所在的目录也必须标记为 written，否则会被 prune 删掉
        let currentDir = path.normalize(path.dirname(localPath));
        while (currentDir.length >= prjPath.length && currentDir.startsWith(prjPath)) {
          writtenDirs.add(currentDir);
          currentDir = path.dirname(currentDir);
        }

        if (status.isInSync) {
          stats.skippedManaged++;
          return; // ✅ 已由 MCP 托管且同步，保留本地 ES6 真源
        } else {
          stats.conflicts++;
          return; // ⚠️ 本地 ES6 已修改，禁止覆盖，需用户手动处理冲突
        }
      }

      // 未托管：直接写入 PDE 代码并初始化 sync_log
      const dir = path.dirname(localPath);
      await fsPromises.mkdir(dir, { recursive: true });
      
      // 记录所有父目录，防止被 prune 删掉
      let currentDir = path.normalize(dir);
      while (currentDir.length >= prjPath.length && currentDir.startsWith(prjPath)) {
        writtenDirs.add(currentDir);
        currentDir = path.dirname(currentDir);
      }

      await fsPromises.writeFile(localPath, code, "utf-8");
      stats.written++;

      // 注册到 sync_log，使其变为“托管”状态（虽然只是 ES3 级别）
      await shadow.updateSyncLog(target, {
        hash: ShadowFS.md5(code),
        syncedAt: new Date().toISOString(),
        sourceSize: Buffer.byteLength(code, "utf-8"),
        transpiledSize: Buffer.byteLength(code, "utf-8"),
        transformsApplied: ["none (pulled as ES3)"],
        hasSourceMap: false,
        previousHash: null,
        lastCacheCleared: null,
        nodeId: target.nodeId
      });
    };

    /** 写入 YAML 元数据辅助逻辑 */
    const writeYaml = async (nodeDir: string, filename: string, content: any) => {
      const fullDir = path.normalize(nodeDir);
      writtenDirs.add(fullDir);
      await fsPromises.mkdir(fullDir, { recursive: true });
      const fullPath = path.join(fullDir, filename);
      await fsPromises.writeFile(fullPath, yaml.dump(content, { schema: yaml.JSON_SCHEMA }), "utf-8");
      writtenFiles.add(path.normalize(fullPath));
      stats.metadata++;
    };

    // 2. 遍历拉取
    // 2.1 流程关卡 (Processes) - Tree Structure
    const processNodes = data.nodes.filter(n => n.table && n.table.includes("_GenInf") && n.type !== "Art");
    const nodeMap = new Map(data.nodes.map(n => [n.id, n]));
    const childrenMap = new Map<string, string[]>();
    for (const n of processNodes) {
      const pid = n.parentID || "ROOT";
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid)!.push(n.id);
    }

    const getPath = (nodeId: string, visitedPath: Set<string> = new Set()): string => {
      if (visitedPath.has(nodeId)) return "LOOP_DETECTED";
      visitedPath.add(nodeId);
      
      const node = nodeMap.get(nodeId);
      if (!node) return "Unknown";
      if (node.parentID === data.info.id || node.parentID === "ROOT" || node.parentID === "FreqAp" || !node.parentID) {
        return node.name;
      }
      return `${getPath(node.parentID, visitedPath)}/${node.name}`;
    };

    const writeProcessTree = async (parentId: string, currentPath: string, visited: Set<string> = new Set()) => {
      const children = childrenMap.get(parentId) || [];
      for (const nodeId of children) {
        if (visited.has(nodeId)) continue;
        visited.add(nodeId);
        
        const node = nodeMap.get(nodeId);
        if (!node) continue;
        const safeName = node.name.replace(/[\\/:*?"<>|]/g, "_");
        const nodeDir = path.join(currentPath, safeName);
        const nodePath = getPath(node.id);
        
        // 1.2 节点元数据 (YAML)
        const nodeMeta: any = { 
          id: node.id, 
          name: node.name, 
          type: node.type, 
          parentID: node.parentID,
          auto_exec: !!node.auto_exec,
          pro_sign: !!node.pro_sign,
          assign_policy: node.assign_policy || ""
        };
        
        const nodeScripts = data.processes[node.id];
        if (nodeScripts) {
          if (nodeScripts.entry_node_id) nodeMeta.entry_node_id = nodeScripts.entry_node_id;
          if (nodeScripts.exit_node_ids) nodeMeta.exit_node_ids = nodeScripts.exit_node_ids;
        }

        await writeYaml(nodeDir, "meta.yaml", nodeMeta);

        // 拓扑
        const routes_incoming = data.topology
          .filter(t => t.to === node.id)
          .map(t => {
            const fromNode = nodeMap.get(t.from);
            return { 
                from_node: t.from, 
                from_name: fromNode ? fromNode.name : (t.from === data.info.start_node_id ? "START" : "Unknown"), 
                trigger_state: t.label 
            };
          });

        // 如果是起始节点指向的第一个节点，且没有显式的 incoming，加一个标记
        if (data.info.start_node_id) {
           const isFirstNode = data.topology.some(t => t.from === data.info.start_node_id && t.to === node.id);
           if (isFirstNode && !routes_incoming.some(r => r.from_name === "START")) {
              routes_incoming.unshift({ from_node: data.info.start_node_id, from_name: "START", trigger_state: "AUTO" });
           }
        }

        const routes_outgoing = data.topology
          .filter(t => t.from === node.id)
          .map(t => {
            const toNode = nodeMap.get(t.to);
            let toName = "Unknown";
            if (toNode) toName = toNode.name;
            else if (t.to.indexOf("EndPRO") === 0) toName = "END";
            
            return { to_node: t.to, to_name: toName, trigger_state: t.label, coj_id: t.coj };
          });
        
        if (routes_incoming.length || routes_outgoing.length) {
          await writeYaml(nodeDir, "topology.yaml", { node_id: node.id, routes_incoming, routes_outgoing });
        }

        const scripts = data.processes[node.id];
        if (scripts) {
          const VALID_HOOKS = ['preAction', 'postAction', 'action', 'timeoutAction', 'dispatchAction', 'endConditionScript', 'startAction', 'endAction'];
          for (const hook in scripts) {
            let code = (scripts as any)[hook];
            if (typeof code === 'string' && code.trim().length > 0 && VALID_HOOKS.includes(hook)) {
              // 修正：如果代码看起来被双重转义了（包含 \" 和 \n 字符串），尝试恢复它
              if (code.includes('\\"') || code.includes('\\n')) {
                try {
                  // 这里简单处理常见的转义
                  code = code.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
                } catch(e) {}
              }
              // 修正：Process 节点的 action 脚本始终命名为 autoAction
              const finalHook = (hook === "action") ? "autoAction" : hook;
              await writeScript("流程", nodePath, finalHook, code, node.id);
            }
          }
        }
        
        await writeProcessTree(node.id, nodeDir, visited);
      }
    };

    const processesRoot = path.join(prjPath, "流程");
    writtenDirs.add(path.normalize(processesRoot));
    const visited = new Set<string>();
    // 在 Agentflow 中，顶层流程节点的 parentID 通常是专案 ID
    await writeProcessTree(data.info.id, processesRoot, visited);
    // 兜底：处理 parentID 为 ROOT 或空的孤立节点
    await writeProcessTree("ROOT", processesRoot, visited);
    if (data.info.id !== "FreqAp") await writeProcessTree("FreqAp", processesRoot, visited);

    // 2.2 表单与应用 (Forms / Mfp)
    for (const artId in data.forms) {
      const node = data.nodes.find(n => n.id === artId);
      if (!node) continue;
      const artifactType = node.type === "MultiFunction" || node.parentID === "FreqAp" ? "應用程式" : "表單";
      writtenDirs.add(path.normalize(path.join(prjPath, artifactType)));
      const nodePath = getPath(artId);
      const artDir = path.normalize(path.join(prjPath, artifactType, nodePath.replace(/[\\/:*?"<>|]/g, "_")));
      
      // 记录目录
      let currentDir = artDir;
      while (currentDir.length >= prjPath.length && currentDir.startsWith(prjPath)) {
        writtenDirs.add(currentDir);
        currentDir = path.dirname(currentDir);
      }
      
      const formData = data.forms[artId];
      await writeYaml(artDir, "meta.yaml", { id: node.id, name: node.name, type: node.type, parentID: node.parentID });
      
      // (字段处理保持不变...)
    if (formData.items.length) {
        const labels = formData.items.filter(i => {
          const type = (i.type || "").toLowerCase();
          const comp = (i.component || "").toLowerCase();
          const name = i.name.toLowerCase();
          const text = (i.text || "").trim();
          
          // 候选标签：必须是 Label 组件，且要么有意义的 text，要么名称不是默认的
          const isLabel = type === "label" || comp === "label" || name.includes("label") || name.includes("lbl");
          const isDefault = /^(label|lbl|textfield|button|panel|rectangle|line)\d+$/i.test(name);
          const hasMeaningfulText = text.length > 0 && !isDefault; // 如果文本跟名称一样通常是默认生成的
          
          return isLabel && (text.length > 0 || !isDefault);
        });

        const fields = formData.items.map(i => {
          const name = i.name.toLowerCase();
          const type = (i.type || "").toLowerCase();
          const comp = (i.component || "").toLowerCase();
          const isLabel = type === "label" || comp === "label" || name.includes("label");
          
          const inferred = isLabel ? undefined : (() => {
            let minWeight = Infinity;
            let best: { text: string; id: string; name: string } | undefined = undefined;

            for (const lbl of labels) {
              if (lbl.id === i.id) continue;
              
              // 1. Grid-based distance (row/col)
              if (typeof i.row === 'number' && typeof lbl.row === 'number' && i.row === lbl.row) {
                 if (typeof i.col === 'number' && typeof lbl.col === 'number') {
                    const colDiff = i.col - lbl.col;
                    if (colDiff > 0 && colDiff < 3) { // 同一行且在左侧不远处
                        const w = colDiff * 10; 
                        if (w < minWeight) { 
                            minWeight = w; 
                            best = { text: lbl.text || lbl.name, id: lbl.id, name: lbl.name }; 
                        }
                    }
                 }
              }

              // 2. Pixel-based distance (fallback/combined)
              const icx = (i.x || 0) + (i.width || 0) / 2;
              const icy = (i.y || 0) + (i.height || 0) / 2;
              const lcx = (lbl.x || 0) + (lbl.width || 0) / 2;
              const lcy = (lbl.y || 0) + (lbl.height || 0) / 2;
              
              const dx = icx - lcx;
              const dy = icy - lcy;
              const dist = Math.sqrt(dx * dx + dy * dy);
              
              // 权重：优先左侧(dx>0)且水平对齐(|dy|小)
              let weight = 2.0;
              if (dx > 0 && Math.abs(dy) < 20) weight = 0.5; // 正左侧
              else if (dy > 0 && Math.abs(dx) < 20) weight = 0.8; // 正上方
              else if (dx > 0 && dy > 0) weight = 1.0; // 左上方

              const weightedDist = dist * weight;
              if (weightedDist < minWeight && dist < 400) {
                minWeight = weightedDist;
                best = { text: lbl.text || lbl.name, id: lbl.id, name: lbl.name };
              }
            }
            return best;
          })();

          return {
            id: i.id,
            name: i.name,
            text: i.text || undefined,
            type: i.type,
            db_info: i.db_info || undefined,
            bounds: [i.x, i.y, i.width, i.height],
            taborder: (i.taborder !== undefined && i.taborder !== -1) ? i.taborder : undefined,
            columns: i.columns || undefined,
            inferred_label: inferred ? { 
                text: (inferred as any).text, 
                label_id: (inferred as any).id, 
                label_name: (inferred as any).name 
            } : undefined
          };
        });

        await writeYaml(artDir, "fields.yaml", fields.filter(f => {
          const name = f.name.toLowerCase();
          const type = (f.type || "").toLowerCase();
          const exclude = ["rectangle", "line", "shape", "separator", "layerpane", "hline", "vline", "panel", "buttongroup"];
          return !exclude.some(e => name.includes(e) || type.includes(e));
        }));
      }

      if (formData.states.length) {
        await writeYaml(artDir, "states.yaml", formData.states);
      }

      if (formData.postJavaScript && formData.postJavaScript.trim().length > 0) {
        await writeScript(artifactType, nodePath, "postJavaScript", formData.postJavaScript, node.id);
      }

      // 写入 Artifact 级别的事件 (如 openFormAction)
      if (formData.events) {
        for (const hook in formData.events) {
          const code = formData.events[hook];
          if (code && code.trim().length > 0) {
            // 如果 hook 是 "btnSave.onclick"，则拆分出 itemName
            await writeScript(artifactType, nodePath, hook, code, node.id);
          }
        }
      }

      for (const item of formData.items) {
        for (const hook in item.events) {
          const code = item.events[hook];
          if (code && code.trim().length > 0) {
            await writeScript(artifactType, nodePath, hook, code, item.id);
          }
        }
      }
    }

    // 3. 清理孤儿文件 (Orphan Pruning) - 仅限托管目录
    const managedCategories = ["流程", "表單", "應用程式"];
    for (const cat of managedCategories) {
      const catPath = path.join(prjPath, cat);
      try {
        const entries = await fsPromises.readdir(catPath, { recursive: true, withFileTypes: true });
        // 倒序排列 entries，确保先删文件/子目录，再删父目录
        const sortedEntries = entries.sort((a, b) => b.name.length - a.name.length);
        
        for (const entry of sortedEntries) {
           const fullPath = path.normalize(path.join(entry.parentPath, entry.name));
           if (entry.isDirectory()) {
             if (!Array.from(writtenDirs).some(d => d === fullPath || d.startsWith(fullPath + path.sep))) {
                await fsPromises.rm(fullPath, { recursive: true, force: true });
                stats.pruned++;
             }
           } else {
             if (!writtenFiles.has(fullPath)) {
                await fsPromises.unlink(fullPath);
                stats.pruned++;
             }
           }
        }
      } catch (e) {
        // 目录可能不存在，跳过
      }
    }

    // 4. 更新 Shadow FS 元数据 (Ensure .mcp_metadata is correct)
    const metaDir = path.join(prjPath, ".mcp_metadata");
    await fsPromises.mkdir(metaDir, { recursive: true });
    await fsPromises.writeFile(
      path.join(metaDir, "manifest.json"),
      JSON.stringify({
        lastPull: new Date().toISOString(),
        stats: stats,
        writtenFiles: Array.from(writtenFiles).map(f => path.relative(prjPath, f))
      }, null, 2),
      "utf-8"
    );

    return {
      content: [{
        type: "text" as const,
        text: [
          `✅ 项目 '${project}' PULL 完成！`,
          `- 写入脚本: ${stats.written}`,
          `- 保护 ES6 源码 (跳过): ${stats.skippedManaged}`,
          `- 检测到本地冲突: ${stats.conflicts}`,
          `- 重建元数据 (YAML): ${stats.metadata}`,
          `- 清理孤儿文件: ${stats.pruned}`,
          stats.conflicts > 0 ? "\n请注意：冲突文件保留了你的本地 ES6 修改，PDE 的 ES3 代码已丢弃。" : ""
        ].join("\n")
      }]
    };
};

server.tool(
  "pull_project",
  "物理拉取整个专案到本地 projects/ 目录（含脚本、拓扑与元数据）。具有 ES6 真源保护功能。",
  { projectName: z.string().describe("专案 ID 或名称") },
  pullProjectHandler
);

// ─── 组件属性管理 (Inspection & Update) ─────────────────────────────────────────

const COMPONENT_SAFETY_RULES: Record<string, "SAFE" | "CAUTION" | "RISK"> = {
  // Always Safe
  "text": "SAFE",
  "UTF-8text": "SAFE",
  "name": "SAFE",
  "synopsis": "SAFE",
  "visible": "SAFE",
  "editable": "SAFE",
  "bounds": "SAFE",
  "limitFileCount": "SAFE",
  "limitFileSize": "SAFE",
  "limitAllFileSize": "SAFE",
  "attachedFileTypeList": "SAFE",
  "attachedFileTypeRestrict": "SAFE",
  "taborder": "SAFE",
  "tooltip": "SAFE",
  "isJsp": "CAUTION", // Changing this might affect rendering
  "dbtype": "RISK",   // Highly dangerous, affects DB schema
  "dbsize": "RISK",   // Highly dangerous, affects DB schema
  "id": "RISK",       // Item ID is a primary key, never touch
  "parent": "RISK",   // Layout hierarchy is sensitive
  "flowScript": "CAUTION", // Better use push_to_pde for scripts
};

server.tool(
  "inspect_component",
  "深度探测组件的所有原始属性，并提供修改安全性建议（适用于进阶元件设置）",
  {
    projectName: z.string().describe("专案名称"),
    artName:     z.string().describe("表单名称"),
    itemID:      z.string().describe("组件 ID 或名称 (如 ITEM1 或 TextField1)")
  },
  async ({ projectName, artName, itemID }) => {
    const res = await bridge.execute(buildInspectComponentJS({ prjName: projectName, artName, itemID }));
    if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
    
    const data = JSON.parse(res.value as string);
    if (data.error) return { isError: true, content: [{ type: "text", text: `❌ 探测失败：${data.error}` }] };

    const report: any[] = [];
    const props = data.properties || {};
    
    for (const key in props) {
      const safety = COMPONENT_SAFETY_RULES[key] || "CAUTION";
      report.push({
        key,
        value: props[key],
        safety,
        advice: safety === "SAFE" ? "✅ 明确安全" : (safety === "RISK" ? "⚠️ 高风险（建议 PDE 修改）" : "❔ 建议确认格式后修改")
      });
    }

    return {
      content: [{
        type: "text",
        text: `🔍 组件 [${data.name} (${data.id})] 属性报告 (Class: ${data.class}):\n\n` + 
              report.map(r => `[${r.safety}] ${r.key}: ${r.value} (${r.advice})`).join("\n")
      }]
    };
  }
);

server.tool(
  "update_component_property",
  "更新组件的特定属性（如文字、坐标、附件限制等）。执行后会自动保存专案并刷新 PDE。",
  {
    projectName: z.string().describe("专案名称"),
    artName:     z.string().describe("表单名称"),
    itemID:      z.string().describe("组件 ID 或名称"),
    key:         z.string().describe("属性键名 (如 limitFileCount, text, bounds)"),
    value:       z.string().describe("属性值 (注意格式，坐标应为 x,y,w,h)")
  },
  async ({ projectName, artName, itemID, key, value }) => {
    // Safety Check
    const safety = COMPONENT_SAFETY_RULES[key] || "CAUTION";
    if (safety === "RISK") {
      return { isError: true, content: [{ type: "text", text: `❌ 拒绝操作：属性 '${key}' 被标记为 [RISK]（高风险），出于安全考虑请在 PDE GUI 中手动修改。` }] };
    }

    const res = await bridge.execute(buildUpdateComponentPropertyJS({ prjName: projectName, artName, itemID, key, value }));
    if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");

    if (res.value === "SUCCESS") {
      return { content: [{ type: "text", text: `✅ 属性更新成功：[${itemID}] ${key} -> ${value}` }] };
    } else {
      return { isError: true, content: [{ type: "text", text: `❌ 更新失败：${res.value}` }] };
    }
  }
);

// export_project — 二进制导出
server.tool(
  "export_project",
  "将专案导出为二进制 .prj 文件（用于备份或跨环境迁移）",
  {
    projectName: z.string().describe("专案名称"),
    outPath:     z.string().describe("绝对路径，包含文件名 (e.g., /tmp/test.prj)"),
  },
  async ({ projectName, outPath }) => {
    const res = await bridge.execute(buildExportProjectJS(projectName, outPath));
    if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
    
    if (res.value === "SUCCESS") {
      return { content: [{ type: "text", text: `✅ 导出成功：${outPath}` }] };
    } else {
      return { isError: true, content: [{ type: "text", text: `❌ 导出失败：${res.value}` }] };
    }
  }
);

// ─── 启动 ─────────────────────────────────────────────────────────────────────

async function main() {
  if (process.argv.length > 2) {
    const toolName = process.argv[2];
    console.error(`[CLI Mode] Executing tool: ${toolName}`);
    
    if (toolName === "pull_project") {
      const projectName = process.argv[3];
      if (!projectName) {
        console.error("Usage: node dist/index.js pull_project <projectName>");
        process.exit(1);
      }
      try {
        const result = await pullProjectHandler({ projectName });
        console.log(JSON.stringify(result, null, 2));
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "push_to_pde") {
      const uri = process.argv[3];
      const codePath = process.argv[4];
      if (!uri || !codePath) {
        console.error("Usage: node dist/index.js push_to_pde <uri> <codePath>");
        process.exit(1);
      }
      try {
        const code = fs.readFileSync(codePath, "utf-8");
        const result = await executePushPipeline({ resourceUri: uri, code, clearCacheAfterPush: true, dryRun: false }, bridge, shadow);
        console.log(JSON.stringify(result, null, 2));
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "test_rhino_code") {
      const codePath = process.argv[3];
      const mockDataJson = process.argv[4] || "{}";
      const target = (process.argv[5] as "pase" | "tomcat") || "pase";
      if (!codePath) {
        console.error("Usage: node dist/index.js test_rhino_code <codePath> [mockDataJson] [target]");
        process.exit(1);
      }
      try {
        const code = fs.readFileSync(codePath, "utf-8");
        const mockDataMap = JSON.parse(mockDataJson);
        const result = { success: false, message: "test_rhino_code handler not found" };        console.log(JSON.stringify(result, null, 2));
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "sql_query") {
      const sql = process.argv[3];
      const format = (process.argv[4] as "table" | "json") || "json";
      if (!sql) {
        console.error("Usage: node dist/index.js sql_query <sql> [format]");
        process.exit(1);
      }
      try {
        const result = await executeQuery(sql);
        if (format === "table") {
          console.log(formatAsTable(result.rows));
        } else {
          console.log(JSON.stringify(result.rows, null, 2));
        }
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "list_projects") {
      try {
        const result = await listProjectsHandler();
        console.log(JSON.stringify(result, null, 2));
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "search_pase_docs") {
      const query = process.argv[3];
      if (!query) {
        console.error("Usage: node dist/index.js search_pase_docs <query>");
        process.exit(1);
      }
      try {
        const results = await paseParser.searchClasses(query);
        const hint = [
          "⚠️ Agent 必读：Rhino 环境全局变量映射与注入准则",
          "  - Tomcat (Web 表单) 环境：",
          "    * FormAPI  → Form   (Interface) - 仅在表单 Action/Component Action 注入",
          "    * ClientAPI → Client (Interface) - 仅在 Tomcat 端的 Rhino 环境注入",
          "  - PASE (Server 端) 环境：",
          "    * ServerAPI → Server (Interface) - PASE 环境全局注入（含定时任务、全局脚本）",
          "    * Task      → MyTask (Class)     - 仅在节点 Action (Pre/Post/Action) 注入",
          "  - 变量引用：必须直接使用上述变量名。严禁使用类名全称（如 pe.pase.FormAPI）引用。",
          "  - 优先级：Rhino 开发优先参考 PASE Docs，非定制 Java 不参考 WFCI Docs。",
          ""
        ].join("\n");
        console.log(hint);
        if (results.length === 0) {
          console.log("No matches found in PASE docs.");
        } else {
          console.log(`Found ${results.length} classes:`);
          results.forEach(r => console.log(`- [${r.type}] ${r.fullName}`));
        }
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "search_wfci_docs") {
      const query = process.argv[3];
      if (!query) {
        console.error("Usage: node dist/index.js search_wfci_docs <query>");
        process.exit(1);
      }
      try {
        const results = await wfciParser.searchClasses(query);
        const warning = [
          "⚠️ 注意：WFCI (Workflow Command Interface) 是用于外部 Java RMI 的命令接口。",
          "⚠️ 使用准则：",
          "  - 标准 Rhino 脚本开发应优先参考 PASE 接口，避免跨进程调用开销。",
          "  - 核心入口类：si.wfinterface.WFCI, si.wfinterface.WCCI, si.WFCIFactory",
          "  - 使用场景：外部系统集成、独立的 Java 管理工具开发。",
          ""
        ].join("\n");
        console.log(warning);
        if (results.length === 0) {
          console.log("No matches found in WFCI docs.");
        } else {
          console.log(`Found ${results.length} classes:`);
          results.forEach(r => console.log(`- [${r.type}] ${r.fullName}`));
        }
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else if (toolName === "inspect_doc") {
      const ns = process.argv[3] as "pase" | "wfci";
      const className = process.argv[4];
      if (!ns || !className) {
        console.error("Usage: node dist/index.js inspect_doc <ns> <className>");
        process.exit(1);
      }
      try {
        const parser = ns === "pase" ? paseParser : wfciParser;
        const detail = await parser.getClassDetail(className);
        if (!detail) {
          console.error(`Class ${className} not found in ${ns} docs.`);
          process.exit(1);
        }
        console.log(`# [${ns.toUpperCase()}] Class: ${detail.fullName}`);
        console.log(`Package: ${detail.package}`);
        if (detail.inheritance) console.log(`Inherits: ${detail.inheritance.join(" -> ")}`);
        if (detail.interfaces) console.log(`Implements: ${detail.interfaces.join(", ")}`);
        console.log(`\nDescription:\n${detail.description}`);
        console.log(`\nMethods Summary:`);
        detail.methods.forEach(m => console.log(`- ${m.signature} -- ${m.shortDescription}`));
        process.exit(0);
      } catch (e) {
        console.error("CLI Execution failed:", e);
        process.exit(1);
      }
    } else {
      console.error(`Unsupported CLI tool: ${toolName}`);
      process.exit(1);
    }
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Agentflow MCP Server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});

// stderr 不影响 MCP stdio 通信，可安全用于日志
console.error(`[agentflow-mcp] Server ready`);
console.error(`[agentflow-mcp] PDE Bridge: ${config.pdeHost}:${config.pdePort}`);
console.error(`[agentflow-mcp] Projects root: ${config.projectsRoot}`);
