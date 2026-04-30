// src/tools/push-tool.ts
// Dual-Write 管道 — push_to_pde Tool
//
// 管道顺序（不可变更）：
//   Step 1: 本地留档（ES6+ → projects/）
//   Step 2: Babel 降级（ES6+ → ES3，生成 Source Map）
//   Step 3: Source Map 存档（→ .mcp_metadata/sourcemaps/）
//   Step 4: 远端注入（ES3 → PDE TCP Bridge）
//   Step 5: 缓存清理（PASE + Tomcat）
//   Step 6: sync_log 原子更新
//   Step 7: 返回结构化结果

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../core/pde-bridge.js";
import { ShadowFS } from "../core/shadow-fs.js";
import { transpileForRhino, BabelUnsupportedSyntaxError } from "../transpiler/rhino-babel.js";
import { parseRhinoError, formatRhinoError } from "../error-parser/java-error.js";
import {
  buildPushArtifactJS, buildPushProcessJS, buildPushLibraryJS, buildClearCacheJS,
  type PushArtifactParams,
} from "../core/pde-templates.js";
import { parseResourceUri } from "../resources/pde-resource.js";
import { type UriParseResult } from "../core/shadow-fs.js";

// ─── Zod Schema（锁定输入契约）────────────────────────────────────────────────

export const PushToolInput = z.object({
  resourceUri: z.string()
    .regex(
      /^mcp:\/\/pde-scripts\/(?:library\/|[^/]+\/[^/]+\/).+$/,
      "URI 格式错误，期望：\n  - 專案：mcp://pde-scripts/{project}/{type}/{nodePath}/{hook}.js\n  - 函式庫：mcp://pde-scripts/library/{path}/{name}.js"
    )
    .describe("目标虚拟 URI，指定写入位置"),

  code: z.string()
    .min(1, "代码不能为空")
    .describe("要推送的 JS 代码（支持完整 ES6+ 现代语法，MCP Server 自动降级为 Rhino ES3）"),

  clearCacheAfterPush: z.boolean()
    .default(true)
    .describe("推送成功后是否自动清理 PASE 缓存（强烈建议 true）"),

  dryRun: z.boolean()
    .default(false)
    .describe("若为 true，只执行本地存档和 Babel 转译，不写入 PDE（验证转译结果用）"),
});

export type PushToolInputType = z.infer<typeof PushToolInput>;

// ─── Tool 注册 ────────────────────────────────────────────────────────────────

export function registerPushTool(
  server: McpServer,
  bridge: PDEBridge,
  shadow: ShadowFS
): void {
  server.tool(
    "push_to_pde",
    [
      "将脚本推送到 PDE 数据库，执行 Dual-Write 管道：",
      "  1) ES6+ 源码存档到本地 Shadow 文件（版本控制真源）",
      "  2) Babel 内存转译为 Rhino ES3，生成 Source Map",
      "  3) ES3 代码通过 PDE TCP Bridge 注入数据库",
      "  4) 更新 .mcp_metadata/sync_log.json",
      "任何步骤失败时本地存档自动回滚，保持本地与 PDE 一致。",
    ].join("\n"),
    PushToolInput.shape,
    async (rawInput) => {
      const input = PushToolInput.parse(rawInput);
      return executePushPipeline(input, bridge, shadow);
    }
  );
}

// ─── 管道执行（独立函数，便于测试）──────────────────────────────────────────

export async function executePushPipeline(
  input: PushToolInputType,
  bridge: PDEBridge,
  shadow: ShadowFS
): Promise<{ isError?: true; content: Array<{ type: "text"; text: string }> }> {

  // ── URI 解析 ──────────────────────────────────────────────────────────────
  let target: UriParseResult;
  try {
    target = parseResourceUri(input.resourceUri);
  } catch (e: any) {
    return errResult(e.message);
  }

  // ── 读取本地现有版本（用于 hash 比对和回滚）──────────────────────────────
  const localPath = shadow.uriToLocalPath(target);
  const syncLog = await shadow.readSyncLog(target.project);
  const logKey = shadow.syncLogKey(target);
  const logEntry = syncLog[logKey];

  // 填充 nodeId（如果之前同步过）
  if (logEntry?.nodeId) {
    target.nodeId = logEntry.nodeId;
  }

  const previousCode = await shadow.readIfExists(localPath);

  const newHash = ShadowFS.md5(input.code);
  const prevHash = previousCode ? ShadowFS.md5(previousCode) : null;

  // 内容无变化时快速返回（防止无效推送）
  if (prevHash === newHash) {
    return okResult([
      `⏭️  跳过推送：内容未变化`,
      `   ${target.nodePath} / ${target.hook}`,
      `   Hash: ${newHash.slice(0, 8)}...`,
    ]);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 1 — 本地留档（ES6+ 原始代码）
  // ══════════════════════════════════════════════════════════════════════════
  await shadow.writeSource(localPath, input.code);

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 2 — Babel 降级编译 (仅 Server 端)
  // ══════════════════════════════════════════════════════════════════════════
  let transpiledCode: string = input.code;
  let sourceMapObj: object | null = null;
  let transformSummary: string[] = [];

  const BROWSER_EVENTS = ['onchange', 'onclick', 'onfocus', 'onkeypress', 'onmouseout', 'onmouseover', 'onload'];
  const lowHook = target.hook.toLowerCase();
  const isBrowser = target.hook === "postJavaScript" || BROWSER_EVENTS.some(ev => lowHook.startsWith(ev));

  if (!isBrowser) {
    try {
      const transpiled = await transpileForRhino(input.code, {
        sourceMap: true,
        sourceUri: input.resourceUri,
      });
      transpiledCode = transpiled.transpiledCode;
      sourceMapObj = transpiled.sourceMap;
      transformSummary = transpiled.transformSummary;
    } catch (e: any) {
      await shadow.rollback(localPath, previousCode);
      if (e instanceof BabelUnsupportedSyntaxError) {
        return errResult(`Babel 转译失败：${e.message}\n\n本地存档已回滚。`);
      }
      return errResult(`Babel 转译异常：${e.message}\n\n本地存档已回滚。`);
    }
  } else {
    transformSummary.push("跳过转译（浏览器端原生支持）");
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 3 — Source Map 存档
  // ══════════════════════════════════════════════════════════════════════════
  const smPath = shadow.sourceMapPath(target);
  if (sourceMapObj) {
    await shadow.writeSourceMap(target, sourceMapObj);
  }

  // dryRun 在此返回
  if (input.dryRun) {
    return okResult([
      `🔍 [Dry Run] 转译预览（未写入 PDE）`,
      ``,
      transformSummary.length > 0
        ? `🔄 将执行以下转译：\n   ${transformSummary.join("\n   ")}`
        : `📝 代码无需转译（已是 Rhino 兼容）`,
      ``,
      `─── ES3 预览（前 500 字符）───`,
      transpiledCode.slice(0, 500) + (transpiledCode.length > 500 ? "\n..." : ""),
    ]);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 4 — 远端注入
  // ══════════════════════════════════════════════════════════════════════════
  let bridgeRaw: string;
  try {
    const jsCmd = buildPushCommand(target, transpiledCode);
    const res = await bridge.execute(jsCmd);
    bridgeRaw = res.success ? (res.value || "{}") : JSON.stringify({ error: res.error?.message || "PDE bridge fail" });
  } catch (e: any) {
    await shadow.rollback(localPath, previousCode);
    return errResult(
      `PDE Bridge 连接失败，本地存档已回滚。\n${e.message}\n\n` +
      `💡 请确认 PDE (Java 客户端) 正在运行，Bridge 监听端口 ${bridge.port}`
    );
  }

  // 解析 Rhino 错误
  const rhinoErr = await parseRhinoError(bridgeRaw, input.code, transpiledCode, smPath);
  if (rhinoErr) {
    await shadow.rollback(localPath, previousCode);
    await shadow.writeTestResult(target, { status: "FAILED", error: rhinoErr, timestamp: new Date().toISOString() });
    return {
      isError: true,
      content: [
        { type: "text", text: formatRhinoError(rhinoErr) + "\n\n📁 本地存档已回滚" },
        { type: "text", text: JSON.stringify(rhinoErr, null, 2) },  // 结构化供 AI 自动修复
      ],
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 5 — 缓存清理
  // ══════════════════════════════════════════════════════════════════════════
  const cacheLog: string[] = [];
  if (input.clearCacheAfterPush) {
    try {
      await bridge.execute(buildClearCacheJS("pase"));
      cacheLog.push("PASE Server ✅");
    } catch { cacheLog.push("PASE Server ⚠️ 清理失败"); }

    try {
      await bridge.httpGet("/mcp_cache.jsp?action=clear-web-form");
      cacheLog.push("Tomcat Form ✅");
    } catch { cacheLog.push("Tomcat Form ⚠️ 清理失败（需手动清理）"); }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 6 — sync_log 原子更新
  // ══════════════════════════════════════════════════════════════════════════
  await shadow.updateSyncLog(target, {
    hash: newHash,
    previousHash: prevHash,
    syncedAt: new Date().toISOString(),
    sourceSize: input.code.length,
    transpiledSize: transpiledCode.length,
    transformsApplied: transformSummary,
    hasSourceMap: !!sourceMapObj,
    lastCacheCleared: input.clearCacheAfterPush ? new Date().toISOString() : null,
    // 持久化 nodeId，供下次推送直接使用（避免每次需要 pull 才能拿到 ID）
    nodeId: target.nodeId,
  });

  // ══════════════════════════════════════════════════════════════════════════
  // STEP 7 — 返回成功结果
  // ══════════════════════════════════════════════════════════════════════════
  return okResult([
    `✅ Dual-Write 管道执行完成`,
    ``,
    `📁 本地存档：${localPath}`,
    `🗄️  PDE 数据库：${target.project} / ${target.nodePath} / ${target.hook}`,
    ``,
    transformSummary.length > 0
      ? `🔄 透明转译 (${transformSummary.length} 项)：\n   ${transformSummary.join("\n   ")}`
      : `📝 无需转译（已是 Rhino ES5 兼容代码）`,
    sourceMapObj ? `🗺️  Source Map 已存档：${smPath}` : "",
    ``,
    input.clearCacheAfterPush
      ? `🧹 缓存清理：${cacheLog.join(" | ")}`
      : `⚠️  缓存未清理，请手动执行 clear_cache`,
    ``,
    `📊 Hash: ${newHash.slice(0, 8)}... | ${input.code.length}B → ${transpiledCode.length}B`,
  ]);
}

// ─── 辅助：根据目标类型选择推送模板 ─────────────────────────────────────────

function buildPushCommand(target: UriParseResult, es3Code: string): string {
  // 处理全局库推送
  if (target.project === "library") {
    return buildPushLibraryJS(target.nodePath, target.hook, es3Code);
  }

  const parts = target.nodePath.split("/");
  const artName = parts[0];
  // 修正：优先使用从 URI 解析出的 itemName，其次是 nodePath 尾段，最后默认为 Form
  let itemName = target.itemName || (parts.length > 1 ? parts[parts.length - 1] : "Form");

  if (target.artifactType === "流程關卡") {
    if (!target.nodeId) {
      throw new Error(
        `推送流程节点需要 nodeId，但 sync_log 中未找到 ${target.nodePath} 的记录。\n` +
        `解决方案：先通过 Read Resource 读取该文件（触发 pull），再重试 push。`
      );
    }
    return buildPushProcessJS({
      nodeId: target.nodeId,
      prjName: target.project,
      hook: target.hook,
      code: es3Code,
    });
  } else {
    // 表單 / 應用程式
    const isProperty = target.hook.startsWith("on") || target.hook === "postJavaScript";
    const hookType = isProperty ? "property" : "method";

    // 修正：使用解析出的 itemName 确保精准推送到特定元件
    const tasksList = [{ item: target.nodeId || itemName, hook: target.hook, type: hookType, content: es3Code }];

    return buildPushArtifactJS({
      prjName: target.project,
      artName: artName,
      tasksList: tasksList,
      code: es3Code,
    });
  }
}

// ─── 结果构建器 ───────────────────────────────────────────────────────────────

function okResult(lines: string | string[]) {
  const text = Array.isArray(lines) ? lines.filter(Boolean).join("\n") : lines;
  return { content: [{ type: "text" as const, text }] };
}

function errResult(message: string) {
  return { isError: true as const, content: [{ type: "text" as const, text: message }] };
}
