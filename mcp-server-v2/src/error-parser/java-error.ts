// src/error-parser/java-error.ts
// Java/Rhino StackTrace 结构化解析器 + Source Map 反溯
//
// 核心依赖：source-map 包（npm install source-map）
// 文档：https://github.com/mozilla/source-map

import { SourceMapConsumer, type RawSourceMap } from "source-map";
import * as fs from "node:fs/promises";

// ─── 类型定义 ─────────────────────────────────────────────────────────────────

export interface RhinoError {
  errorType: string;          // "EvaluatorException" | "EcmaError" | "RhinoError" | etc.
  rhinoMessage: string;       // 第一行错误信息（最简洁）

  // ES3 坐标（从 PASE 原始输出提取）
  es3FaultLine: number | null;
  es3FaultCode: string | null;   // ES3 出错行的代码文本

  // ES6 坐标（通过 Source Map 反溯）
  es6FaultLine: number | null;
  es6FaultColumn: number | null;
  /** 包含上下文行的 ES6 代码片段（±1 行，用箭头标记出错行） */
  es6FaultContext: string | null;
  /** Source Map 反溯是否成功 */
  sourceMapResolved: boolean;

  stackTrace: string[];       // 精简后的 Java StackTrace（最多 8 行）
  suggestedFix: string;       // 自动匹配的修复建议
  /** AI 定位问题用的原始 ES6 源码截断（前 600 字符） */
  originalSourceSnippet: string;
  /** Babel 降级后的 ES3 代码截断（前 400 字符） */
  rhinoSafeSnippet: string;
}

// ─── 已知错误模式 → 修复建议映射 ─────────────────────────────────────────────

const ERROR_PATTERNS: ReadonlyArray<{ re: RegExp; fix: string }> = [
  {
    re: /missing ; before statement/,
    fix: "语句末尾缺少分号，或有 Babel 未能覆盖的语法残留（常见于 async/await 降级产物）。",
  },
  {
    re: /is not defined/,
    fix: "变量未定义。Rhino 不支持 import/require，使用 loadLibrary('com.xxx.ClassName') 或 #include 替代。",
  },
  {
    re: /Cannot (read|call) property .* of (null|undefined)/,
    fix: "空指针访问。Rhino 不支持可选链 (?.)，MCP 已转译，但若从 dataMap.get() 返回 null 仍需手动检查。",
  },
  {
    re: /unexpected token/i,
    fix: "意外 Token。可能有 async/await 降级产物（generator 语法），请将 async 函数改为同步实现。",
  },
  {
    re: /EcmaError/,
    fix: "ECMA 规范错误。常见原因：方法名使用了 delete/change 等保留关键字（应已被 rhinoKeywordPlugin 处理，检查是否通过 eval 注入了未转译的代码）。",
  },
  {
    re: /FAIL_SAVE|saveDataToDB/,
    fix: "PDE 保存失败。原因：(1) 并发冲突（稍候重试），(2) PDE 内存状态异常（重启 PDE），(3) 数据库连接中断。",
  },
  {
    re: /NODE_NOT_FOUND/,
    fix: "目标节点未找到。meta.yaml 中的 nodeId 可能已过期，请重新执行 pull 操作同步项目结构。",
  },
  {
    re: /SETTER_NOT_FOUND/,
    fix: "节点不支持该 hook setter。请检查 hook 名称是否与节点类型匹配（例如 Sign 节点没有 action，只有 preAction/postAction/dispatchAction）。",
  },
];

// ─── 主解析函数 ───────────────────────────────────────────────────────────────

/**
 * 解析 PDE Bridge 返回的原始字符串，提取结构化错误信息
 * 如果通过 Source Map 成功反溯，将提供 ES6 源码的精确行号
 *
 * @param rawOutput     PDE Bridge 返回的原始字符串
 * @param originalEs6   AI 提交的 ES6 源码（完整）
 * @param es3Code       Babel 转译后的 ES3 代码（完整）
 * @param sourceMapPath .js.map 文件路径（可选；不提供时跳过反溯）
 *
 * @returns RhinoError 结构，或 null（表示无错误，rawOutput 是成功响应）
 */
export async function parseRhinoError(
  rawOutput: string,
  originalEs6: string,
  es3Code: string,
  sourceMapPath?: string
): Promise<RhinoError | null> {
  // ── 判断是否为错误 ────────────────────────────────────────────────────────
  const isError =
    rawOutput.startsWith("ERROR") ||
    rawOutput.includes("Exception") ||
    rawOutput.includes("Error:") ||
    rawOutput.includes("is not defined") ||
    rawOutput.includes("FAIL_SAVE") ||
    rawOutput.includes("NODE_NOT_FOUND") ||
    rawOutput.includes("SETTER_NOT_FOUND");

  if (!isError) return null;

  // ── 提取 ES3 行号 ─────────────────────────────────────────────────────────
  // Rhino 的错误格式不统一，需要尝试多种 pattern
  // 常见格式：
  //   "org.mozilla.javascript.EvaluatorException: ... (script#1984)#7" → 行号 7
  //   "at line 3" → 行号 3
  //   "\tat com.flowring...(script.js:12)" → 行号 12
  const linePatterns = [
    /\(script[^)]*\)#(\d+)/,          // Rhino 行内格式
    /at line (\d+)/,                   // Java StackTrace 格式
    /\.js:(\d+)\)/,                    // 通用 JS 行号格式
    /\(eval\):(\d+)/,                  // eval 上下文格式
    /; line (\d+)/,                    // Tomcat/Rhino eval 格式
  ];

  let es3FaultLine: number | null = null;
  for (const re of linePatterns) {
    const m = rawOutput.match(re);
    if (m) { es3FaultLine = parseInt(m[1], 10); break; }
  }

  const es3Lines = es3Code.split("\n");
  const es3FaultCode = es3FaultLine != null
    ? (es3Lines[es3FaultLine - 1]?.trim() ?? null)
    : null;

  // ── Source Map 反溯 ───────────────────────────────────────────────────────
  let es6FaultLine: number | null = null;
  let es6FaultColumn: number | null = null;
  let es6FaultContext: string | null = null;
  let sourceMapResolved = false;

  if (es3FaultLine != null && sourceMapPath) {
    try {
      const mapContent = await fs.readFile(sourceMapPath, "utf-8");
      const mapData = JSON.parse(mapContent) as RawSourceMap;

      // SourceMapConsumer.with 确保 consumer 在使用后被正确销毁（内存管理）
      await SourceMapConsumer.with(mapData, null, (consumer) => {
        const pos = consumer.originalPositionFor({
          line: es3FaultLine!,
          column: 0,   // Rhino 不总是提供列号，使用 0 触发 "最近位置" 查找
        });

        if (pos.line != null) {
          es6FaultLine = pos.line;
          es6FaultColumn = pos.column;
          sourceMapResolved = true;

          // 生成带上下文的代码片段（出错行 ± 1 行）
          const es6Lines = originalEs6.split("\n");
          const idx = pos.line - 1; // 转为 0-indexed
          const ctxLines: string[] = [];
          if (es6Lines[idx - 1]) ctxLines.push(`  ${idx}:   ${es6Lines[idx - 1]}`);
          ctxLines.push(`→ ${idx + 1}:  ${es6Lines[idx] ?? "(line not found)"}`);
          if (es6Lines[idx + 1]) ctxLines.push(`  ${idx + 2}:  ${es6Lines[idx + 1]}`);
          es6FaultContext = ctxLines.join("\n");
        }
      });
    } catch {
      // Source Map 读取/解析失败时静默降级（不影响主流程）
      // 常见原因：Source Map 文件不存在（未 push 过），或 Babel 没有生成 mapping
    }
  }

  // ── 错误类型与修复建议 ────────────────────────────────────────────────────
  const typeMatch = rawOutput.match(/org\.mozilla\.javascript\.(\w+)/);
  const errorType = typeMatch?.[1] ?? "RhinoError";

  let suggestedFix = "请检查代码语法。常见原因：Rhino 不支持的语法（async/await、generator）或运行时空指针。";
  for (const { re, fix } of ERROR_PATTERNS) {
    if (re.test(rawOutput)) { suggestedFix = fix; break; }
  }

  return {
    errorType,
    rhinoMessage: rawOutput.split("\n")[0].trim(),
    es3FaultLine,
    es3FaultCode,
    es6FaultLine,
    es6FaultColumn,
    es6FaultContext,
    sourceMapResolved,
    stackTrace: rawOutput
      .split("\n")
      .filter(l => l.includes("at ") || l.includes("Exception"))
      .slice(0, 8),
    suggestedFix,
    // 截断控制 token 消耗：ES6 源码提供更多上下文，ES3 仅供对照
    originalSourceSnippet: originalEs6.slice(0, 600),
    rhinoSafeSnippet: es3Code.slice(0, 400),
  };
}

/**
 * 将 RhinoError 格式化为 AI 可读的文本（用于 MCP content 返回）
 * 主动将 Source Map 反溯结果放在最显眼位置
 */
export function formatRhinoError(err: RhinoError): string {
  const lines: string[] = [
    `❌ Rhino 执行失败 — ${err.errorType}`,
    `错误：${err.rhinoMessage}`,
    "",
  ];

  if (err.sourceMapResolved && err.es6FaultContext) {
    lines.push("🗺️ Source Map 反溯成功 — ES6 源码位置：");
    lines.push(err.es6FaultContext);
  } else if (err.es3FaultLine != null) {
    lines.push(`📍 ES3 代码出错行 ${err.es3FaultLine}：${err.es3FaultCode ?? "(无法读取)"}`);
    if (!err.sourceMapResolved) {
      lines.push("⚠️ Source Map 反溯失败（可能是首次 push，无存档的 .map 文件）");
    }
  }

  lines.push("");
  lines.push(`💡 修复建议：${err.suggestedFix}`);

  return lines.join("\n");
}
