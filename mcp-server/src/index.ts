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
import { registerPushTool } from "./tools/push-tool.js";
import {
  buildListProjectsJS,
  buildAllInOneJS,
  buildExportProjectJS,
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
  paseDocRoot:   process.env.PDE_DOC_ROOT    ?? "/Users/kristian/Developer/pde/help/API",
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
  new ResourceTemplate("docs/{ns}/class/{className}", { list: undefined }),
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
  new ResourceTemplate("docs/{ns}/method/{className}/{methodName}", { list: undefined }),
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

// list_projects — 列出所有 PDE 专案
server.tool(
  "list_projects",
  "列出 PDE 客户端中所有加载的专案 (Discovery Phase: Start here)",
  {},
  async () => {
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
  }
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

// test_rhino_code — 远程执行测试
server.tool(
  "test_rhino_code",
  [
    "在 PASE/Tomcat Rhino 环境中远程执行 JS 代码片段（用于单元测试）",
    "自动进行 Babel ES3 降级，返回执行结果或结构化错误",
  ].join("\n"),
  {
    code:    z.string().describe("要执行的 JS 代码（支持 ES6+，自动降级）"),
    mockDataMap: z.record(z.string(), z.string()).optional()
      .describe("模拟 dataMap 键值对"),
    targetFunc: z.string().optional()
      .describe("要调用的函数名（不填则执行整个脚本）"),
  },
  async ({ code, mockDataMap, targetFunc }) => {
    // Babel 降级（如失败则 fallback 到原始代码并记录警告）
    // 注意：PDE 内置的是旧版 Rhino，本身不支持 ES6，
    //        Babel 失败时直接发送原始代码会导致 Rhino 报语法错误，
    //        但这样至少能从工具层返回，而不是框架层崩溃。
    let transpiledCode = code;
    let babelWarning = "";
    try {
      const result = await transpileForRhino(code, { sourceMap: true });
      transpiledCode = result.transpiledCode;
    } catch (babelErr: unknown) {
      const msg = babelErr instanceof Error ? babelErr.message : String(babelErr);
      babelWarning = `\n⚠️ Babel 降级失败（代码已原样发送，若包含 ES6 语法可能在旧版 Rhino 报错）: ${msg.split("\n")[0]}`;
    }
    const b64Source = Buffer.from(transpiledCode).toString("base64");

    const mockDataJson = JSON.stringify(mockDataMap || {});
    const targetFuncStr = targetFunc || "null";

    // 构建 High-Fidelity Mock Wrapper
    const wrapper = `
    (function() {
        var dataMap = new java.util.HashMap();
        var rawArgs = ${mockDataJson};
        for (var key in rawArgs) { dataMap.put(key, rawArgs[key]); }

        var CONTEXT = {
            addInfoLog: function(s) { java.lang.System.out.println("[TEST-INFO] " + s); },
            addErrLog: function(s) { java.lang.System.err.println("[TEST-ERR] " + s); },
            addWarningLog: function(s) { java.lang.System.out.println("[TEST-WARN] " + s); }
        };

        var Server = {
            addInfoLog: function(s) { CONTEXT.addInfoLog(s); },
            addErrLog: function(s) { CONTEXT.addErrLog(s); },
            addDebugLog: function(s) { java.lang.System.out.println("[TEST-DEBUG] " + s); },
            addWarningLog: function(s) { CONTEXT.addWarningLog(s); },
            getMember: function(id) { return { isResign: function() { return false; }, isDeniedLogin: function() { return false; } }; }
        };

        var MyTask = { getInstanceID: function() { return "TASK-MOCK-001"; } };

        var b64Str = "${b64Source}";
        var decoded = "";
        try {
            decoded = new java.lang.String(java.util.Base64.getDecoder().decode(b64Str), "UTF-8");
        } catch (e) {
            try {
                decoded = new java.lang.String(new Packages.sun.misc.BASE64Decoder().decodeBuffer(b64Str), "UTF-8");
            } catch (e2) {
                throw new Error("Base64 decoding failed: " + e2.toString());
            }
        }
        eval(decoded + "");

        var __targetFn = "${targetFuncStr}";
        if (__targetFn !== "null") {
            var __fn;
            try { __fn = eval(__targetFn); } catch(e) { __fn = null; }
            if (typeof __fn === "function") {
                return "RESULT: " + __fn(dataMap) + "\\nDATAMAP: " + dataMap.toString();
            } else {
                return "RESULT: [targetFunc '" + __targetFn + "' not found after eval]\\nDATAMAP: " + dataMap.toString();
            }
        } else {
             return "RESULT: Script executed successfully (global).\\nDATAMAP: " + dataMap.toString();
        }
    })()`.replace(/\n/g, " ");

    const res = await bridge.execute(wrapper);

    if (res.success) {
      const outputLines = [];
      if (res.stdout && res.stdout.length > 0) {
        outputLines.push("=== STDOUT ===", ...res.stdout, "==============");
      }
      if (res.value) {
        outputLines.push(res.value);
      }
      if (babelWarning) outputLines.push(babelWarning);
      return {
        content: [{ type: "text" as const, text: outputLines.join("\n") || "No output" }],
      };
    } else {
      // 从结构化 JSON 抛错中构建基础报错文本（兼容既有 parseRhinoError 流水线提取 ES6 行号）
      const err = res.error;
      if (err) {
        // 重建一个包含原始 (script#0)#line 的堆栈，喂给旧版的 RegExp 反溯
        const rawOutput = `${err.type}: ${err.message}\n${err.rhinoScriptStack || ""}\n(script#0)#${err.rhinoLineNumber}`;
        const rhinoErr = await parseRhinoError(rawOutput, code, transpiledCode);
        
        if (rhinoErr) {
          return {
            isError: true,
            content: [
              { type: "text" as const, text: formatRhinoError(rhinoErr) },
              { type: "text" as const, text: JSON.stringify(err, null, 2) },
            ],
          };
        }
      }
      return {
        isError: true,
        content: [{ type: "text" as const, text: `Execution failed: ${err ? err.message : "Unknown error"}` }],
      };
    }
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
  "搜索 PASE (Rhino 脚本环境) 类名与方法 (e.g., ServerAPI, dataMap)",
  { query: z.string().describe("搜索关键词") },
  async ({ query }) => {
    const results = await paseParser.searchClasses(query);
    if (results.length === 0) return { content: [{ type: "text", text: "No matches found in PASE docs." }] };
    const text = results.map(r => `- ${r.fullName} (mcp://docs/pase/class/${r.fullName})`).join("\n");
    return { content: [{ type: "text", text: `Found ${results.length} classes:\n${text}` }] };
  }
);

// search_wfci_docs — 搜索 WFCI (Java External API) 文档
server.tool(
  "search_wfci_docs",
  "搜索 WFCI (外部 Java RMI 接口) 类名与方法 (e.g., WFCI, TaskManager)",
  { query: z.string().describe("搜索关键词") },
  async ({ query }) => {
    const results = await wfciParser.searchClasses(query);
    if (results.length === 0) return { content: [{ type: "text", text: "No matches found in WFCI docs." }] };
    const text = results.map(r => `- ${r.fullName} (mcp://docs/wfci/class/${r.fullName})`).join("\n");
    return { content: [{ type: "text", text: `Found ${results.length} classes:\n${text}` }] };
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


// rebuild_server — 重新构建并重启 MCP Server
server.tool(
  "rebuild_server",
  "重新构建 MCP Server（npm run build），构建成功后退出进程由 Antigravity 自动重启",
  {
    confirm: z.literal("yes").describe("必须填 'yes' 确认"),
  },
  async ({ confirm: _ }) => {
    const serverRoot = new URL("../", import.meta.url).pathname.replace(/\/dist\/$/, "/").replace(/\/$/, "");
    const oldPid = process.pid;

    return new Promise((resolve) => {
      execFile("npm", ["run", "build"], { cwd: serverRoot, shell: false }, (err, stdout, stderr) => {
        if (err) {
          resolve({
            isError: true,
            content: [{ type: "text" as const, text: `❌ Build 失败:\n${stderr || err.message}` }],
          });
          return;
        }

        // 核心优化：通过修改配置文件触发 Supervisor 重启 (Elegant Restart)
        let configBumped = false;
        try {
          if (fs.existsSync(config.mcpConfigPath)) {
            const cfg = JSON.parse(fs.readFileSync(config.mcpConfigPath, "utf-8"));
            // 兼容旧 key 和新 key 的逻辑
            const serverName = "agentflow-mcp";
            if (cfg.mcpServers && cfg.mcpServers[serverName]) {
              cfg.mcpServers[serverName].env = cfg.mcpServers[serverName].env || {};
              cfg.mcpServers[serverName].env.LAST_REBUILD = new Date().toISOString();
              fs.writeFileSync(config.mcpConfigPath, JSON.stringify(cfg, null, 2));
              configBumped = true;
            }
          }
        } catch (e) {
          console.error(`[rebuild] Failed to bump config: ${e}`);
        }

        const msg = [
          "✅ Build 成功！",
          `Old PID: ${oldPid}`,
          configBumped ? "🔄 已更新 mcp_config.json 触发 Supervisor 自动重启。" : "⏳ 配置文件未找到或更新失败，将尝试直接退出进程...",
          stdout.trim() ? `\n输出:\n${stdout.trim()}` : "",
          "\n💡 重启后请重新发起第一条消息以确认新版本已生效（PID 变动即为成功）。",
        ].join("\n");

        resolve({ content: [{ type: "text" as const, text: msg }] });

        setTimeout(() => process.exit(0), 500);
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
      return { content: [{ type: "text", text: `❌ SSO 生成失败: ${res.error}` }] };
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
      SELECT FreqapID, FreqapName, ArtID, RoleID 
      FROM Freqap_GenInf 
      WHERE FreqapID = '${query}' OR FreqapName LIKE '%${query}%'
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

// pull_project — 物理拉取专案脚手架与脚本
server.tool(
  "pull_project",
  "物理拉取整个专案到本地 projects/ 目录（含脚本、拓扑与元数据）。具有 ES6 真源保护功能。",
  {
    projectName: z.string().describe("专案 ID 或名称"),
  },
  async ({ projectName }) => {
    const res = await bridge.execute(buildAllInOneJS(projectName));
    if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
    const data: AllInOneResult = JSON.parse(res.value || "{}");
    if ((data as any).error) throw new Error((data as any).error);

    const project = data.info.name;
    const prjPath = path.join(config.projectsRoot, project);
    await fsPromises.mkdir(prjPath, { recursive: true });

    // 1. 基础元数据
    await fsPromises.writeFile(
      path.join(prjPath, "meta.yaml"),
      yaml.dump({ id: data.info.id, name: data.info.name, pulledAt: new Date().toISOString() }),
      "utf-8"
    );

    const stats = { written: 0, skippedManaged: 0, conflicts: 0, metadata: 0 };

    /** 写入脚本辅助逻辑 */
    const writeScript = async (artifactType: string, nodeName: string, hook: string, code: string) => {
      const uri = `mcp://pde-scripts/${encodeURIComponent(project)}/${encodeURIComponent(artifactType)}/${encodeURIComponent(nodeName)}/${encodeURIComponent(hook)}.js`;
      const target = parseResourceUri(uri);
      const status = await shadow.getScriptSyncStatus(target);
      const localPath = shadow.uriToLocalPath(target);

      if (status.isManaged) {
        if (status.isInSync) {
          stats.skippedManaged++;
          return; // ✅ 已由 MCP 托管且同步，保留本地 ES6 真源
        } else {
          stats.conflicts++;
          return; // ⚠️ 本地 ES6 已修改，禁止覆盖，需用户手动处理冲突
        }
      }

      // 未托管 (isManaged === false) 或文件不存在 -> 写入（覆盖旧版或创建新版）
      await fsPromises.mkdir(path.dirname(localPath), { recursive: true });
      await fsPromises.writeFile(localPath, code, "utf-8");
      stats.written++;
    };

    /** 写入 YAML 元数据辅助逻辑 */
    const writeYaml = async (nodeDir: string, filename: string, content: any) => {
      await fsPromises.mkdir(nodeDir, { recursive: true });
      await fsPromises.writeFile(path.join(nodeDir, filename), yaml.dump(content), "utf-8");
      stats.metadata++;
    };

    // 2. 遍历拉取
    // 2.1 流程关卡 (Processes)
    for (const nodeId in data.processes) {
      const node = data.nodes.find(n => n.id === nodeId);
      if (!node) continue;

      const nodeDir = path.join(prjPath, "流程關卡", `[${node.type}]${node.name.replace(/[\\/:*?"<>|]/g, "_")}`);
      await writeYaml(nodeDir, "meta.yaml", { id: node.id, name: node.name, type: node.type });

      // 拓扑
      const incoming = data.topology.filter(t => t.to === node.id).map(t => ({ from: t.from, label: t.label }));
      const outgoing = data.topology.filter(t => t.from === node.id).map(t => ({ to: t.to, label: t.label, coj: t.coj }));
      if (incoming.length || outgoing.length) {
        await writeYaml(nodeDir, "topology.yaml", { incoming, outgoing });
      }

      const scripts = data.processes[nodeId];
      for (const hook in scripts) {
        const code = (scripts as any)[hook];
        if (code && code.trim().length > 0) {
          await writeScript("流程關卡", node.name, hook, code);
        }
      }
    }

    // 2.2 表单与应用 (Forms / Mfp)
    for (const artId in data.forms) {
      const node = data.nodes.find(n => n.id === artId);
      if (!node) continue;
      const artifactType = node.type === "MultiFunction" ? "應用程式" : "表單";
      const artDir = path.join(prjPath, artifactType, node.name.replace(/[\\/:*?"<>|]/g, "_"));
      
      const formData = data.forms[artId];
      await writeYaml(artDir, "meta.yaml", { id: node.id, name: node.name, type: node.type });
      
      // 字段
      if (formData.items.length) {
        const fields = formData.items.map(itm => ({ id: itm.id, name: itm.name, type: itm.type, component: itm.component }));
        await writeYaml(artDir, "fields.yaml", fields);
      }

      // 状态 (仅限表单)
      if (formData.states.length) {
          await writeYaml(artDir, "states.yaml", formData.states);
      }

      // postJavaScript
      if (formData.postJavaScript && formData.postJavaScript.trim().length > 0) {
        await writeScript(artifactType, node.name, "postJavaScript", formData.postJavaScript);
      }

      // 表单子项事件
      for (const item of formData.items) {
        for (const hook in item.events) {
          const code = item.events[hook];
          if (code && code.trim().length > 0) {
            await writeScript(artifactType, node.name, hook, code);
          }
        }
      }
    }

    return {
      content: [{
        type: "text",
        text: [
          `✅ 项目 '${project}' PULL 完成！`,
          `- 写入脚本: ${stats.written}`,
          `- 保护 ES6 源码 (跳过): ${stats.skippedManaged}`,
          `- 检测到本地冲突 (由于 ES6 修改未同步): ${stats.conflicts}`,
          `- 重建元数据 (YAML): ${stats.metadata}`,
          stats.conflicts > 0 ? "\n请注意：冲突文件保留了你的本地 ES6 修改，PDE 的 ES3 代码已丢弃。" : ""
        ].join("\n")
      }]
    };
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
