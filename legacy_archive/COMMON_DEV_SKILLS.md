# 🛠 Agentflow 通用开发技能规范

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> **COMMON_DEV_SKILLS.md**
> ---

本文档定义了本工作区内 AI 助手的通用编码标准与行为准则。

## 1. Rhino Engine Compatibility (ANCIENT RHINO / ES3)
Agentflow 运行在极度古老的 Java Rhino 引擎上（约 2000 年代初期版本），其兼容性低于 ES5。**严禁使用任何现代 Javascript 特性。**
-   **强制要求**：仅能使用 `var` (严禁 `const`/`let`)。
-   **禁止**：所有箭头函数 `() => {}`。
-   **禁止**：模板字符串 (必须使用 `+` 拼接)。
-   **禁止**：解构赋值、展开运算符 `...`。
-   **禁止**：`forEach`、`map`、`filter` 等 ES5 数组方法（除非自行实现）。
-   **禁止**：`JSON.parse/stringify`（必须从类库加载 shim，如 `com.flowring.shenzhen.shim.JSON`）。

## 2. 函式库管理 (Library Management - CRITICAL)
There are two distinct types of library inclusion. **DO NOT CONFUSE THEM.**
| 方法 | 目标 | 作用域 | 本地物理路径 |
| :--- | :--- | :--- | :--- |
| **`#include Name;`** | **表单级函式库** (`FScriptLibrary`) | 仅限当前表单。代码在运行时即时展开。 | `表單/<表单名>/__lib__/<Name>.js` |
| **`loadLibrary("pkg.path")`** | **全局 Java/JS 类库** (`AF_ScriptLibrary`) | 全系统通用。由 PASE 动态加载。 | `library/` |
> [!IMPORTANT]
> - 编写代码前，先确认逻辑应放入全局 `library/` 还是表单专属的 `__lib__/`。
> - UI 辅助逻辑推荐使用 `#include`；核心业务逻辑推荐使用 `loadLibrary`。

## 3. 日志与调试 (Logging)
关键操作必须实现日志追踪。
-   **标准日志头格式**:
    ```javascript
    var logTitle = "[专案名][子节点][" + (typeof MyTask !== 'undefined' ? MyTask.getArtInstance().getAppValue("txtAppNumber") : "Global") + "]";
    CONTEXT.addDebugLog(logTitle + " 开始处理...");
    ```
-   使用 `addDebugLog` 打印调试信息，`addErrLog` 处理 catch 块，`addExeLog` 记录关键审计追踪。

## 4. 跨端上下文兼容 (Context)
使用以下模式编写可同时运行在 Server (PASE) 与 Client (Tomcat) 环境的代码：
```javascript
loadLibrary("com.flowring.shenzhen.Context");
CONTEXT = getContext(); // 自动返回 Server 或 Client 对象
CONTEXT_TYPE; // 值为 "Server" 或 "Client"
```

## 5. PDE 内部同步不变量 (Modern Sync Invariants)
在进行本地同步（push_to_pde）时，必须遵守以下 PDE 内部约束：
### A. 持久化不变量 (Persistence Invariant)
在表单 `onLoad` 中注入脚本时，必须确保其对应的 XML 属性中包含 `onLoadOrder="1"`。
- **后果**：缺失此属性会导致 PDE 打开表单时抛出 `NumberFormatException`。
### B. 高保真传输 (High-Fidelity Transport)
- **已解除限制**：旧版的 1700 字符限制已通过 MCP Bridge 解决。
- **现状**：支持单次推送数万行的 JS 逻辑，无需手动拆分 Phase。
### C. UI 状态重置 (Reflection)
同步完成后，`push_to_pde` 会通过反射清空 PDE 的 `m_insertObjectList` / `m_updateObjectList` 缓存，以重置 PDE 的“脏状态”并移除 `*` 标识。

---

## 6. 运行时观察与测试 (Runtime Observation)
推理与推送代码后，必须通过以下手段闭锁确认：
1. **即时清理**：使用 `clear_cache(target: "tomcat-form")` 确保 Web 侧刷新。
2. **原位测试**：使用 `test_rhino_code` 运行脚本片段，验证逻辑正确性与 Source Map 反溯。
3. **数据探测**：使用 `sql_query` 或 `mcp://pde-context/...` 资源获取实时环境状态。
4. **日志追踪**：配合 `CONTEXT.addDebugLog` 在 `catalina.out` 中实时观察。
 
 ---
 
 ## 7. DataMap 与复杂类型处理 (Complex Types)
 
 当使用 `wfci.createProcess` 或 `updateDataMap` 初始化含有**从表/表格 (Table)** 的表单时，单纯的 JS Object 不会被 Rhino 自动转换。
 
 - **模式约束**: 必须将 JS Array 转换为 `java.util.Vector<java.util.HashMap>`。
 - **自动处理**: `agentflow-mcp` 的 `start_workflow` 工具已内置此转换逻辑。如果你在 `test_rhino_code` 中手动编写，请参考以下模式：
   ```javascript
   var vec = new java.util.Vector();
   var row = new java.util.HashMap();
   row.put("col1", "val1");
   vec.add(row);
   dataMap.put("table_field", vec);
   ```
*参考：使用 `pase-doc methods pe.pase.ServerAPI` 获取完整方法列表。*