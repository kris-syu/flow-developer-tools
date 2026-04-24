# 📖 Agentflow AI Developer SOP (v2.0 · MCP Native)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> **AI_DEVELOPER_SOP.md**
> ---

本 SOP 旨在指导 AI 助手在 Agentflow 工作区内完成"勘测-开发-验证-同步"的完整生命周期。

---

## 阶段零：工具探测 (Discovery)

**作为 AI 助手，在进行任何实质性操作前，必须首先执行此探测流程：**

1. **环境发现**：运行 `list_projects` 获取当前环境的所有专案 ID。
2. **组织勘察**：运行 `search_org` 熟悉部门结构、成员分布及核心职务。
3. **API 勘察**：运行 `search_pase_docs` 或 `search_wfci_docs` 熟悉核心 API 类。
4. **资源发现**：运行 `list_resources` 查看所有可用的虚拟资源路径。
5. **脚手架物化**：运行 `pull_project` 将远端专案物理同步到本地 projects 目录。
6. **工具熟悉**：运行 `list_tools` 熟悉 `push_to_pde`、`test_rhino_code`、`export_project` 等。
7. **深度分析**：针对特定项目运行 `mcp://pde-context/<prjId>` 获取该专案的完整上下文。

---

## 第一阶段：现场勘测 (Reconnaissance)

**场景**: 收到需求或识别到 Bug 时。

1. **环境连通**：`ping`
2. **项目物化 (Bootstrapping)**：如果本地 `projects/` 缺项目脚本，执行 `pull_project` 全向物化。
   - 工具：`pull_project`（内置 ES6 保护，不会覆盖本地已同步的源码）
3. **API 精准查阅 (Mandatory)**：在编写任何 Rhino 脚本前，必须通过文档引擎确认方法签名。
   - 资源：`mcp://docs/<namespace>/class/<className>` & `mcp://docs/<namespace>/method/...`
   - 工具：`search_pase_docs` (Server/Form) / `search_wfci_docs` (RMI/DB)
4. **提取源码**：读取目标节点的当前线上逻辑。
   - 资源：`mcp://pde-scripts/<prj>/<flow>/<node>/<hook>`
5. **理解表单**：获取表单控件结构与业务字段。
   - 资源：`mcp://pde-forms/<prj>/<form>`
6. **看懂流程**：通过 Mermaid 图快速理解流转拓扑。
   - 资源：`mcp://pde-flows/<prj>`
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
        - **Browser 层** (browser/): 严禁调用 Server/Form/Client API。
        - **Rhino 层** (rhino/): 使用 `Database.once("AF40_MT")` 进行数据库操作。
    - 使用 `dataMap.put()` 而非直接赋值
    - `loadLibrary` 路径引用正确
    - **不使用** `async/await`（Rhino 不支持，MCP 会拒绝推送）

---

## 第三阶段：原子化验证 (Verification)

**场景**: 代码编写完成后，推送前必须验证。

1. **Mock 测试**：在 PDE 的 Rhino 引擎中原位执行，模拟 dataMap 数据注入。
   - 工具：`test_rhino_code`，参数 `code`、`mockDataMap`、`targetFunc`
   - MCP Server 自动注入 `CONTEXT`、`Server`、`dataMap` mock 对象
   - 报错时自动通过 Source Map 反溯到 ES6 源码行号
2. **验证通过标志**：`test_rhino_code` 返回结果中无 `isError: true`。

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
 > **AI 建议策略**：AI 应主动建议执行第三阶段的步骤，例如："我已完成代码修改，建议在推送前先使用 `test_rhino_code` 做原位验证，你希望进行测试吗？"
