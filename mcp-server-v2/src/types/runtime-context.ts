/**
 * @fileoverview 运行时上下文类型系统
 *
 * 这是整个 MCP Server 中关于"代码跑在哪里"的唯一权威定义。
 * 所有工具必须在描述中声明自己使用的 RuntimeContext。
 *
 * 注入变量速查表：
 *   PDE     → pde (PDEFrame)
 *   PASE    → Server (ServerAPI), MyTask (Task)       [通过 WFCI RMI 注入]
 *   TOMCAT  → Form (FormAPI), Client (ClientAPI)      [通过 spy.jsp 注入]
 *   BROWSER → window, document, DynamicForm           [纯前端，无业务 API]
 */

export const RuntimeContext = {
  /** PDE IDE 自动化环境。可用: pde 对象。通过 PDE Bridge TCP 注入。 */
  PDE: "pde",
  /** PASE 后端引擎。可用: Server (ServerAPI), MyTask。通过 WFCI RMI 直连注入。 */
  PASE: "pase",
  /**
   * Tomcat Web 层。可用: Form (FormAPI), Client (ClientAPI)。
   * 通过 spy.jsp hack 注入。
   * ⚠️ 原生 Rhino 环境中 WFCI 不可用，严禁使用。
   */
  TOMCAT: "tomcat",
  /**
   * 用户浏览器。可用: window, document, DynamicForm (非官方 hack)。
   * ⚠️ 严禁调用任何业务 API (Form, Client, Server)。
   */
  BROWSER: "browser",
} as const;

export type RuntimeContext = (typeof RuntimeContext)[keyof typeof RuntimeContext];

// ─── 每个环境可用的注入变量（供工具描述和文档生成使用）──────────────────

export const RUNTIME_AVAILABLE_VARS: Record<RuntimeContext, string[]> = {
  pde:     ["pde"],
  pase:    ["Server", "MyTask"],
  tomcat:  ["Form", "Client"],
  browser: ["window", "document", "DynamicForm"],
};

export const RUNTIME_FORBIDDEN_VARS: Record<RuntimeContext, string[]> = {
  pde:     ["Server", "MyTask", "Form", "Client"],
  pase:    ["pde", "Form", "Client", "WFCI"],
  tomcat:  ["Server", "MyTask", "pde", "WFCI"],
  browser: ["Server", "MyTask", "Form", "Client", "pde"],
};

// ─── 连接依赖（每个服务器的 ping 测试目标）──────────────────────────────

export const SERVER_DEPENDENCIES = {
  dev:     ["pde-bridge"],          // PDE Bridge TCP
  runtime: ["wfci-rmi", "spy-jsp"], // WFCI 直连 + spy.jsp (可选)
  doc:     [],                      // 纯本地，零依赖
} as const;
