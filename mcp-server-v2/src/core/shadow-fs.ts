import * as fsSync from "node:fs";
// src/core/shadow-fs.ts
// Shadow 文件系统管理 — 维护本地 projects/ 目录与 .mcp_metadata/

import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";

export interface UriParseResult {
  project: string;
  artifactType: string;
  nodePath: string; // 层级路径，如 "Parent/Child"
  nodeId?: string;
  itemName?: string; // 修正：支持组件名（用于 Form Item 事件）
  hook: string;
}

/**
 * 解析 MCP 资源 URI
 * 格式：mcp://pde-scripts/{project}/{artifactType}/{nodePath}/{hook}.js
 * 其中 hook 如果包含 $，则前部为 itemName
 */
export function parseResourceUri(uri: string): UriParseResult {
  let pathStr = uri;
  if (uri.startsWith("mcp://")) {
    try {
      const url = new URL(uri);
      pathStr = decodeURIComponent(url.pathname).replace(/^\/pde-scripts\//, "/").replace(/^\/+/, "");
    } catch (e) {
      pathStr = uri.replace(/^mcp:\/\/pde-scripts\//, "").replace(/^\/+/, "");
    }
  }
  pathStr = pathStr.replace(/^projects\//, "");
  const pathParts = pathStr.split("/");
  
  if (pathParts.length < 3) {
    throw new Error(`Invalid Resource URI: ${uri}`);
  }

  const project = pathParts[0];
  
  // 针对 library 的特殊处理：library 之后全都是包路径
  if (project === "library") {
    const lastPart = pathParts[pathParts.length - 1].replace(".js", "");
    return {
      project: "library",
      artifactType: "AF_ScriptLibrary",
      nodePath: pathParts.slice(1, pathParts.length - 1).join("/"),
      hook: lastPart
    };
  }

  if (pathParts.length < 4) {
    throw new Error(`Invalid Resource URI (Missing artifactType or hook): ${uri}`);
  }

  const artifactType = pathParts[1];
  let nodePath = pathParts.slice(2, pathParts.length - 1).join("/");
  
  // 3. 增强：剥离 nodePath 结尾可能存在的 rhino/browser 环境后缀
  // 因为 uriToLocalPath 会根据 hook 类型自动补全这些目录
  nodePath = nodePath.replace(/\/+(rhino|browser)$/, "");

  const lastPart = pathParts[pathParts.length - 1].replace(".js", "");

  let itemName: string | undefined;
  let hook = lastPart;

  if (lastPart.includes("$")) {
    const parts = lastPart.split("$");
    itemName = parts[0];
    hook = parts[1];
  }

  return {
    project,
    artifactType,
    nodePath,
    itemName,
    hook
  };
}


// ─── 类型定义 ─────────────────────────────────────────────────────────────────

export interface SyncLogEntry {
  hash: string;                    // ES6 源码的 MD5
  previousHash: string | null;
  syncedAt: string;                // ISO 8601
  sourceSize: number;              // ES6 字节数
  transpiledSize: number;          // ES3 字节数
  transformsApplied: string[];     // Babel 转译摘要
  hasSourceMap: boolean;
  lastCacheCleared: string | null; // 上次清缓存时间
  /** PDE 内部节点 ID（流程关卡节点使用；首次推送后缓存，避免每次 pull） */
  nodeId?: string;
}

export type SyncLog = Record<string, SyncLogEntry>;  // key = "artifactType/nodeName/hook"

// ─── 核心：原子写入 ───────────────────────────────────────────────────────────

/**
 * 原子写入 JSON 文件
 *
 * 策略：写入临时文件 → fs.rename()
 * POSIX rename(2) 在同一文件系统上是原子操作，
 * 即使进程崩溃也不会产生半写状态的 JSON 文件。
 *
 * 注意：若需要跨进程并发保护（多个 MCP Client 同时 push），
 * 可引入 proper-lockfile（参考 ROADMAP.md §6 陷阱说明）。
 */
export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  // 使用随机后缀防止进程间 tmp 文件名冲突
  const tmpPath = `${filePath}.tmp.${crypto.randomBytes(4).toString("hex")}`;
  const content = JSON.stringify(data, null, 2);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(tmpPath, content, "utf-8");
  await fs.rename(tmpPath, filePath); // 原子替换
}

// ─── ShadowFS 类 ─────────────────────────────────────────────────────────────

export class ShadowFS {
  constructor(private readonly projectsRoot: string) {}

  // ── URI → 本地路径映射 ──────────────────────────────────────────────────────

  /**
   * 将 UriParseResult 映射到本地 projects/ 的文件路径
   *
   * 映射规则（与 dev-cli.py §128-188 一致）：
   * - hook 以 "on" 开头 → browser/ 子目录
   * - hook == "postJavaScript" → browser/Form_Shared.js
   * - 其余 → rhino/ 子目录，文件名为 hook + ".js"
   */
  /** 获取项目的物理根目录（处理 library 重定向） */
  getProjectRoot(project: string): string {
    if (project === "library") {
      return path.join(path.dirname(this.projectsRoot), "library");
    }
    return path.join(this.projectsRoot, project);
  }

  get workspaceRoot(): string {
    return path.dirname(this.projectsRoot);
  }

  uriToLocalPath(t: UriParseResult): string {
    const BROWSER_EVENTS = ['onchange', 'onclick', 'onfocus', 'onkeypress', 'onmouseout', 'onmouseover', 'onload', 'onunload', 'onblur', 'onkeydown'];

    // 1. 函式庫
    if (t.artifactType === "AF_ScriptLibrary" || t.project === "library") {
      return path.join(this.workspaceRoot, "library", t.nodePath, t.hook + ".js");
    }

    // 2. 流程
    // 2. 流程
    if (t.artifactType === "流程" || t.artifactType === "流程關卡") {
      return path.join(this.projectsRoot, t.project, "流程", t.nodePath, t.itemName || "", t.hook + ".js");
    }

    // 3. 表單/應用
    const lowHook = t.hook.toLowerCase();
    const isBrowser = t.hook === "postJavaScript" || BROWSER_EVENTS.some(ev => lowHook.startsWith(ev));
    
    // 如果 nodePath 已包含 rhino/browser 子路径，则不再添加
    var subfolder = "";
    if (!/\b(rhino|browser)\b/.test(t.nodePath)) {
      subfolder = isBrowser ? "browser" : "rhino";
    }
    // 如果已包含，则不添加 subfolder，避免路径重复
    
    let filename = "";
    const rawItemName = (t.itemName || "").trim();
    const isFormRoot = /^(Form|FormLayerPane)$/i.test(rawItemName);
    const cleanItemName = isFormRoot ? "" : rawItemName;
    
    if (!cleanItemName) {
      filename = t.hook + ".js";
    } else {
      if (t.hook === "actionPerformed" || t.hook === "action") {
        // actionPerformed 时文件名保留 itemName$actionPerformed
        filename = cleanItemName + "$" + t.hook + ".js";
      } else if (t.hook === cleanItemName) {
        filename = cleanItemName + ".js";
      } else {
        filename = cleanItemName + "$" + t.hook + ".js";
      }
    }

    if (t.hook === "postJavaScript") filename = "Shared_UI.js";

    const section = (t.artifactType === "應用程式" || t.nodePath.includes("FreqAp")) ? "應用程式" : "表單";
    return path.join(this.projectsRoot, t.project, section, t.nodePath, subfolder, filename);
  }

  /** 返回 sync_log 中使用的 key */
  syncLogKey(t: UriParseResult): string {
    const prefix = t.itemName ? `${t.itemName}$` : "";
    return `${t.artifactType}/${t.nodePath}/${prefix}${t.hook}`;
  }

  // ── 文件读写 ─────────────────────────────────────────────────────────────────

  /** 读取文件，不存在时返回 null（不抛错） */
  async readIfExists(filePath: string): Promise<string | null> {
    try {
      return await fs.readFile(filePath, "utf-8");
    } catch (e: any) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  }

  /** 写入 ES6+ 源码到 projects/ 目录（Step 1 of Dual-Write） */
  async writeSource(filePath: string, code: string): Promise<void> {
    const dir = path.dirname(filePath);
    console.error(`[ShadowFS] writeSource: mkdir ${dir}`);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, code, "utf-8");
  }

  /**
   * 写入脚本并更新同步日志 (快捷方式)
   */
  async writeScript(project: string, filePath: string, code: string, nodeId?: string): Promise<void> {
    await this.writeSource(filePath, code);
    await this.initializeSyncLog(project, filePath, code, nodeId);
  }

  /**
   * 回滚本地文件到上一版本
   * @param previousCode null 表示文件在此次写入前不存在，回滚时应删除文件
   */
  async rollback(filePath: string, previousCode: string | null): Promise<void> {
    if (previousCode !== null) {
      await fs.writeFile(filePath, previousCode, "utf-8");
    } else {
      await fs.unlink(filePath).catch(() => {});
    }
  }

  // ── .mcp_metadata/ 管理 ──────────────────────────────────────────────────────

  /** 读取专案的 sync_log.json，不存在时返回空对象 */
  async readSyncLog(project: string): Promise<SyncLog> {
    const logPath = path.join(this.getProjectRoot(project), ".mcp_metadata", "sync_log.json");
    try {
      const content = await fs.readFile(logPath, "utf-8");
      return JSON.parse(content);
    } catch {
      return {};
    }
  }

  /** 原子更新 sync_log.json 中的单条记录（使用 atomicWriteJson） */
  async updateSyncLog(t: UriParseResult, entry: SyncLogEntry): Promise<void> {
    const logPath = path.join(
      this.getProjectRoot(t.project), ".mcp_metadata", "sync_log.json"
    );
    let log: SyncLog = {};
    try {
      const content = await fs.readFile(logPath, "utf-8");
      log = JSON.parse(content);
    } catch { /* Ignore */ }
    log[this.syncLogKey(t)] = entry;
    await atomicWriteJson(logPath, log);
  }

  /** PULL 时初始化同步日志 */
  async initializeSyncLog(project: string, localPath: string, code: string, nodeId?: string): Promise<void> {
    const logPath = path.join(this.getProjectRoot(project), ".mcp_metadata", "sync_log.json");
    const relPath = path.relative(this.getProjectRoot(project), localPath).replace(/\\/g, "/");
    
    let log: SyncLog = {};
    try {
      log = JSON.parse(await fs.readFile(logPath, "utf-8"));
    } catch { /* Ignore */ }

    log[relPath] = {
      hash: ShadowFS.md5(code),
      previousHash: null,
      syncedAt: new Date().toISOString(),
      sourceSize: Buffer.byteLength(code, "utf-8"),
      transpiledSize: Buffer.byteLength(code, "utf-8"),
      transformsApplied: ["pulled from pde"],
      hasSourceMap: false,
      lastCacheCleared: null,
      nodeId: nodeId
    };
    
    await atomicWriteJson(logPath, log);
  }

  /** 通过物理路径获取同步状态 */
  async getSyncStatusByPath(localPath: string): Promise<{ isManaged: boolean; isInSync: boolean }> {
    const normalizedPath = path.normalize(localPath);
    const parts = normalizedPath.split(path.sep);
    const prjIdx = parts.indexOf("projects");
    if (prjIdx === -1 || prjIdx === parts.length - 1) return { isManaged: false, isInSync: false };
    const project = parts[prjIdx + 1];
    
    const log = await this.readSyncLog(project);
    const relPath = path.relative(this.getProjectRoot(project), normalizedPath).replace(/\\/g, "/");
    
    // 检查 sync_log
    const entry = log[relPath] || Object.values(log).find(e => e.nodeId && normalizedPath.includes(e.nodeId)); 
    // FIXME: 这种模糊匹配不完美，但暂且够用
    
    if (!entry) return { isManaged: false, isInSync: false };
    
    try {
      const code = await fs.readFile(normalizedPath, "utf-8");
      return {
        isManaged: true,
        isInSync: ShadowFS.md5(code) === entry.hash
      };
    } catch {
      return { isManaged: false, isInSync: false };
    }
  }

  /** 存档 Babel 生成的 Source Map */
  async writeSourceMap(t: UriParseResult, sourceMap: object): Promise<void> {
    const mapPath = this.sourceMapPath(t);
    await fs.mkdir(path.dirname(mapPath), { recursive: true });
    await atomicWriteJson(mapPath, sourceMap);
  }

  /** 获取 Source Map 的存档路径（供 parseRhinoError 使用） */
  sourceMapPath(t: UriParseResult): string {
    return path.join(
      this.getProjectRoot(t.project), ".mcp_metadata", "sourcemaps",
      `${t.nodePath.replace(/\//g, "_")}_${t.hook}.js.map`
    );
  }

  /** 存档 test_rhino_code 的执行结果 */
  async writeTestResult(t: UriParseResult, result: object): Promise<void> {
    const resPath = path.join(
      this.getProjectRoot(t.project), ".mcp_metadata", "test_results",
      `${t.nodePath.replace(/\//g, "_")}_${t.hook}.test.json`
    );
    await fs.mkdir(path.dirname(resPath), { recursive: true });
    await atomicWriteJson(resPath, result);
  }

  /**
   * 检查脚本的同步状态，用于 PULL 时的覆盖策略
   */
  async getScriptSyncStatus(t: UriParseResult): Promise<{
    exists: boolean;
    isManaged: boolean;
    isInSync: boolean;
    localCode: string | null;
  }> {
    const localPath = this.uriToLocalPath(t);
    const localCode = await this.readIfExists(localPath);
    if (localCode === null) {
      return { exists: false, isManaged: false, isInSync: false, localCode: null };
    }

    const log = await this.readSyncLog(t.project);
    const entry = log[this.syncLogKey(t)];
    if (!entry) {
      return { exists: true, isManaged: false, isInSync: false, localCode };
    }

    const currentHash = ShadowFS.md5(localCode);
    return {
      exists: true,
      isManaged: true,
      isInSync: currentHash === entry.hash,
      localCode
    };
  }

  // ── 工具函数 ──────────────────────────────────────────────────────────────────

  /** 计算字符串的 MD5，用于 hash 比对防止重复推送 */
  static md5(content: string): string {
    return crypto.createHash("md5").update(content, "utf-8").digest("hex");
  }
}
