// src/types/agentflow-types.ts
// Virtual Type Definitions — 只活在 MCP Server 内存中，从不写入 PDE 数据库
// 目的：让 AI 在编写 Agentflow Rhino 脚本时拥有准确的类型上下文，消除 API 幻觉

// ─── Rhino 全局变量声明 ───────────────────────────────────────────────────────

export const RHINO_GLOBALS_DTS = `
// ============================================================
// Agentflow Rhino 执行环境 — 全局变量类型声明
//
// ⚠️  重要限制（违反会导致 Rhino 运行时错误）：
//   1. 禁止 ES6+ 语法：let/const/箭头函数(=>)/模板字符串(\`\`)/解构
//      → MCP Server 的 push_to_pde 工具会自动用 Babel 转译，无需手写 ES5
//   2. 禁止 async/await：Rhino 1.7 不支持，Babel 也无法安全降級
//   3. 方法名冲突：obj.delete() 和 obj.change() 会导致解析错误
//      → 必须写成 obj["delete"]() 和 obj["change"]()
//      → MCP Server 的 rhinoKeywordPlugin 会自动处理此转换
//   4. 分号：建议显式加分号，Rhino 的 ASI 实现较弱
//   5. 无模块系统：import/require 无效
//      → 使用 loadLibrary("com.xxx.ClassName") 加载全局 Java 类库
//      → 使用 #include LibName; 引入表单级函式库
// ============================================================

/**
 * dataMap — 表单字段数据容器
 * 在 Action 脚本的参数中传入，用于读写表单字段值
 */
declare var dataMap: {
  get(fieldName: string): string | null;
  put(fieldName: string, value: string): void;
  containsKey(fieldName: string): boolean;
  remove(fieldName: string): void;
  keySet(): { iterator(): { hasNext(): boolean; next(): string } };
  size(): number;
  toString(): string;
};

/**
 * CONTEXT — 日志记录接口
 */
declare var CONTEXT: {
  addInfoLog(message: string): void;
  addErrLog(message: string): void;
  addWarningLog(message: string): void;
  addDebugLog(message: string): void;
};

/**
 * Server — 服务器端日志接口
 */
declare var Server: {
  addInfoLog(message: string): void;
  addErrLog(message: string): void;
  addDebugLog(message: string): void;
  addWarningLog(message: string): void;
  getMember(memberId: string): AfMember | null;
};

/**
 * MyTask — 当前处理中的任务对象
 */
declare var MyTask: {
  getID(): string;
  getInstanceID(): string;
  getMemberID(): string;
  getRoleID(): string;
  getStartTime(): number;
  getTaskState(): string;
};

// ─── Java 互操作层 ────────────────────────

declare namespace java {
  namespace lang {
    class String {
      static valueOf(v: any): string;
      static format(fmt: string, ...args: any[]): string;
    }
    class System {
      static out: { println(s: string): void };
      static err: { println(s: string): void };
      static currentTimeMillis(): number;
    }
  }
  namespace util {
    class HashMap {
      put(key: string, value: any): void;
      get(key: string): any;
      containsKey(key: string): boolean;
      size(): number;
      toString(): string;
    }
    class ArrayList {
      add(item: any): boolean;
      get(index: number): any;
      size(): number;
    }
  }
}

interface AfMember {
  getID(): string;
  getLoginID(): string;
  getUserName(): string;
  getMainRoleID(): string;
  isResign(): boolean;
}

interface AfTask {
  getID(): string;
  getMemberID(): string;
  getRoleID(): string;
  getInstanceID(): string;
}
`;

// ─── Agentflow Java API 声明 ──────────────────────────────────────────────────

export const AGENTFLOW_API_DTS = `
declare var wfci: {
  getMember(memberId: string): AfMember | null;
  getTask(taskId: string): AfTask | null;
  createProcess(userId: string, proId: string, args: any, sync: boolean): string;
  clearCache(): void;
};

declare class DBUtil {
  static query(sql: string): {
    size(): number;
    get(i: number): { get(col: string): string; toString(): string };
  };
  static execute(sql: string): number;
}
`;

// ─── loadLibrary 存根声明 ─────────────────────────────────────────────────────

export const LOADLIBRARY_STUBS_DTS = `
// ============================================================
// 已知 loadLibrary 类库存根
// ============================================================

declare class PspoUtil {
  static getConfig(key: string): string | null;
  static formatDate(date: any): string;
}

declare class CommonUtil {
  static isNullOrEmpty(s: string | null): boolean;
  static trim(s: string | null): string;
  static now(): string;
}

/**
 * #include FormCommon; 引入表单通用函式库
 */
declare type FormCommonLib = {
  getField(name: string): string;
  setField(name: string, value: string): void;
  showAlert(msg: string): void;
  [fnName: string]: (...args: any[]) => any;
};
`;

// ─── MCP Internal Types ───────────────────────────────────────────────────────

export interface AllInOneResult {
  info: { id: string; name: string; start_node_id?: string; entry_node_id?: string };
  nodes: Array<{ 
    id: string; name: string; type: string; parentID?: string;
    table?: string; auto_exec?: boolean; pro_sign?: boolean; assign_policy?: string;
  }>;
  topology: Array<{ from: string; to: string; label: string; coj?: string }>;
  processes: Record<string, any>;
  forms: Record<string, FormData>;
  faps?: Array<{ artID: string }>;
}

export interface FormData {
  items: Array<any>;
  states: Array<any>;
  events: Record<string, string>;
  postJavaScript?: string;
}

export interface ProcessScripts {
  [hook: string]: string;
}
