// src/transpiler/rhino-babel.ts
// Babel 转译管道 — ES6+ → Rhino-safe ES5
//
// 只保留一个自定义 Plugin（rhinoKeywordPlugin），其余全部委托 @babel/preset-env。
// rhinoTernaryPlugin 已删除：Rhino 引擎原生支持三元运算符，仅 PDE Debugger 崩溃（不依赖）。
// rhinoOptionalChainPlugin 已删除：@babel/preset-env ie:11 内置完美处理。

import * as babel from "@babel/core";
import type { PluginObj, NodePath } from "@babel/core";
import type { CallExpression, MemberExpression } from "@babel/types";
import { createRequire } from "node:module";

// 使用 createRequire 确保 preset-env 从本包的 node_modules 解析，
// 而不是 MCP 进程的当前工作目录解析。
const _require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const presetEnv: any = _require("@babel/preset-env");

// ─── 类型 ────────────────────────────────────────────────────────────────────

export interface TranspileOptions {
  /** 是否生成 Source Map（push 时开启，test 时不需要） */
  sourceMap?: boolean;
  /** 用于 Source Map 中标识源文件的标签，通常传入资源 URI */
  sourceUri?: string;
}

export interface TranspileResult {
  /** 降级后的 ES5 代码，可安全注入 Rhino */
  transpiledCode: string;
  /**
   * Babel RawSourceMap 对象（仅 options.sourceMap=true 时非 null）
   * 存档至 .mcp_metadata/sourcemaps/ 供错误反溯使用
   */
  sourceMap: object | null;
  /** 人类可读的转译变换摘要，显示给 AI 确认透明度 */
  transformSummary: string[];
}

// ─── 内部：Rhino 关键字冲突修复 Plugin ───────────────────────────────────────

/**
 * rhinoKeywordPlugin
 *
 * 问题来源：Rhino 1.7 将以下词视为语言级关键字，
 * 若作为 MemberExpression 属性名出现（obj.delete()）会引发解析级错误。
 * 这是 Rhino 解析器的限制，与是否使用调试器无关。
 *
 * 转换：
 *   obj.delete()   →  obj["delete"]()    (CallExpression)
 *   obj.change     →  obj["change"]      (MemberExpression)
 */
function rhinoKeywordPlugin(): PluginObj {
  // 扩展此集合时参考 KNOWLEDGE_BASE.md §6.1
  const RHINO_RESERVED = new Set([
    "delete",   // JS 内置，Rhino 解析器视为关键字
    "change",   // Agentflow API 特有冲突
    "class",    // ES6 关键字，即使已被 preset-env 降级，中间态仍有风险
    "import",   // 模块语法关键字
    "export",   // 模块语法关键字
    "enum",     // 保留字
  ]);

  return {
    name: "rhino-keyword-fix",
    visitor: {
      // 处理方法调用：obj.delete() → obj["delete"]()
      CallExpression(path: NodePath<CallExpression>) {
        const callee = path.node.callee;
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property.type === "Identifier" &&
          RHINO_RESERVED.has(callee.property.name)
        ) {
          // 将 Identifier 属性替换为 StringLiteral，并标记为 computed
          callee.computed = true;
          callee.property = babel.types.stringLiteral(callee.property.name);
        }
      },

      // 处理属性访问：obj.delete → obj["delete"]
      // 注意：避免重复处理 CallExpression 已处理的 callee
      MemberExpression(path: NodePath<MemberExpression>) {
        if (path.node.computed) return; // 已经是 computed，跳过
        if (
          path.node.property.type === "Identifier" &&
          RHINO_RESERVED.has(path.node.property.name)
        ) {
          // 检查父节点是否已被 CallExpression visitor 处理
          if (path.parent.type === "CallExpression" && path.parent.callee === path.node) return;
          path.node.computed = true;
          path.node.property = babel.types.stringLiteral(path.node.property.name);
        }
      },
    },
  };
}

// ─── 主转译函数 ───────────────────────────────────────────────────────────────

/**
 * 将 AI 提交的 ES6+ 代码透明降级为 Rhino-safe ES5
 *
 * 由 @babel/preset-env 处理的转换（无需手写）：
 * - 箭头函数 → function
 * - const/let → var
 * - 模板字符串 → 字符串拼接
 * - 可选链 (?.) → && 短路表达式
 * - Class → 原型链
 * - 解构/展开 → 显式赋值
 * - import/export → commonjs (require/module.exports)
 *
 * 由 rhinoKeywordPlugin 处理：
 * - obj.delete() → obj["delete"]()
 *
 * 不处理（AI 编写时应主动避免）：
 * - async/await — Babel 可降级为 generator，但 Rhino 1.7 不支持 generator
 * - Promise — Rhino 没有原生 Promise，无 polyfill 支持
 * - 正则表达式命名捕获组 — Rhino 1.7 不支持
 */
export async function transpileForRhino(
  sourceCode: string,
  options: TranspileOptions = {}
): Promise<TranspileResult> {
  const sourceUri = options.sourceUri ?? "agentflow-script.js";

  // 1. 前置处理：保护 Rhino 专有的 #include 指令
  // Babel 会将 # 视为私有属性而报错，我们需要暂时将其隐藏
  const includeLines: string[] = [];
  const placeholderPrefix = "// __RHINO_INCLUDE_PLACEHOLDER_";
  
  const processedCode = sourceCode.split("\n").map((line, idx) => {
    if (line.trim().startsWith("#include")) {
      includeLines.push(line);
      return `${placeholderPrefix}${includeLines.length - 1}__`;
    }
    return line;
  }).join("\n");

  // 2. 前置检查：检测 async/await
  if (/\basync\s+function\b|\basync\s*\(|\bawait\b/.test(processedCode)) {
    throw new BabelUnsupportedSyntaxError(
      "async/await",
      "Rhino 1.7 不支持 async/await，Babel 降级产物（generator）同样不被支持。" +
      "请将异步邏輯改寫為同步調用或回調函數。"
    );
  }

  const result = await babel.transformAsync(processedCode, {
    filename: sourceUri,
    sourceMaps: !!options.sourceMap,
    configFile: false,
    babelrc: false,
    presets: [
      [
        presetEnv,
        {
          targets: { ie: "11" },
          modules: "commonjs",
          useBuiltIns: false,
        },
      ],
    ],
    plugins: [rhinoKeywordPlugin],
  });

  if (!result?.code) {
    throw new Error("Babel transform returned empty result for input: " + sourceCode.slice(0, 100));
  }

  // 3. 后置处理：还原 #include 指令
  let finalCode = result.code;
  includeLines.forEach((originalLine, idx) => {
    finalCode = finalCode.replace(`${placeholderPrefix}${idx}__`, originalLine);
  });

  return {
    transpiledCode: finalCode,
    sourceMap: options.sourceMap ? (result.map ?? null) : null,
    transformSummary: buildTransformSummary(sourceCode, result.code),
  };
}

// ─── 辅助 ─────────────────────────────────────────────────────────────────────

/** 通过对比源码与产物的语法特征，生成人类可读的转译摘要 */
function buildTransformSummary(src: string, out: string): string[] {
  const c: string[] = [];
  if (/=>/.test(src) && !/=>/.test(out))
    c.push("箭头函数 → function");
  if (/\b(const|let)\b/.test(src) && !/\b(const|let)\b/.test(out))
    c.push("const/let → var");
  if (/`/.test(src) && !/`/.test(out))
    c.push("模板字符串 → 字符串拼接");
  if (/\?\./.test(src))
    c.push("可选链 ?. → && 短路表达式 (preset-env)");
  if (/class\s+\w/.test(src))
    c.push("class → 原型链 (preset-env)");
  if (/\{[^}]*\.\.\.[^}]*\}|\[.*\.\.\.*\]/.test(src))
    c.push("解构/展开 → 显式赋值 (preset-env)");
  if (/\.(delete|change)\(/.test(src))
    c.push(`关键字方法调用 → ["key"]() (rhinoKeywordPlugin)`);
  return c;
}

/** 不支持的语法错误（在 Babel 转译前抛出，给调用方明确的错误信息） */
export class BabelUnsupportedSyntaxError extends Error {
  constructor(
    public readonly syntax: string,
    public readonly guidance: string
  ) {
    super(`[Rhino 不兼容语法] ${syntax}: ${guidance}`);
    this.name = "BabelUnsupportedSyntaxError";
  }
}
