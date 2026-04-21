# 🖥️ Agentflow 服务端 (PASE) 运行时开发技巧

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [COMMON_DEV_SKILLS.md](COMMON_DEV_SKILLS.md) -> **SERVER_DEV_SKILLS.md**
> ---

# 🖥 Agentflow 服务端开发技能规范
本指南专注于 **服务端运行时 (PASE)** 的开发，适用于 `Pro_GenInf`、`Sign_GenInf` 及 `Iap_GenInf` 等节点的脚本逻辑。


## 1. 核心全局对象
- **`Server`** (pe.pase.ServerAPI): 服务端操作的所有入口。

- **`MyTask`** (pe.pase.Task): 节点钩子内的核心上下文对象。用于访问当前任务、流程实例及表单数据。

- **`CONTEXT`**: 若引用了 `com.flowring.shenzhen.Context`，请使用 `CONTEXT` 进行统一日志输出与工具调用。


## 2. 业务数据访问 (Source of Truth)
在此工作区开发新逻辑时，应避免依赖类似 `CCFS_DATA` 这种第三方维护的同步表。

- **推荐模式**: 直接通过表单实例访问实时数据。
    ```javascript
    var artIns = MyTask.getArtInstance();
    var dataMap = artIns.getAppDataMap();
    var val = dataMap.get("FieldID");
    ```

- **更新数据**:
    ```javascript
    artIns.setAppValue("FieldID", "NewValue");
    Server.setArtInstance(artIns); // 将更改持久化回数据库
    ```


## 3. 节点 Action 开发标准
遵循“厚库薄节点”原则：复杂逻辑封装在 `library/` 中，节点 Action 仅作为轻量级入口。

### PreAction / Action 钩子示例
```javascript
loadLibrary("com.yourproject.BusinessService");
var logTitle = "[Server][业务节点]";
try {
    var result = processBusinessLogic(MyTask); // 在 library 中定义的逻辑
    if (!result) {
        // 处理业务逻辑失败
    }
} catch (e) {
    Server.addErrLog(logTitle + " 执行异常: " + e);
}
```

## 4. 数据库操作 (Database)
优先使用 `library/` 中提供的 `Database` 封装类，或通过 `Server` 执行 SQL。
```javascript
loadLibrary("com.flowring.shenzhen.DB");
Database.share(DB_AF40_MT).query("SELECT ... WHERE id=?", [id]);
```

*注意：务必使用参数化查询（`?` 占位符）以防止 SQL 注入。*


## 5. PDE 内部同步与状态管理 (Modern Sync Patterns)
在通过 `push_to_pde` 进行代码同步时，必须遵循以下底层技术规范以确保 PDE 稳定运行：

### A. 脚本持久化不变量 (Persistence Invariant)
*   **同步要求**: 在表单的 `Properties` 中写入 `onLoad` 脚本时，必须成对提供 `onLoadOrder="1"`。
*   **后果**: 若缺失 `onLoadOrder`，PDE 在打开表单时会抛出 `java.lang.NumberFormatException: null`，导致设计界面无法进入。

### B. 高保真传输 (High-Fidelity Transport)
*   **状态**: 1700 字符限制已解除。MCP Bridge 采用全量 payload 传输，支持超长脚本一键推送。

### C. UI 状态重置 (God Mode Reset)
*   **原理**: PDE 内存使用 `m_insertObjectList`、`m_updateObjectList` 等私有 Map 跟踪脏数据（Dirty State）。
*   **解决**: `push_to_pde` 会通过 **Java 反射** 强制清空这些列表并调用 `PM.setProjectModify(false)`。
*   **效果**: 推送成功后，PDE UI 中的 `*`（修改中标识）会自动消失，切换到“已保存”状态。


## 6. 缓存刷新 (Clearcache)
在推送了修改全球常量或系统行为的代码后，必须向环境发送 `clearcache` 命令。
- **推荐**: 使用 `clear_cache(target: "pase")` 工具。
---
*参考：使用 `pase-doc methods pe.pase.ServerAPI` 获取完整方法列表。*