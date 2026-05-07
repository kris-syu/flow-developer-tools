/**
 * @fileoverview 脚本命名规范 v4.0 — 唯一权威定义
 *
 * 规则极简，无例外：
 *   - 有组件主体  → `组件名$事件名.js`    (如 btnSave$actionPerformed.js)
 *   - 无组件主体  → `钩子名.js`           (如 openFormAction.js, preAction.js)
 *
 * 本文件是 create_script 工具、pull_project 输出、push_to_pde URI 解析的共同基础。
 * 任何命名逻辑必须调用此处的函数，严禁在别处重新实现。
 */

// ─── 表单层钩子（无组件主体，直接用钩子名）──────────────────────────────

/** Rhino 层表单/应用级钩子（Tomcat 环境执行）*/
export const FORM_LEVEL_RHINO_HOOKS = new Set([
  "openFormAction",
  "openFormUIAction",
  "preAction",
  "postAction",
  "okAction",
  "closeFormAction",
]);

/** 函式库前缀定义 */
export const LIBRARY_PREFIX = "FScriptLibrary";

/** Browser 层表单级钩子（浏览器环境执行）*/
export const FORM_LEVEL_BROWSER_HOOKS = new Set([
  "onLoad",
  "postJavaScript",
  "onUnload",
]);

/** 流程节点钩子（PASE 环境执行）*/
export const PROCESS_NODE_HOOKS = new Set([
  "preAction",
  "postAction",
  "autoAction",     // action 钩子在本地统一命名为 autoAction
  "dispatchAction",
  "timeoutAction",
  "endConditionScript",
  "startAction",    // IAP/MFP 专用
  "endAction",      // IAP/MFP 专用
]);

// ─── 核心命名函数 ─────────────────────────────────────────────────────────

/**
 * 为表单/应用程式的组件事件生成文件名。
 *
 * @param componentName 组件 Access Name，如 "btnSave", "cboStore"
 * @param eventName     事件名，如 "actionPerformed", "onChange", "listSelection"
 * @returns 文件名（含 .js 后缀），如 "btnSave$actionPerformed.js"
 */
export function getComponentScriptName(componentName: string, eventName: string): string {
  if (!componentName) throw new Error(`componentName 不能为空`);
  if (!eventName)     throw new Error(`eventName 不能为空`);
  return `${componentName}$${eventName}.js`;
}

/**
 * 为表单/应用程式层级的无组件钩子生成文件名。
 *
 * @param hookName 钩子名，必须在 FORM_LEVEL_RHINO_HOOKS 或 FORM_LEVEL_BROWSER_HOOKS 中
 * @returns 文件名，如 "openFormAction.js"
 * @throws 若 hookName 不是合法的表单层钩子
 */
export function getFormLevelScriptName(hookName: string): string {
  // 标准钩子校验
  const isStandard =
    FORM_LEVEL_RHINO_HOOKS.has(hookName) || FORM_LEVEL_BROWSER_HOOKS.has(hookName);
  
  if (!isStandard) {
    throw new Error(`"${hookName}" 不是合法的表单层钩子。若是库文件请使用 getLibraryScriptName。`);
  }
  return `${hookName}.js`;
}

/**
 * 为表单级函式库 (FScriptLibrary) 生成文件名。
 * 格式: FScriptLibrary$库名.js
 */
export function getLibraryScriptName(libraryName: string): string {
  if (!libraryName) throw new Error("libraryName 不能为空");
  return `${LIBRARY_PREFIX}$${libraryName}.js`;
}

/**
 * 为流程节点钩子生成文件名。
 *
 * @param hookName 钩子名，必须在 PROCESS_NODE_HOOKS 中
 * @returns 文件名，如 "preAction.js", "autoAction.js"
 */
export function getProcessScriptName(hookName: string): string {
  const isValid = PROCESS_NODE_HOOKS.has(hookName);
  if (!isValid) {
    throw new Error(`"${hookName}" 不是合法的流程节点钩子。`);
  }
  return `${hookName}.js`;
}

// ─── URI 路由解析 ─────────────────────────────────────────────────────────

/**
 * 从本地文件名推断其 MCP Resource URI。
 * 这是 push_to_pde 工具的寻址基础。
 *
 * URI 格式：mcp://pde-scripts/{project}/{artifactType}/{nodePath}/{fileName}
 *
 * @example
 * buildResourceUri("補點申請", "表單", "補點申請單", "btnSave$actionPerformed.js")
 * // → "mcp://pde-scripts/補點申請/表單/補點申請單/btnSave$actionPerformed.js"
 */
export function buildResourceUri(
  project: string,
  artifactType: "表單" | "應用程式" | "流程" | "library",
  nodePath: string,
  fileName: string
): string {
  const parts = [project, artifactType, nodePath, fileName]
    .map(encodeURIComponent)
    .join("/");
  return `mcp://pde-scripts/${parts}`;
}

/**
 * 判断一个文件名是否符合命名规范 v4.0。
 * 用于 create_script 工具的前置校验。
 *
 * @returns { valid: boolean, reason?: string }
 */
export function validateScriptName(
  fileName: string,
  scope: "component" | "form-level" | "process"
): { valid: boolean; reason?: string } {
  if (!fileName.endsWith(".js")) {
    return { valid: false, reason: "文件名必须以 .js 结尾" };
  }
  const baseName = fileName.slice(0, -3);

  if (scope === "component") {
    if (!baseName.includes("$")) {
      return {
        valid: false,
        reason: `组件脚本必须包含 $ 分隔符，格式为 组件名$事件名.js。` +
                `收到: "${fileName}"`,
      };
    }
    const [comp, event] = baseName.split("$");
    if (!comp || !event) {
      return { valid: false, reason: `$ 两侧不能为空` };
    }
  }

  if (scope === "form-level") {
    if (baseName.includes("$")) {
      return {
        valid: false,
        reason: `表单层钩子不应包含 $ 分隔符，格式为 钩子名.js。收到: "${fileName}"`,
      };
    }
    if (!FORM_LEVEL_RHINO_HOOKS.has(baseName) && !FORM_LEVEL_BROWSER_HOOKS.has(baseName)) {
      return {
        valid: false,
        reason: `"${baseName}" 不是已知的表单层钩子名。已知值: ` +
                [...FORM_LEVEL_RHINO_HOOKS, ...FORM_LEVEL_BROWSER_HOOKS].join(", "),
      };
    }
  }

  if (scope === "process") {
    if (!PROCESS_NODE_HOOKS.has(baseName)) {
      return {
        valid: false,
        reason: `"${baseName}" 不是已知的流程节点钩子名。已知值: ` +
                [...PROCESS_NODE_HOOKS].join(", "),
      };
    }
  }

  return { valid: true };
}
