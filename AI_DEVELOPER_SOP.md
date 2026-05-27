# 📖 Agentflow AI Developer SOP (v2.0 · MCP Native)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> **AI_DEVELOPER_SOP.md**
> ---

本 SOP 旨在指导 AI 助手在 Agentflow 工作区内完成"勘测-开发-验证-同步"的完整生命周期。

---

## 阶段零：工具探测 (Discovery)

**作为 AI 助手，在进行任何实质性操作前，必须首先执行此探测流程：**

1. **环境发现**：运行 `list_projects` 获取当前环境的所有专案 ID。
2. **架构核对**：明确 `library/` 文件夹为全局 JS 库源码，`projects/` 为业务专案脚本。
3. **组织勘察**：运行 `search_org` 熟悉部门结构、成员分布及核心职务。
4. **API 勘察**：运行 `search_docs` 熟悉核心 API 类（使用 `ns: pase|wfci`）。
5. **本地物化 (Hydration)**：
   - 业务专案：运行 `pull_project` 到本地 `projects/{prjName}` 目录。
   - 全局库：从本地 `library/` 目录直接读取。
6. **工具熟悉**：熟悉 `Agentflow-Dev` (同步), `Agentflow-Runtime` (执行), `Agentflow-Doc` (文档) 三大服务器提供的工具集。
7. **深度分析**：针对特定项目运行 `inspect_artifact` 获取该专案的元数据。

---

## 第一阶段：现场勘测 (Reconnaissance)

**场景**: 收到需求或识别到 Bug 时。

1. **环境连通**：`ping_pde`
2. **项目物化 (Bootstrapping)**：如果本地 `projects/` 缺项目脚本，执行 `pull_project` 全向物化。
   - 工具：`pull_project`（内置 ES6 保护，不会覆盖本地已同步的源码）
3. **API 精准查阅 (Mandatory)**：在编写任何 Rhino 脚本前，必须通过文档引擎确认方法签名。
   - **优先级规则**：开发专案脚本 (Rhino) 必须优先参考 **PASE Doc**；定制 Java 开发参考 **WFCI Doc**。
   - **变量映射规则**：在脚本中严禁使用类名全称，必须使用自动注入的简称变量：
     - Tomcat (Web): `FormAPI` -> **`Form`**, `ClientAPI` -> **`Client`**
     - PASE (Server): `ServerAPI` -> **`Server`**, `Task` -> **`MyTask`**
   - 资源：使用 `inspect_doc` 或 `search_docs` 获取 API 详情。
4. **提取源码**：读取本地同步后的逻辑。
5. **理解表单**：使用 `inspect_artifact` (type: Form) 获取表单控件结构与业务字段。
6. **看懂流程**：通过 `pull_project` 生成的 `topology.yaml` 理解流转拓扑。
7. **核对执行者**：验证流程节点的派送对象与审批逻辑。
   - 工具：`search_org` (查找人员/职务), `get_manager_chain` (获取汇报链), `get_org_details` (查看职务成员)
8. **数据验证**：通过 SQL 确认数据库状态。
   - 工具：`sql_query`

---

## 第二阶段：本地开发 (Development)

**场景**: 明确逻辑后，开始编码。

1. **编辑**：修改 `./projects` 目录下对应的 `.js` 脚本，**可使用完整 ES6+ 语法**（`const`、箭头函数、模板字符串、解构等）。
2. **合规性检查**：确保脚本符合以下规范：
    - **Action 包裹规则**：
        - 表单层 Action 必须使用 `{ALL: ...}` 包裹。
        - 会签节点（Sign Node）脚本必须使用相位关键字（如 `{CSSIGN: ...}`）包裹。
        - 普通任务节点（Process Node）**严禁**使用包裹标签，直接编写代码。
    - **组件命名规范**: 
        - 必须使用语义化命名（如 txtReason）。
        - 标准事件 (`actionPerformed`) 推送后在本地映射为 `元件名.js` (如 `Button1.js`)。
    - **环境隔离规则**:
        - **PASE (Server Engine / Server)**: 处理节点逻辑。API: `Server`, `MyTask`。
        - **Web (Tomcat Server / Client)**: 处理表单业务及元件 Action。API: `Client`, `Form`。支持 `loadLibrary` & `#include`。
        - **Browser (Client Page / Page)**: 处理 UI 交互与 `postJavaScript`。无业务 API。使用 `Database.once("AF40_MT")` 需在支持的环境进行。
    - 使用 `dataMap.put()` 而非直接赋值
    ### 1.4 瀏覽器端同步陷阱 (Browser Sync Pitfalls)
    - **大小寫敏感性**：PDE 中的屬性如 `onLoad` 和 `onClick` 必須嚴格匹配大小寫。
    - **URI 路由機制**：已於 v1.0.1 修正。當前 MCP Server 在處理組件事件時，URI 會包含組件名（如 `btnSave.onclick.js`），有效防止事件衝突。
    - **最佳實踐**：
        - 在同步瀏覽器端脚本前，先執行 `inspect_component` 確定 PDE 中的準確屬性名。
        - 若發生同步異常或內容被空置，應優先使用 `update_component_property` 進行強制覆蓋。
    - **引擎限制**：**不使用** `async/await`（Rhino 不支持，MCP 會拒絕推送）。

---

## 第三阶段：高保真验证 (High-Fidelity Verification)

**场景**: 代码编写完成后，推送前或推送后必须进行真实环境验证。

1. **零 Mock / 高保真模拟验证**：在真实的 Agentflow 进程（Tomcat 或 PASE）中执行脚本，测试或模拟逻辑。
   - 工具：**`execute_script`**
   - 参数：`code` (逻辑代码), `target` ("server" | "client" | "wfci"), `taskId` (可选), `artInsId` (可选)
   - **server 验证**：绑定 `taskId` 并自动注入 `Server` 与 `MyTask` 的真实运行上下文，用于验证 PASE 节点逻辑。
   - **client 验证**：在 Tomcat 环境中注入 `Form` 与 `Client` 的高保真 JS Mock，用于验证表单相关逻辑。
   - **wfci 验证**：直接在 Tomcat 中立的 scope 中执行，提供系统控制特权 API（如 `Packages.com.flowring.WebSystem`）。
2. **IDE 自动化验证**：若涉及 PDE 界面操作，在 PDE 客户端执行脚本。
   - 工具：**`execute_pde_script`**
   - 自动注入 `pde` (主窗口句柄) 变量。
3. **验证通过标志**：脚本返回预期结果，且 Console 日志中无 Java 异常堆栈。

---

## 第四阶段：同步入库 (Synchronization)

**场景**: 验证通过，将代码持久化到 PDE 数据库。

1. **推送代码**：将 ES6+ 代码双写入库（自动 Babel 降级 + Shadow 存档 + Source Map 生成）。
   - 工具：`push_to_pde`，参数 `resourceUri`（`mcp://pde-scripts/...`）、`code`
2. **清理缓存**：推送成功后，使修改在 WebAgenda 和 PASE 中生效。
   - 工具：`clear_cache`，参数 `target`（`pase` / `tomcat-form` / `all`）
   - **注意**：`push_to_pde` 默认 `clearCacheAfterPush: true`，会自动清理 PASE 缓存；Tomcat 表单缓存需单独调用 `clear_cache(target: "tomcat-form")`。

---

## 第五阶段：业务联调 (Integration Testing)
 
 **场景**: 代码已入库，需要手动或通过浏览器验证业务闭环。
 
 1. **生成访问入口**：对于需要人工介入的节点，生成免密链接。
    - 工具：`generate_sso_url`
    - 参数：`targetId` (TaskID 或 StandaloneAppID), `targetType` ("task" / "standalone_app")
 2. **模拟业务发起**：使用 `start_workflow` 触发全流程测试。
    - 工具：`start_workflow`
    - 参数：`prjId`, `flowName`, `initDataMap` (支持 `Vector<HashMap>` 表格数据)
 
 ---
 
 ## SSO 与表单开启（参考）
 
 > [!TIP]
 > 现在你可以直接通过 `generate_sso_url` 工具生成加密链接，复制到浏览器地址栏即可免密进入指定表单，极大地加速了“修改-验证”循环。
 
 ---
 
  > [!TIP]
 > **AI 建议策略**：AI 应主动建议执行第三阶段的步骤，例如："我已完成代码修改，建议在推送前先使用 `execute_script` 做原位验证，你希望进行测试吗？"

 > [!CAUTION]
 > **MCP 工具链故障处理**：若你在执行过程中发现 MCP 工具报错、同步逻辑异常或解析错误，请**停止自我修复**。你应该：
 > 1. 记录完整的错误日志与导致错误的输入用例。
 > 2. 将此故障现象反馈给用户。
 > 3. 等待用户指派专门的架构/开发 Agent 进行工具链维护。
