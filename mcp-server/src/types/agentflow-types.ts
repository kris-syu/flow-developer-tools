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
//   2. 禁止 async/await：Rhino 1.7 不支持，Babel 也无法安全降级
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
 * 
 * @example
 * var name = dataMap.get("applicantName");
 * dataMap.put("status", "已审核");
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
 * 日志输出到 PASE Server 的 log 文件，可通过 debug-cli eval 查看
 */
declare var CONTEXT: {
  addInfoLog(message: string): void;
  addErrLog(message: string): void;
  addWarningLog(message: string): void;
  addDebugLog(message: string): void;
};

/**
 * Server — 服务器端日志接口（在部分节点类型中可用，功能与 CONTEXT 类似）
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
 * 在 Sign 节点和 IAP 节点的 Action 中自动注入
 */
declare var MyTask: {
  getID(): string;
  getInstanceID(): string;
  getMemberID(): string;
  getRoleID(): string;
  getStartTime(): number;
  getTaskState(): string;  // "RUNNING" | "FINISHED" | "INITIAL"
};

// ─── Java 互操作层（Rhino 特性，可直接调用 Java 类）────────────────────────

/** @namespace Rhino 中可通过 java.xxx 直接访问 Java 核心类 */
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
    class Thread {
      static sleep(millis: number): void;
    }
    class Math {
      static floor(n: number): number;
      static ceil(n: number): number;
      static round(n: number): number;
    }
  }
  namespace util {
    /** 通用 HashMap，Rhino 中常用于参数传递 */
    class HashMap {
      put(key: string, value: any): void;
      get(key: string): any;
      containsKey(key: string): boolean;
      size(): number;
      toString(): string;
    }
    /** 通用 ArrayList */
    class ArrayList {
      add(item: any): boolean;
      get(index: number): any;
      size(): number;
      isEmpty(): boolean;
    }
    /** Base64 编解码（Rhino 1.7+）*/
    namespace Base64 {
      function getEncoder(): { encodeToString(bytes: any): string };
      function getDecoder(): { decode(s: string): any };
    }
  }
}

// ─── Agentflow 内部类型 ───────────────────────────────────────────────────────

interface AfMember {
  getID(): string;
  getLoginID(): string;
  getUserName(): string;
  getMainRoleID(): string;
  isResign(): boolean;
  isDeniedLogin(): boolean;
  getJobLevel(): string;
}

interface AfTask {
  getID(): string;
  getMemberID(): string;
  getRoleID(): string;
  getInstanceID(): string;
  getStartTime(): number;
  getTaskState(): string;
  getArtInstance(): { getID(): string; getArtID(): string } | null;
}
`;

// ─── Agentflow Java API 声明 ──────────────────────────────────────────────────

export const AGENTFLOW_API_DTS = `
// ============================================================
// Agentflow WFCI / PASE API 类型声明
//
// wfci：在 spy.jsp eval 上下文中全局注入（debug-cli eval 使用）
// pe.pase.ClientAPI：在 Rhino Action 内部通过 loadLibrary 引用
//
// 注意：实际 Java 类的完整 API 请使用 pase-doc / wfci-doc CLI 查询
// ============================================================

/**
 * wfci — WFCI 接口（仅在 spy.jsp eval 上下文中可用）
 * 在 Rhino Action 脚本内部请使用 pe.pase.ClientAPI
 *
 * @example （在 debug-cli eval 中使用）
 * var mem = wfci.getMember("administrator");
 * print(mem.getUserName());
 */
declare var wfci: {
  getMember(memberId: string): AfMember | null;
  getTask(taskId: string): AfTask | null;
  getAFTask(taskId: string): AfTask | null;
  getTaskOfRootTask(rootTaskId: string): { size(): number; get(i: number): AfTask };
  createProcess(userId: string, proId: string, args: any, sync: boolean): string;
  createFreqArtInstance(artId: string): { getID(): string; getArtID(): string } | null;
  getNextManagerByID(memberId: string): string | null;
  clearCache(): void;
};

// ─── loadLibrary 工具类（在 Rhino Action 中使用）──────────────────────────────

/**
 * loadLibrary("com.flowring.shenzhen.db.DBUtil")
 * 数据库工具类（最常用）
 * 
 * @example
 * loadLibrary("com.flowring.shenzhen.db.DBUtil");
 * var rows = DBUtil.query("SELECT * FROM MyTable WHERE id = '" + id + "'");
 * for (var i = 0; i < rows.size(); i++) {
 *   var row = rows.get(i);
 *   var val = row.get("columnName");
 * }
 */
declare class DBUtil {
  static query(sql: string): {
    size(): number;
    get(i: number): { get(col: string): string; toString(): string };
  };
  static execute(sql: string): number;
  static queryWithParams(sql: string, params: string[]): any;
  static getConnection(): any;
}

/**
 * Agentflow 系统配置读取器
 * loadLibrary("com.flowring.shenzhen.SystemConfig")
 */
declare class SystemConfig {
  static get(key: string): string | null;
}

// ─── 重要注意事项（AI 必读）────────────────────────────────────────────────────

/**
 * ⚠️ 以下是高频错误场景，AI 必须在编写代码时主动规避：
 *
 * 1. SQL 拼接注入：禁止 "SELECT * WHERE id = '" + userInput + "'"
 *    → 使用 DBUtil.queryWithParams 或通过 WFCI API 获取数据
 *
 * 2. 忘记 null 检查：wfci.getMember(id) 和 dataMap.get(key) 可能返回 null
 *    var mem = wfci.getMember(id);
 *    if (!mem) { CONTEXT.addErrLog("Member not found: " + id); return; }
 *
 * 3. 中文字段编码：dataMap.get() 返回的中文值可能有编码问题
 *    → 通过 new java.lang.String(val.getBytes("ISO-8859-1"), "UTF-8") 修复
 *
 * 4. 大数字精度：Rhino 中 Java long 可能失去精度
 *    → 使用 String(javaLongValue) 转字符串后再处理
 */
`;

// ─── loadLibrary 存根声明 ─────────────────────────────────────────────────────

export const LOADLIBRARY_STUBS_DTS = `
// ============================================================
// 已知 loadLibrary 类库存根
// 本工作区使用的主要类库（REFERENCE_STANDARDS.md §3）
//
// 引用方式：loadLibrary("完整类名");
// 注意：loadLibrary 是全局函数，不是 import/require
// ============================================================

/**
 * 预购预售业务类库
 * loadLibrary("com.carrefour.pspo.PspoUtil")
 */
declare class PspoUtil {
  static getConfig(key: string): string | null;
  static formatDate(date: any): string;
}

/**
 * 通用工具类
 * loadLibrary("com.flowring.shenzhen.CommonUtil")
 */
declare class CommonUtil {
  static isNullOrEmpty(s: string | null): boolean;
  static trim(s: string | null): string;
  static now(): string; // 返回格式化的当前时间字符串
}

// ─── #include 表单级函式库（仅在同一表单内有效）──────────────────────────────

/**
 * #include FormCommon; 引入表单通用函式库
 * 注意：#include 不是 JS 语法，是 Agentflow 的预处理器指令
 * MCP Server 不会转译 #include，它由 Agentflow 运行时在脚本执行前展开
 */
type FormCommonLib = {
  getField(name: string): string;
  setField(name: string, value: string): void;
  showAlert(msg: string): void;
  // 实际函数由表单级 FScriptLibrary 定义，此处为类型占位
  [fnName: string]: (...args: any[]) => any;
};
`;
