// src/resources/pde-resource.ts
// Virtual File System — ES6-First 智能路由
//
// 读取优先级：
//   1. sync_log 有记录 + 本地文件 hash 匹配 → 返回 ES6 源码 (最高质量)
//   2. sync_log 有记录 + hash 不匹配 → 返回本地 ES6 + "MODIFIED" 警告
//   3. sync_log 无记录 → 从 PDE 拉取 ES3 + 建议推送提示

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../core/pde-bridge.js";
import { ShadowFS, type UriParseResult } from "../core/shadow-fs.js";
import {
  buildAllInOneJS, buildListProjectsJS,
  type AllInOneResult, type ProcessScripts, type FormData,
} from "../core/pde-templates.js";

// ─── URI 解析 ─────────────────────────────────────────────────────────────────


const URI_SCHEME = "mcp://pde-scripts";

/**
 * 解析虚拟 URI 为结构化对象
 */
export function parseResourceUri(uri: string): UriParseResult {
  return parseLibraryUri(uri) || parseProjectUri(uri);
}

function parseLibraryUri(uri: string): UriParseResult | null {
  // 匹配全局 Library: mcp://pde-scripts/library/{fullPath}.js
  // 例如：mcp://pde-scripts/library/com/carrefour/sup/ReasonManager.js
  const match = uri.match(
    /^mcp:\/\/pde-scripts\/library\/(.+)\/([^/]+?)(?:\.js)?$/
  );
  if (!match) return null;

  const [, packagePath, className] = match.map(decodeURIComponent);
  return {
    project: "library",
    artifactType: "AF_ScriptLibrary",
    nodePath: packagePath.replace(/\//g, "."), // 转为包名 com.carrefour.sup
    hook: className,                           // ReasonManager
  };
}

function parseProjectUri(uri: string): UriParseResult {
  // 匹配常规 Project Artifact: mcp://pde-scripts/{project}/{artifactType}/{nodePath}/{hook}.js
  const match = uri.match(
    /^mcp:\/\/pde-scripts\/([^/]+)\/([^/]+)\/(.+)\/([^/]+?)(?:\.js)?$/
  );
  if (match) {
    const [, project, artifactType, nodePath, rawHook] = match.map(decodeURIComponent);
    let itemName: string | undefined;
    let hook = rawHook;

    // 强健解析：支持 $ (新规范) 或 . (旧数据)
    if ((artifactType === "表單" || artifactType === "應用程式") && (rawHook.includes("$") || rawHook.includes("."))) {
      const separator = rawHook.includes("$") ? "$" : ".";
      const parts = rawHook.split(separator);
      itemName = parts[0];
      hook = parts[1];
    }

    return { project, artifactType, nodePath, itemName, hook };
  }

  throw new Error(
    `无效的 Resource URI: ${uri}\n` +
    `期望格式：\n` +
    `  - 專案：mcp://pde-scripts/{project}/{表單|流程關卡|應用程式}/{nodePath}/{hook}.js\n` +
    `  - 函式庫：mcp://pde-scripts/library/{package/path}/{ClassName}.js`
  );
}

// ─── Resource 注册 ────────────────────────────────────────────────────────────

export function registerResources(
  server: McpServer,
  bridge: PDEBridge,
  shadow: ShadowFS
): void {
  // ── LIST: 列出专案所有脚本 URI ──────────────────────────────────────────────
  server.resource(
    "pde-scripts-list",
    new ResourceTemplate(`${URI_SCHEME}/{project}`, { list: undefined }),
    async (_uri, vars) => {
      const project = decodeURIComponent(String(vars.project));
      const res = await bridge.execute(buildAllInOneJS(project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      const syncLog = await shadow.readSyncLog(project);
      const listings = flattenProjectToListings(data, project, syncLog);

      return {
        contents: listings.map(e => ({
          uri: e.uri,
          mimeType: "application/javascript",
          text: e.summary,
        })),
      };
    }
  );

  // ── READ: 单文件精确读取（ES6-First 路由）──────────────────────────────────
  server.resource(
    "pde-script-file",
    new ResourceTemplate(`${URI_SCHEME}/{project}/{type}/{node}/{hook}`, { list: undefined }),
    async (uri, vars) => {
      const target = parseResourceUri(uri.href);

      // ─ 路径 A：查询 sync_log ──────────────────────────────────────────────
      const syncLog = await shadow.readSyncLog(target.project);
      const logKey = shadow.syncLogKey(target);
      const logEntry = syncLog[logKey];

      if (logEntry) {
        const localPath = shadow.uriToLocalPath(target);
        const localCode = await shadow.readIfExists(localPath);

        if (localCode !== null) {
          const localHash = ShadowFS.md5(localCode);

          if (localHash === logEntry.hash) {
            // ✅ 本地 ES6 源码与 PDE 同步，返回高质量 ES6 代码
            return {
              contents: [{
                uri: uri.href,
                mimeType: "application/javascript",
                text: buildEs6Header(logEntry) + "\n\n" + localCode,
              }],
            };
          } else {
            // ⚠️ 本地代码已被修改但尚未推送
            return {
              contents: [{
                uri: uri.href,
                mimeType: "application/javascript",
                text: buildModifiedHeader(logEntry) + "\n\n" + localCode,
              }],
            };
          }
        }
      }

      // ─ 路径 B：无本地记录或文件不存在，从 PDE 拉取 ES3 ─────────────────
      const res = await bridge.execute(buildAllInOneJS(target.project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      const es3Code = extractScriptFromData(data, target);
      if (!es3Code) throw new Error(`Script not found: ${uri.href}`);

      return {
        contents: [{
          uri: uri.href,
          mimeType: "application/javascript",
          text: buildPdeFetchedHeader() + "\n\n" + es3Code,
        }],
      };
    }
  );
}

/** 辅助函数：将拉取的专案全量数据转换为 Resource 列表 */
function flattenProjectToListings(
  data: AllInOneResult,
  project: string,
  syncLog: Record<string, SyncLogEntry>
): { uri: string; summary: string }[] {
  const listings: { uri: string; summary: string }[] = [];

  const nodeMap = new Map(data.nodes.map(n => [n.id, n]));
  const getPath = (nodeId: string): string => {
    const node = nodeMap.get(nodeId);
    if (!node) return "Unknown";
    // 如果 parent 是项目 ID 或 ROOT，则它是根节点
    if (node.parentID === data.info.id || node.parentID === "ROOT" || node.parentID === "FreqAp") {
      return node.name;
    }
    return `${getPath(node.parentID)}/${node.name}`;
  };

  const buildUri = (type: string, path: string, hook: string) =>
    `${URI_SCHEME}/${encodeURIComponent(project)}/${encodeURIComponent(type)}/${encodeURIComponent(path)}/${encodeURIComponent(hook)}.js`;

  const getSummary = (type: string, path: string, hook: string) => {
    const key = `${type}/${path}/${hook}`;
    const entry = syncLog[key];
    return entry
      ? `// [本地 ES6 源码可用 — 最后同步: ${entry.syncedAt}]\n// 读取此 URI 将返回 ES6 源码`
      : `// [仅 PDE 远端版本可用 — ES3 编译产物]`;
  };

  // 1. 流程节点
  for (const nodeId in data.processes) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;
    const nodePath = getPath(nodeId);
    const scripts = data.processes[nodeId];
    for (const hook in scripts) {
      const code = (scripts as any)[hook];
      if (code && typeof code === "string" && code.trim().length > 0) {
        listings.push({
          uri: buildUri("流程關卡", nodePath, hook),
          summary: getSummary("流程關卡", nodePath, hook),
        });
      }
    }
  }

  // 2. 表单与应用
  for (const artId in data.forms) {
    const node = nodeMap.get(artId);
    if (!node) continue;
    const nodePath = getPath(artId);
    const formData = data.forms[artId];
    const type = node.type === "Mfp" || node.parentID === "FreqAp" ? "應用程式" : "表單";

    if (formData.postJavaScript && formData.postJavaScript.trim().length > 0) {
      listings.push({
        uri: buildUri(type, nodePath, "postJavaScript"),
        summary: getSummary(type, nodePath, "postJavaScript"),
      });
    }

    for (const item of formData.items) {
      for (const hook in item.events) {
        const code = item.events[hook];
        if (code && typeof code === "string" && code.trim().length > 0) {
          const hookKey = `${item.name}$${hook}`;
          listings.push({
            uri: buildUri(type, nodePath, hookKey),
            summary: getSummary(type, nodePath, hookKey),
          });
        }
      }
    }
  }

  return listings;
}

// ─── 辅助函数 ─────────────────────────────────────────────────────────────────

/** 从 AllInOneResult 中按 UriParseResult 提取对应的脚本代码 */
export function extractScriptFromData(
  data: AllInOneResult,
  target: UriParseResult
): string | null {
  const nodeMap = new Map(data.nodes.map(n => [n.id, n]));
  const getPath = (nodeId: string): string => {
    const node = nodeMap.get(nodeId);
    if (!node) return "Unknown";
    if (node.parentID === data.info.id || node.parentID === "ROOT" || node.parentID === "FreqAp") {
      return node.name;
    }
    return `${getPath(node.parentID)}/${node.name}`;
  };

  // 查找对应的节点 ID，通过比对全路径
  let matchedNodeId: string | undefined;
  for (const nodeId of nodeMap.keys()) {
    if (getPath(nodeId) === target.nodePath) {
      matchedNodeId = nodeId;
      break;
    }
  }

  if (!matchedNodeId) return null;

  if (target.artifactType === "流程關卡") {
    const proc = data.processes[matchedNodeId];
    const val = proc?.[target.hook as keyof typeof proc];
    return (typeof val === "string") ? val : null;
  } else {
    // 表單 / 應用程式
    const form = data.forms[matchedNodeId] as FormData | undefined;
    if (!form) return null;

    if (target.hook === "postJavaScript") return form.postJavaScript || null;

    // 在 items 中查找 event
    for (const item of form.items) {
      if (item.events[target.hook]) return item.events[target.hook];
    }
    return null;
  }
}

// ─── 注释头生成（供 AI 识别 Resource 的同步状态）──────────────────────────────

import type { SyncLogEntry } from "../core/shadow-fs.js";

function buildEs6Header(entry: SyncLogEntry): string {
  return [
    `// ✅ [ES6 Source — In Sync with PDE]`,
    `// Last synced: ${entry.syncedAt}`,
    `// Transforms applied on push: ${entry.transformsApplied.join(", ") || "none"}`,
    `// 编辑此文件后，使用 push_to_pde 工具同步到 PDE 数据库`,
  ].join("\n");
}

function buildModifiedHeader(entry: SyncLogEntry): string {
  return [
    `// ⚠️ [ES6 Source — MODIFIED LOCALLY, NOT YET PUSHED]`,
    `// 本地代码已修改，但尚未通过 push_to_pde 同步`,
    `// PDE 数据库中运行的是上次同步版本（${entry.syncedAt}）`,
    `// 请尽快执行 push_to_pde 使两者保持一致`,
  ].join("\n");
}

function buildPdeFetchedHeader(): string {
  return [
    `// ⚡ [ES3 — Fetched from PDE, no local ES6 version]`,
    `// 此脚本尚未通过 MCP Server 推送过，显示的是 PDE 中的 ES3 原始代码`,
    `// 建议：读取后在本地修改（ES6 语法），再通过 push_to_pde 建立本地存档`,
  ].join("\n");
}
