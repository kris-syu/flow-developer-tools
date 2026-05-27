# 📚 Agentflow / Uniportal 领域概念知识库 (Domain Knowledge Base)

> [!IMPORTANT]
> **SSOT 導引**：本文件是工作區規範的一部分。在執行任何開發動作前，請務必請查閱 **[README.md](README.md)** 以瞭解全局架構與文件優先順序。

本文档整理了华苓 Agentflow / Uniportal 相关的一切架构定义、术语缩写与产品设计范式。任何接手本系统分析或辅助开发的 AI 必须以此文档为先验认知依据，**不要再向开发者询问以下常识性问题**。

### 📌 辅助架构文档 (Extended Guides)
- [Agentflow 核心 SOP (AI_DEVELOPER_SOP.md)](AI_DEVELOPER_SOP.md)
- [现代架构模式指南 (SHARED_LIBRARIES/ARCHITECTURAL_PATTERNS.md)](project_notes/SHARED_LIBRARIES/ARCHITECTURAL_PATTERNS.md)
- [零售业务领域知识库 (DOMAIN_KNOWLEDGE_RETAIL.md)](project_notes/DOMAIN_KNOWLEDGE_RETAIL.md)
- [DB_JS 深度指南 (SHARED_LIBRARIES/DB_JS.md)](project_notes/SHARED_LIBRARIES/DB_JS.md)

---

## 0. 工作區核心架構：專案與函式庫隔離 (Isolation Architecture)

### 0.1 雙軌並行目錄
在 Agentflow AI 原生開發工作區中，代碼被嚴格劃分為兩大獨立實體：

1.  **業務專案 (Business Projects)**
    - **本地路徑**：`/projects/{ProjectName}/`
    - **URI 路由**：`af://{ProjectName}/{ArtifactType}/{NodePath}/{Hook}.js` (推薦) 或 `mcp://pde-scripts/...`
    - **職責**：存放特定業務流程、表單元件的私有邏輯。
    - **同步**：使用 `pull_project` 和 `push_to_pde`。

2.  **全局函式庫 (Global Libraries)**
    - **本地路徑**：`/library/{package/path}/{ClassName}.js`
    - **URI 路由**：`af://library/{package/path}/{ClassName}.js`
    - **職責**：存放跨專案共享的通用 Logic、工具類、Polyfills。
    - **同步**：`library` 在 MCP 內部被視為一個**平級的、固定名稱為 `library` 的虛擬專案**。

### 0.2 開發治理原則
- **下沉原則**：凡是具備通用價值的邏輯，必須從專案腳本中“下沉”到 `library/`。
- **引用規範**：專案腳本通過 `loadLibrary("package.path.ClassName")` 引用庫。
- **路由嚴謹性**：推送到庫時，`resourceUri` 的專案名部分必須強制使用小寫的 `library`。

### 0.3 本地 Java 二次開發與定製項目 (Java Secondary Development)
- **本地路徑**：`/Users/kristian/Developer/agentflow` (IDEA 管理的多子模組 Java 專案)。
- **定位**：針對特定客戶的定製化 API、底層擴展、以及核心後台排程（如數據清理 `PoofE`、中繼器 `DbLogRelay`、`DeletionHook` 接口等）的 Java 定製與二次開發。
- **客製專案技術文檔**：
  * [舊資料刪除專案規格概要 (project_notes/全局配置/SPEC_SUMMARY.md)](project_notes/全局配置/SPEC_SUMMARY.md)
  * [技術決策與妥協紀錄 (project_notes/全局配置/DECISIONS.md)](project_notes/全局配置/DECISIONS.md)
  * [商品預購預售專案規格概要 (project_notes/商品預購預售/SPEC_SUMMARY.md)](project_notes/商品預購預售/SPEC_SUMMARY.md)
  * [技術決策與妥協紀錄 (project_notes/商品預購預售/DECISIONS.md)](project_notes/商品預購預售/DECISIONS.md)
- **編譯與部署流**：
  - **VSCode 角色**：用於代碼編寫、Git 規範提交。已配置 `.project`、`.classpath` 和 `.vscode/settings.json`，通過工作區相對路徑（軟鏈接 `lib-tomcat-app`, `lib-tomcat-sys`, `lib-classes`, `lib-m2`）引用 Tomcat 的 `lib`、`classes` 以及本地 Maven 倉庫 `~/.m2/repository` 兼容類路徑，消除紅線誤報。
  - **IDEA 角色**：用於實際的編譯和部署。寫完代碼保存後，**必須切回 IDEA 點擊 `Build -> Build Artifacts`**，將各模組自動打包成 `.jar` 部署輸出至 `/Users/kristian/Sites/tomcat-9.0.100/webapps/WebAgenda/` 下的對應目錄。

---

### 1.1 原生运行环境 (Standard Agentflow Runtime)
**这是生产脚本的 SSOT。** 脚本在 PDE 保存后，由系统原生注入。

| 环境层级 | 原始 Java 接口/类 | 自动注入变量名 | 类型 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **Web (Tomcat)** | `pe.pase.FormAPI` | **`Form`** | Interface | 表单、元件 Action 核心接口。 |
| **Web (Tomcat)** | `pe.pase.ClientAPI` | **`Client`** | Interface | 客户端接口（注：原生注入通常仅限特定 Hook）。 |
| **Server (PASE)** | `pase.server.ServerAPI` | **`Server`** | Interface | 节点逻辑核心接口。 |
| **Server (PASE)** | `pe.pase.Task` | **`MyTask`** | **Class** | 当前执行的任务上下文对象。 |

### 1.2 MCP 测试增强环境 (MCP Execution Context)
**仅在 `execute_pde_script` 或 `execute_pase_script` 工具中可用。** 用于辅助探测与验证。**严禁**出现在生产脚本中。

| 环境层级 | 自动注入变量名 | 原始 Java 类型 | 注入来源 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| **Web (Tomcat)** | **`WFCI`** | `si.appagent.DefaultWFCI` | `mcp-spy` | 真实的系统命令接口，用于越权探测。 |
| **Web (Tomcat)** | **`Client`** | `com.flowring.util.User.Client`| `mcp-spy` | 强制从当前 Session 抓取的真实客户端实例。 |
| **PDE (IDE)** | **`pde`** | `pde.PDEFrame` | `mcp-spy` | 真实的 PDE 窗口句柄，用于 UI 自动化。 |
| **公共** | **`out`** | `java.io.PrintStream` | `mcp-spy` | 被劫持的 `System.out`，用于日志回传。 |

> [!CAUTION]
> **代码隔离警告**：
> 在编写 `projects/` 下的业务脚本时，只能使用 **1.1 节** 中的原生变量。
> 如果在生产代码中使用 `WFCI` 或 `pde`，将导致生产环境发生 `ReferenceError`。

> [!IMPORTANT]
> **Form.getComponent(name) 必读**：
> - `name` 参数必须是组件的 **Access Name** (逻辑名称，如 `btnSave`, `tblReason`)。
> - **严禁** 使用 `ITEM4`, `TextField1` 等物理 ID 或默认 ID。
> - 命名来源：请查阅表单目录下的 `fields.yaml`。

> [!CAUTION]
> **API 隔离红线**：
> - **Browser 端** 没有任何业务 API（无 `Form`, `Client`, `Server`）。
> - **WFCI Doc** 仅供 Java 定制开发参考，**Rhino 开发必须以 PASE Doc 为准**。

---

## 2. 数据库业务架构

Agentflow 是重度依赖数据库储存图形界面定义和业务脚本的图形化节点流程引擎。所有关系通过 `ParentID` 与 `PrjID`/`ProID` 建立嵌套树状依赖结构。

### 2.1 核心表名与术语对照

> [!IMPORTANT]
> **多数据库架构规则**：
> - **Agentflow40**: 系统级主数据库，存储所有 PDE 定义和 PASE 运行时数据。
> - **AF40_MT**: 业务支撑数据库。原则上所有“业务相关支撑表”均需建立在此库中（除非有特殊性能需求）。
> - 两者共享物理连接，通过全路径引用实现跨库操作。

> [!TIP]
> **短期资料库 (SessionConnection)**：
> 在 Rhino 脚本中使用 `pe.pase.SessionConnection` 时，由于连接已预先绑定目标数据库，**无需**使用全路径前缀。短期资料库的配置可在 `AF_DBServer` 表中查询，或在 PDE 的“设定 > DB 服务伺服器”中进行管理。

| 数据表 | 俗称 | 职责 |
| :--- | :--- | :--- |
| `Project` | 专案 | 业务最顶层容器。树的根。 |
| `Pro_GenInf` | 一般流程节点 | 若 `ParentID = PrjID` 则是根流程；否则是某父流程的子节点。PRO 开头≠根流程。 |
| `CreatePro_GenInf` (CP) | 触发节点 / 呼叫子流程 | 触发并等待新分支流程，挂在父流程下。含 `PreAction`/`PostAction`/`EndConditionScript`。 |
| `Sign_GenInf` (SGN) | 一般签核节点 | 等待人为审批。含 `PreAction`/`DispatchAction`/`PostAction`。 |
| `Iap_GenInf` (IAP) | 智慧签核 | 更复杂的签核节点。含 `StartAction`/`PreAction`/`DispatchAction`/`PostAction`/`EndAction` 等。 |
| `Mfp_GenInf` (MFP) | 多功能节点 | 聚合不同状态与流程动作的复合节点。 |
| `Art_GenInf` + `ART*_Form` | 表单定义 | 表单模板主数据。**极度特化的复合 Property 结构，禁止自动回写。** |
| `Freqap` | 应用程序 (MFP) | 不绑定特定流程、直接由用户启动的独立表单。**技术上与表单完全相同**，但在代码执行时无 `Task` 对象。 |
| `AF_ScriptLibrary` | 函式库 | 全局公用工具脚本/类库，映射至本地 `library/` 目录。 |

---

## 2. 浏览器端进阶对象 (Undocumented Hacks)

虽然 **Browser (Client Page)** 端在官方层面上没有披露任何业务 API，但在实际探测中可以使用以下隐藏对象：

- **`DynamicForm`**：浏览器端表单对象。非产品公开 API，属于进阶 Hack 用法。可用于在浏览器端直接获取/设置组件状态，但由于无官方文档支持，使用时需实地探测其成员。
- **`onLoad` / `postJavaScript`**：严格运行在浏览器沙箱中。**严禁调用 `Form` (FormAPI) 或 `Client` (ClientAPI)**，主要用于 DOM 操作、CSS 注入或第三方 JS 插件集成。
| `AF_ScriptForder` | 函式库文件夹 | 函式库的层级目录结构。 |

### 2.2 拓扑与状态相关表

| 数据表 | 职责 |
| :--- | :--- |
| `Art_State` | 表单状态定义。字段：`AstID`, `ArtID`, `PrjID`, `Name`。每个状态代表表单流转的一个阶段。 |
| `Pro_Lnk` | 节点间连线定义。字段：`FromProcessID`, `ToProcessID`, `CojID`。连线本质是表单状态的引用。 |
| `Con_Term` | 连线与状态的映射关系。`CojID → AstID`，即"走这条线时触发了哪个状态"。 |
| `PRO_SIGN_STATE` | 签核节点允许显示的状态列表。 |

### 2.3 树形结构判定规则

- `ParentID = PrjID` → 该节点是**根流程**
- `ParentID = 某 ProID` → 该节点是**子流程/子节点**
- PRO 开头不代表根流程，需检查 `ParentID`

---

## 3. 组织架构与权限 (Organization & Roles)

Agentflow 维护一套树状的组织结构，支持部门、职务与人员的深度关联。

### 3.1 核心组织表

| 数据表 | 职责 | 关键字段 |
| :--- | :--- | :--- |
| `Dep_GenInf` | 部门 (Department) | `DepID`, `DepName`, `ParDepID` (上级部门) |
| `Rol_GenInf` | 职务 (Role) | `RoleID`, `RoleName`, `DepID` (所属部门) |
| `Mem_GenInf` | 人员 (Member) | `MemID` (内部ID), `LoginID` (登录名), `UserName`, `JobLevel`, `SignLevel`, `Synopsis` |
| `Rol_Mem` | 职务-人员关联 (N:N) | `RoleID`, `MemID` |
| `PrjRol_GenInf`| 专案职务 (Project Role) | 隶属于特定专案的特殊分组。 |
| `PrjRol_Mem` | 专案职务成员 | 专案职务与人员的关联。 |

---

---

## 4. 运行环境与 Action 类型 (Rhino vs Browser)

> [!IMPORTANT]
> **绝对准则**：数据库操作必须在 **Rhino 环境** 完成。**Browser 环境** 仅用于 UI 呈现。

### 4.1 环境特性对比

| 维度 | Rhino 环境 | Browser 环境 |
| :--- | :--- | :--- |
| **宿主** | Tomcat / PASE Server | 用户浏览器 (Chrome/Edge/...) |
| **可用对象** | `Form`, `Server`, `Client`, `WFCI`, `Database`, `java.*` | `DynamicForm`, `window`, `document`, `jQuery` |
| **典型钩子** | `openFormAction`, `ActionPerform` (Rhino) | `onLoad`, `onclick`, `onchange` (Browser) |
| **数据能力** | **读写数据库、调用真实 API** | **UI 交互与临时数据修改** |

### 4.2 高保真验证模型 (Zero-Mock Model)
自 2026-04-30 起，所有脚本验证必须弃用 Mock，直接在真实环境中运行：
1. **本地开发**：在本地编写 ES6 代码。
2. **安全推送**：严禁绕过 `push_to_pde` 使用直接 SQL 或手动 `update_property` 修改 `flowScript` XML 的方式修改脚本设置。
3. **真实反馈**：`execute_script` 劫持目标进程的 `System.out` 并回传真实的 Java API 执行结果。

---

## 5. 流程节点执行规范 (Process Execution Model)

### 5.1 自动执行节点 (Auto-Execution)
- **判定条件**: `Pro_GenInf.AutoExec = 'true'`。
- **本地映射**: 脚本始终命名为 `autoAction.js`。
- **核心逻辑**: 节点送达后自动触发 `autoAction.js` 并立即送出，**无表单停留阶段**。
- **开发要求**: **必须**在脚本内显式确定下一关路径 (SubmitPath)，否则会导致流程中断或送出失败。

### 5.2 签核节点类型 (Sign-off Nodes)
- **一般签核**: `Pro_GenInf.ProSign = 'true'`。用户可见签核意见栏和路径选择，但非会签模式。
- **常规节点**: `ProSign = 'false'`。用户只能直接送出，无意见栏。
- **派送策略**: 支持 `Random` (任一人) 和 `Queue` (伫列) 模式。

## 6. 脚本命名与环境规范 (Naming & Environment)

### 6.1 脚本命名契约
- **应用按钮 (Artifact Items)**: 
  - 标准事件 (`actionPerformed`) 命名为 `元件名.js` (如 `Button1.js`)。
  - 特殊事件命名为 `元件名_方法名.js`。
- **流程动作 (Process Actions)**: 
  - `action` 钩子统一命名为 `autoAction.js`。

### 6.2 严苛的环境隔离
- **Browser 层**: 位于 `browser/` 目录下的脚本（如 `onLoad`, `onClick`）由浏览器引擎执行。
- **禁忌**: **严禁**在此类脚本中调用 `ServerAPI`, `ClientAPI`, `FormAPI` 或 `Database`。系统未向浏览器端暴露这些接口，强行调用会导致运行时崩溃。

## 7. 同步坑点与技术解决方案 (Technical Gotchas)

### 7.1 乱码修复 (Character Encoding)
- **现象**: PDE XML 属性中的 `flowScript` 是 Base64 编码，解码后可能出现乱码。
- **方案**: 必须使用 `java.util.Base64.getMimeDecoder()` 处理，并以 `UTF-8` 构造 Java 字符串。

### 7.2 PDE 单行代码问题
- **现象**: 某些存量流程脚本拉取后呈单行排列且包含 `\"` 转义符。
- **原因**: 历史工具链双重转义导致。
- **方案**: 拉取逻辑已加入自动解转义 (Unescape)，但由于原始数据缺失换行符，建议手动格式化后重新 `push_to_pde` 进行物理固化。

---

## 8. 生命周期挂载点 (Action 钩子)

| Action 字段 | 触发时机 | 节点类型 |
| :--- | :--- | :--- |
| `Action` | 自动执行节点的主体代码。**仅当 `AutoExec = true` 时才有意义** | `Pro_GenInf` |
| `PreAction` | 节点/流程进入的第一瞬间 | 所有节点 |
| `DispatchAction` | 决定分派对象或流转逻辑 | PRO/SGN/IAP |
| `PostAction` | 节点执行完毕、离开前 | 所有节点 |
| `StartAction` | IAP/MFP 类节点启动时 | IAP/MFP |
| `EndAction` | IAP/MFP 类节点结束时 | IAP/MFP |
| `EndConditionScript` | 判断是否满足结束条件 | PRO/CP |
| `GroupSign*` | 批次签核专用钩子，通常值为 `false`（禁用），无需生成本地文件 | SGN/IAP |
| `StartAction` | 智慧签核（IAP）或动态加会签（AddAS）启动时 | IAP / AddAS |
| `EndAction` | 智慧签核（IAP）或动态加会签（AddAS）结束时 | IAP / AddAS |

**节点执行顺序规约**：
- **一般任务节点**：`PreAction` → `DispatchAction` → (用户操作表单) → `PostAction`
- **智慧签核 (IAP) / 动态加会签 (AddAS)**：`StartAction` → `PreAction` → `DispatchAction` → (用户操作表单) → `PostAction` → `EndAction`

---

## 4. 表单 Property 结构解析

`ART*_Form` 表的 `Property` 字段是一套极度定制化的 KV 字符串，格式为 `[key=value][key=value]...`。

### 4.1 重要属性字段

| Property Key | 含义 | 说明 |
| :--- | :--- | :--- |
| `[bounds=...]` | 坐标与尺寸 | 明文。格式为 `x,y,width,height`。 |
| `[dbtype=...]` | 数据存储类型 | 明文。如 `varchar`、`nvarchar`、`boolean` 等。 |
| `[dbsize=...]` | 数据最大长度 | 明文。如 `50`、`30`。 |
| `[taborder=...]` | Tab 键顺序 | 明文数字，如 `1`。 |
| `[flowScript=...]` | 关联的 Rhino 脚本 | Base64 编码的 XML，内部含 `<Method>` 条目，Method 内容再次 Base64 编码。 |
| `[UTF-8column=...]` | 子表格列定义 | 包含列 ID、名称、类型、宽度等，以分号 `;` 分隔。 |
| `[columnDB=...]` | 子表格列存储类型 | 与 `UTF-8column` 对应，记录每列的数据库存储类型（如 `nvarchar,255`）。 |
| `[onLoad=...]` | 表单加载时的 HTML/JS | 明文或 Base64。含 `&lsb;` 和 `&rsb;` 转义。 |
| `[postJavaScript=...]` | 表单加载后注入的 JS | 同上。 |
| `[onUnload=...]` | 表单卸载时的 JS | 同上。 |

### 4.2 转义规则

- `&lsb;` 或 `&lsb`（无分号）→ 还原为 `[`
- `&rsb;` 或 `&rsb`（无分号）→ 还原为 `]`
- 仅在代码文件（`.js`）中进行转义还原，不对 `fields.yaml`/`states.yaml` 等元数据文件操作。
- **Push 回数据库不需要手动反向转义**，Agentflow PDE 在保存时自行处理。

### 4.3 组件类型说明

| Type | 含义 |
| :--- | :--- |
| `Javabeans` | 普通表单控件（文本框、下拉框等），通过 `dbtype`/`dbsize` 确定存储类型 |
| `Tablebeans` | 子表格，列定义藏在 `[UTF-8column=UTF-8...]` 中 |

### 6.2 组件属性修改安全协议 (Safety-First Protocol)

在通过 MCP 修改元件属性（`update_property`）时，必须遵循以下安全等级划分：

| 等级 | 示例属性 | 行为准则 |
| :--- | :--- | :--- |
| **[SAFE]** | `text`, `bounds`, `visible`, `limitFileCount` | **明确安全**。Agent 可根据需求直接执行原子更新。 |
| **[FORBIDDEN]** | `onLoad`, `postJavaScript`, `flowScript` | **禁止使用属性工具**。这些属性已虚拟化为本地文件。必须通过编辑脚本并执行 `push_to_pde` 同步，否则会导致代码冲突。 |
| **[RISK]** | `dbtype`, `dbsize`, `id`, `parent` | **高风险 (锁定)**。禁止通过工具修改。必须由人类在 PDE GUI 中手动调整。 |

### 6.3 进阶元件 (Advanced Components) 属性手册

对于特化元件，应优先探测并修改以下关键属性：

*   **FAttachedFile (附件)**:
    *   `limitFileCount`: 允许上传的最大文件数 (String 数字)。
    *   `limitFileSize`: 单个文件大小限制 (KB)。
    *   `attachedFileTypeList`: 允许的后缀名 JSON (如 `{"attachedFileType":".pdf,.jpg"}`)。
*   **FCalendar (日历)**:
    *   `dateFormat`: 日期格式 (如 `yyyy/MM/dd`)。
    *   `showTime`: 是否显示时间 (`true/false`)。
*   **FBarcode / FQRCode**:
    *   `barcodeType`: 编码协议。
*   **HTMLQuery (HTML 查询)**:
    *   `queryID`: 关联的查询 ID。
    *   `sql`: 直接执行的 SQL 语句（如果适用）。

| OtherComponent | 非数据绑定型组件（如 DatePicker、附件控件等） |
| :--- | :--- |
| `FScriptLibrary` | 表单级函式库。Property 的 `[UTF-8action=UTF-8...]` 字段储存代码（Base64）。通过 `#include Name;` 在同一表单的 Rhino 脚本中引用。**本地开发规范**：同步时使用 `FScriptLibrary$库名.js` 格式（如 `FScriptLibrary$FormCommon.js`），存放在 `rhino/` 目录下。PUSH 时引擎会自动解析前缀并将其写回对应的 `action` 属性，确保与 `#include` 引用保持一致。 |

### 4.4 默认组件名称过滤规则

提取字段字典时，以下模式的组件名被认为是 PDE 自动生成的默认名称，**无需收录进 fields.yaml**：
`Label[n]`、`Rectangle[n]`、`TextField[n]`、`Button[n]`、`Panel[n]`、`Line[n]`、`FButton[n]`、`FLabel[n]`、`ButtonGroup[n]`、`ResultTable[n]` 等。

---

## 5. 本地开发工具架构 (MCP v2 Ecosystem)

自 v2.0 起，MCP Server 拆分为三个专业化服务，通过 `agentflow-dev` MCP 引擎提供原子化能力：

### 5.1 专业化服务器集群
1. **Agentflow-Dev (`dev-server`)**
   - **职责**：项目生命周期管理、本地 ShadowFS 同步、命名规范强制执行。
   - **核心工具**：`pull_project`, `push_to_pde`, `create_script`, `list_projects`, `inspect_artifact`, `update_property` (SAFE 属性)。
2. **Agentflow-Runtime (`runtime-server`)**
   - **职责**：生产/测试环境执行控制、SSO 认证生成、组织架构探测、SQL 审计。
   - **核心工具**：`execute_pase_script`, `execute_pde_script`, `clear_cache`, `generate_sso_url`, `start_workflow`, `sql_query`, `search_org`。
3. **Agentflow-Doc (`doc-server`)**
   - **职责**：PASE/WFCI API 文档探测与搜索。
   - **核心工具**：`search_docs`, `inspect_doc` (通过 `ns: pase|wfci` 路由)。

### 5.2 核心同步与验证机制 (必读)

- **项目物理化 (Bootstrap)**：使用 `pull_project` 将数据库专案全量落地为物理目录。
- **推送代码回数据库**：使用 `push_to_pde` 工具，它会自动处理 Babel 降级、Shadow 存档及 Source Map 生成。
- **运行时验证 (High-Fidelity)**：使用 `execute_pase_script` 或 `execute_pde_script`，支持真实的 API 注入、Source Map 反溯及 Console 日志抓取。
- **PDE UI 强制重载 (Force Refresh)**：
    - **原理**：由于 PDE 使用 RMI 缓存，直接推送到数据库可能不会立即触发 UI 更新。
    - **逻辑**：通过 `execute_pde_script` 脚本自动化操作 PDE 界面进行保存或刷新。
    - **适用场景**：修改全局函式库（ScriptLibrary）或更新专案拓扑后。
- **物理同步状态逻辑 (Sync Logic)**：
    - **ES6 优先保护**：`pull_project` 检测到本地文件已被 MCP 托管（在 `sync_log.json` 中）且内容同步时，**跳过**拉取。保留本地 ES6 源码作为单一真源。
    - **自动覆盖**：对于本地未托管的文件（即不在 `sync_log.json` 中），`pull_project` 会直接覆盖为 PDE 版本（产出为 ES3），将其纳入生命周期。
    - **元数据重建**：`pull_project` 强制重写 `meta.yaml`, `topology.yaml`, `fields.yaml` 等元数据文件，确保本地语义环境最新。
    - **入口/出口追踪**：`pull_project` 会自动识别流程的 `entry_node_id` 与 `exit_node_ids` 并写入 `meta.yaml`。
    - **语义化状态**：拓扑中的 START 链接会自动解析为 `trigger_state: Initialization`，更符合业务直觉。
    - **虚拟清空 (Virtual Clear)**：`push_to_pde` 支持 `code: ""` 参数。执行时将直接向 PDE 注入空代码，并自动执行“本地物理删除 (Unlink)”，无需预先创建物理文件。
    - **URI 协议宽容度**：系统原生支持 `af://` (语义推荐) 和 `mcp://` 协议头，自动剥离前缀并精准定位物理资源。

### 5.2 本地目录结构 (Mapping Strategy)

为了实现“PDE 图形界面代码化”，我们采用了一套严格的对象到目录的映射方案。

> [!TIP]
> **物理布局详见 [README.md](README.md#目录结构) 中的目录树。**

- **Project -> Directory**: 专案作为顶层目录，内含 `meta.yaml` 标识身份。
- **寻址引擎 (Single Source of Truth)**:
    - **唯一入口**：整个系统的寻址逻辑收拢于 MCP Server 的 `ShadowFS.uriToLocalPath` 方法。AI 严禁手写路径拼接逻辑。
    - **强制工具**：所有脚本文件必须通过 `create_script` 创建，确保符合物理映射规范。
- **Script Naming (Standard v3.0)**:
    - **表单/应用程式**:
        - 主事件 (`actionPerformed`) -> `组件名.js`
        - 次要/浏览器事件 -> `组件名$事件名.js` (如 `btnSave$onClick.js`)
        - **禁止**：严禁创建组件子目录，严禁使用点号 `.` 作为分隔符。
    - **流程 (Process)**:
        - 采用物理层级：`流程/流程名/节点名/事件名.js` (如 `entry.js`)。
        - 流程节点不使用 `$` 符号，靠目录层级区分。
- **Global Lib -> library/**: 映射 `AF_ScriptLibrary`。
- **Project Notes -> project_notes/**: 存放非同步的业务知识文档，确保 `pull_project` 不会覆盖人工记录。

### 5.3 防覆盖 MD5 状态缓存机制

`.sync_state.json` 记录每次 Pull/Push 后所有文件的 MD5，实现三向冲突保护：
- **Pull 冲突**：本地文件 Hash ≠ 上次同步 Hash → `[CONFLICT-PULL]`，跳过覆盖
- **Push 冲突**：数据库 Hash ≠ 上次同步 Hash → `[CONFLICT-PUSH]`，跳过回写

### 5.4 生成产物说明

| 文件 | 来源 | 用途 |
| :--- | :--- | :--- |
| `fields.yaml` | `ART*_Form` 深度解析 | 包含 ID, Name, Text, Type, Bounds, TabOrder。对于 Table 组件，还包含嵌套的 `columns` 定义。 |
| `states.yaml` | `Art_State` 表 | 表单可能的所有流转状态枚举。 |
| `topology.yaml` | `Pro_Lnk` + `Con_Term` | 节点流入流出拓扑线、关联状态 ID 以及对应的路由判断规则。 |

### 5.4.1 `topology.yaml` 路由与判断规则规约

自 v4.0 版本起，为了紧密契合 Agentflow 的业务概念并降低认知负载，`topology.yaml` 舍弃了引擎底层的嵌套结构（如 `cond_info` 和 `condID`），采用了完全扁平化的路由映射设计：

1. **业务语义对齐**：在 Agentflow 体系中，流程图中连接两个节点的“连线”其本质就是表单的“状态”（`Art_State`）。当流程从 A 节点流入 B 节点时，实际触发了该状态的变动。
2. **扁平化结构模式**：
   - 属性直接平铺在流入/流出列表的各路由节点下。
   - `routes_incoming` (流入) 与 `routes_outgoing` (流出) 包含以下统一字段：
     *  `from_node` / `to_node`: 起始或目标节点的 PDE 物理 ID（如 `PRO...` / `IAP...` / `Call...` / `End...`）。
     *  `from_name` / `to_name`: 语义化的节点名称（如 `申請人填單`、`call( 資料需求申請 )` 或 `END`）。
     *  `state_id`: 该连线关联的表单状态 ID (`AST...`)。
     *  `trigger_state`: 该连线关联的触发状态名称（如 `需要資料簽核`）。
     *  `is_reject`: 是否为退回/拒绝线（布尔值，在 PDE 勾选「退回」时为 `true`）。
     *  `condition`: **判断规则条件表达式** (String，对应底层的 `Art_State.Condition`)。如果在流程线的条件编辑器中配置了判定（如 `chkNeedData == true`），该表达式会以明文形式暴露在此。如无判定则不输出。
3. **获取及同步原理**：
   - **底层映射**：`ProcessLink.getCondTermID()` $\rightarrow$ 获得 `CojID` $\rightarrow$ 通过 `CondTerm.getArtStateIDList()` $\rightarrow$ 得到状态 ID。
   - **判定条件提取**：通过反射在 JVM 运行时从 `ProjectModel` 获取到 `pe.pde.ArtState` 实体，调用 `getCondition()` 拿到配置的判定规则。
   - **安全红线**：`topology.yaml` 为 **唯读 (Read-Only) 文件**，用于 AI 认知流程拓扑与流转关系。修改本地 `topology.yaml` 并不会将路由拓扑回写进 PDE 数据库。如需修改流转判定，必须在 PDE 流程图中手动调整。

---

## 6. Rhino 后台脚本注意事项

- Agentflow 使用较旧版本的 Java Rhino 引擎执行后端 JS 脚本。
- 支持 Java/JS 混合语法，如直接调用 Java 类：`loadLibrary("com.flowring.PS.Client.Form")`。
- 不支持 ES6+ 的现代语法（箭头函数、解构等），**请始终用 `var` 和 `function`**。
- **`#include Name;`**：拼接引用**表单级函式库**（`FScriptLibrary`），代码即时展开到当前脚本中。仅在**同一张表单**内有效。本地镜像在表单目录的 `__lib__/Name.js`。
- **`loadLibrary("com.xxx.ClassName")`**：引用**全局 Java 类库**（`AF_ScriptLibrary`），由 PASE 在运行时动态加载。本地镜像在 `library/` 目录。两者机制完全不同，不可混用。

### 6.1 脚本引擎限制与规约 (Script Engine Limitations)
由于 Agentflow 使用的 Rhino 脚本引擎较为古冷，存在以下已知限制：
1. **关键字作为方法名冲突**：
   - 现象：`obj.delete()` 或 `obj.change()` 可能导致引擎解析错误（例如 `delete` 被解析为退格动作）。
   - 规约：使用中括号语法。例如：`obj["delete"]()` 或 `obj["change"]()`。
2. **三元运算符调试崩溃**：
   - 现象：使用 `a ? b : c` 可能导致 PDE Debugger 窗口崩溃。
   - 规约：在主要逻辑（尤其是涉及断点调试的 Action）中，优先使用 `if-else`。
3. **分号与解析要求**：
   - 引擎对分号补全支持较弱，建议语句结尾务必加上分号。
   - 避免在属性名或代码关键位置使用多层嵌套路径，防止 PDE 的 `StringTokenizer` 拆分异常。
4. **嵌套 try-catch 异常变量遮蔽 (Shadowing) 冲突**：
   - 现象：在多层嵌套的 `try-catch` 结构中，如果重复使用相同的异常变量名（例如外层 `catch(e)` 中又套用 `catch(e)`），Rhino 引擎解析器会发生范畴冲突，抛出 `"e" is not defined` 错误并导致流程中断。
   - 规约：多层 `try-catch` 中务必使用互不重复的异常变量名称（例如外层用 `catch(e)`，内层用 `catch(ex)` 或 `catch(err)`）。

### 6.2 PDE 脚本同步与 Hash 映射 (HashCode Synchronization)

> [!IMPORTANT]
> **PDE Action Editor 渲染原理**：
> PDE 的 `ItemScriptImporter` 在解析表单 `flowScript` XML 时，会严格校验 `<Method>` 标签的 `hash` 属性。如果该 Hash 值与 Java 反射获取的 Listener 方法 `hashCode()` 不一致，脚本在 PDE 界面中将**完全不可见**（即使数据库中有值）。

为了确保 MCP 推送的代码在 PDE 中可编辑，必须在 `mcp-server` 的模板层强制指定正确的 Hash 值：

| 事件类型 (Event Set) | Java Listener 方法 | 静态 Hash 值 | 适用范围 |
| :--- | :--- | :--- | :--- |
| **action** (按钮点击) | `actionPerformed` | `-58531824` | 按钮、菜单项、输入框等所有拥有 HTML onclick event 的元件 |
| **listSelection** | `valueChanged` | `-2093122395` | 列表、下拉框 |
| **preAction** | `preAction` | `2049586090` | 表单层 |
| **openFormAction** | `openFormAction` | `-525836778` | 表单层 |
| **openFormUIAction** | `openFormUIAction` | `-634281026` | 表单层 |
| **okAction** | `okAction` | `-529581678` | 表单层 |
| **postAction** | `postAction` | `2062090458` | 表单层 |
| **closeFormAction** | `closeFormAction` | `383449406` | 表单层 |
| **editingStopped** | `editingStopped` | `-1331713028` | 子表格 |
| **editingCanceled** | `editingCanceled` | `-1644781652` | 子表格 |

**开发准则**：
- 严禁在 XML 中将 `hash` 设为 `0` 或随机值。
- 新增事件类型时，必须先探测 Java 对应 Listener 方法的 `hashCode()` 并同步至 `pde-templates.ts`。

### 6.3 脚本结构规约 (Script Structure & Phase Control)

为了保证逻辑的可维护性与环境兼容性，所有在 Tomcat/PASE 端执行的脚本必须遵循以下包裹规则：

#### 6.3.1 表单层 Action 包裹
所有的表单层 Action（包括 `preAction`, `openFormAction`, `openFormUIAction`, `okAction`, `closeFormAction`, `postAction`）必须包裹在状态块中。通常推荐使用 `ALL` 以保持逻辑灵活性：

```javascript
{ALL:
    // 业务代码
    // 使用 Form.getAppValue("FieldName") 获取数据
}
```
> [!NOTE]
> `{` 与 `ALL:` 之间严禁有空格或换行。虽然 `ALL` 可以替换为具体的表单状态名，但实际开发中推荐始终使用 `ALL` 并在代码内部逻辑判断，这样在流程状态变动时更具弹性。

#### 6.3.2 会签 (Sign) 节点 Action 包裹
会签类节点的脚本必须使用相位关键字进行包裹。常用相位定义如下：

| 相位关键字 | 阶段说明 | 详细职责 |
| :--- | :--- | :--- |
| **CSANNEX** | 人员指派阶段 | 该关卡启动后创建的第一个任务。在此阶段的 `PostAction` 中才能获取最终签核名单。 |
| **CSAUDIT** | 意见征询阶段 | 并行“会办”模式下的意见填写过程。 |
| **CSSIGN** | 签核执行阶段 | 并行“会签”模式下的签核过程。 |
| **CSREVIEW** | 结果复核阶段 | 所有签核者完成后创建的最后一个任务。用于复核意见并决定流程最终走向（如通过或退回）。 |
| **ALL** | 所有相位 | 同时应用于上述所有阶段。 |

> [!WARNING]
> 在会签节点中，应**谨慎使用 `ALL`**。因为不同阶段的任务（Task）存在信息差，执行时机不同，盲目使用 `ALL` 可能导致逻辑在不恰当的相位重复触发。

#### 6.3.3 普通任务节点 (Process)
普通类型的任务节点（Pro_GenInf）**严禁使用任何相位或状态包裹标签**。代码应直接编写在脚本域中：

```javascript
// 直接编写逻辑
var memberId = MyTask.getMemberID();
Server.addExeLog("任务已执行");
```

#### 6.3.4 组件命名规范
在开始表单开发（拖拽元件）前，必须对所有**需要保存到数据库**的元件（Fields/栏位）进行语义化命名。
- 禁止使用默认名称（如 `TextField1`, `ComboBox2`）。
- 命名应反映业务含义（如 `btnSave`, `txtReason`, `selDept`）。
- 组件名称是脚本访问数据的唯一凭据（`Form.getAppValue("ComponentName")`）。


---

## 7. 专案知识管理规范 (Project Knowledge Management)

为确保不同专案的特异性逻辑（如 CCFS 的 `DyCmp` 模式）不被混淆，AI 助手必须遵循以下知识组织方案：

### 7.1 专案级知识文件 (Centralized Project Notes)
为防止同步操作导致丢失，专案特定的知识文件**禁止**放入 `projects/` 目录，统一存放在根目录的 **`project_notes/<专案名>/`** 下：
- **`project_notes/<专案名>/DECISIONS.md`**: 记录该专案特有的编码决策、架构变动或某种“妥协”。
- **`project_notes/<专案名>/SPEC_SUMMARY.md`**: AI 对原始规格书的精华提取版本。
- **`project_notes/<专案名>/env.yaml`**: 该专案特定的环境变量（WebService URL、ArtID 映射等）。

### 7.2 原始规格书处理 (Specification Handling)
- **文件格式**: 优先推荐 **Markdown (.md)** 格式。对于 **.pages** 格式，AI 无法直接解析，请导出为 **PDF**。
- **Token 优化**: 为了节省 Token，AI 在首次读取长篇 PDF 后，应主动建议生成 `SPEC_SUMMARY.md`。后续对话优先参考汇总文档。
- **更新机制**: 原始规格书发生变动时，必须同步触发 AI 更新 `SPEC_SUMMARY.md`。

### 7.3 全局环境配置 (Global Environment)
- 在工作区根目录维护 **`GLOBAL_ENV.md`**, 记录所有专案共用的基础环境信息（如：DB Server 地址、共通的邮件服务账号、PDE 客户端版本等）。

---

## 8. 开发方针 (AI Execution Directive)

1. **自动识别节点词汇**：「函式库」→ `AF_ScriptLibrary`；「一般流程」→ `Pro_GenInf`；「签核」→ `Sign_GenInf`/`Iap_GenInf`；「触发节点」→ `CreatePro_GenInf`。
2. **元数据驱动**：在任何专案操作前，必须先读取该专案的 `meta.yaml` 及 `notes/` 下的决策文件。
3. **厚库薄节点原则**：复杂逻辑封装进 `AF_ScriptLibrary`（本地 `library/`），节点 Action 只写轻量级调用入口。
4. **遇到新知识立即记录**：将发现的业务规则、补丁逻辑即时补充进专案的 `notes/DECISIONS.md`。
5. **每次会话结束后检查**：是否有未记录的知识需要补充至本文件、专案文档或 `SECURITY_GUIDELINES.md`。

---

## 9. 运行时控制架构 (Runtime Control Architecture)

### 9.1 Spy Bridge (spy.jsp)
为了绕过复杂的 UI 登录和点击，我们在 WebAgenda 根目录下部署了 `spy.jsp` 作为“内部代理”。
- **职责**：直接调用 Web JVM 内部的 Java API（如 `WebCacheUtil`, `WebSystem`）。
- **核心能力**：
  - **Eval**：通过内置 Rhino 引擎执行任意脚本，用于探测内存状态或修改运行时变量。
  - **Cache Clear**：直接清空 Artifact/Org 缓存。

### 9.2 缓存分层定义 (Cache Layering)
开发中必须严格区分两套缓存，防止因无效清理导致的“逻辑不生效”假象：

| 缓存层级 | 所在环境 | 作用范围 | 清理方式 |
| :--- | :--- | :--- | :--- |
| **Web Cache** | WebAgenda (Tomcat) | 表单渲染结果 (JSP/Artifact)、Web 侧组织架构视图 | 调用 `WebCacheUtil.clearArtifactCache()` |
| **Server Cache** | PASE Server (Back-end) | 流程定义、节点脚本内容、全局组织架构对象 | 通过 WFCI 发送 `clearCache()` |

### 9.3 远程探测范式 (Remote Inspection)
对于无法从数据库查询到的实时状态（如在线用户、当前 JVM 负载、Spring Bean 配置），应优先使用 `debug-cli eval "..."` 注入指令。
- **全局入口**：在 `eval` 作用域内，`WebSystem`, `wfci`, `application`, `request` 已自动注入，可直接使用。



---

## 10. AI 開發安管守則 (AI Safety & Guardrails)

為防止 AI 助手因對 Agentflow 舊架構理解偏差而導致開發錯誤，必須嚴格遵守以下紅線：

### 10.1 文件權限與可寫性
- **唯读文件 (Read Only)**：`fields.yaml`、`states.yaml`、`topology.yaml`、`meta.yaml`。
    - 這些文件是由 MCP 同步引擎生成的元數據鏡像，修改它們**不會**同步回數據庫。
    - **禁止修改座標/列定義**：即便 `fields.yaml` 中包含 `bounds` 和 `columns`，這些僅用於 AI 開發參考。
    - 結構性變更（如增加欄位、修改流程線、調整位置）必須在 **PDE (GUI)** 中手動完成，然後再重新拉取資源。
- **可寫文件 (Read/Write)**：所有的 `.js` 腳本文件。

### 10.2 腳本引擎限制 (Rhino ES5)
- **禁止使用 ES6+ 語法**：嚴禁使用 `let`、`const`、箭頭函數 (`=>`)、模板字串 (`` ` ``)、解構賦值或 `...` 展開運算子。
- **解決關鍵字衝突**：面對 `delete` 或 `change` 等關鍵字方法，請使用 `obj["delete"]()` 語法。

### 10.3 環境狀態判別
- 在执行 `push_to_pde` 后，务必执行 `clear_cache [target: tomcat-form]` 以确保 Web 侧看到最新逻辑。
- 严禁在未执行 Resource URI 探测的情况下盲目推测节点 Action 内容。

---
 
 ## 11. 流程实例与独立应用 (Instances & Standalone Apps)
 
 | 表名 | 职责 | 关键字段 |
 | :--- | :--- | :--- |
 | `AFTask` | 流程任务实例表 | `RootTskID`, `TaskState`, `MemberID`, `StartTime`, `EndTime` |
 | `Freqap_GenInf` | 独立应用 (MFP) 定义 | `FreqapID`, `FreqapName`, `ArtID` (对应表单) |
 
 ### 11.1 任务状态码 (TaskState)
 - `1`: Ready (待办)
 - `2`: Running (处理中)
 - `3`: Completed (已完成)
 - `4`: Canceled (已取消)
 - `5`: Suspended (已挂起)
 
 ---
 
 ## 12. SSO 导航与跳转 (SSO Navigation & Jump Guide)

### 12.1 SSO 原理与 URL 构造
`SingleSignon.do` 接受加密后的 `key` 参数。加密内容必须包含以下字段：
`loginName=<loginName>&checkpass=false&block=true&action=<RelativeURL>`

- **block=true**: 强制锁定当前 Session 为 SSO 用户，跳过登录界面。
- **action**: 跳转目标，必须是相对于 `WebAgenda/` 的路径（如 `/apeform.do?...`）。

### 12.2 SSO 调试红线 (IMPORTANT)
> [!CAUTION]
> **账号权限限制**：
> - **严禁使用 `administrator` 进行 SSO 测试**。系统安全策略会拦截高权限账号的隐藏登录，导致 `Login hidden fail` 或 `SSO not allowed` 错误。
> - **推荐测试账号**：`F000026734` (或任何标准业务用户)。
> - **环境要求**：生成链接后，请在 **无痕模式** 或 **非 admin 登录的浏览器** 中打开。

### 12.3 快捷工具：generate_sso_url
在 MCP Server 中集成了自动构造工具，屏蔽了复杂的加密细节：

| 参数 | 说明 | 示例 |
| :--- | :--- | :--- |
| `loginName` | 业务账号 LoginID | `F000026734` |
| `targetType` | 跳转目标类型 | `standalone_app`, `task`, `workflow` |
| `targetId` | 目标唯一标识 | 对应的 `FreID` (如 `FAP...`) 或 `TaskID` |

### 12.4 常见故障排查
- **500 BeanUtils 错误**: 通常是由于 URL 包含未转义的换行符或 Key 格式非法。确保使用工具生成的完整链接。
- **跳转后白屏**: 通常是 i18n 缺失（PDE 未维护对应的语系文字），并非 SSO 失败。
- **登录页面弹出**: 检查 Key 是否过期，或当前浏览器是否已登录了互斥的账号（如 admin）。
 
 ## 13. 函式库管理与信任层级 (Library Trust Hierarchy)

### 13.1 核心开发哲学
- **厚库薄节点 (Thick Lib, Thin Node)**: 
  - 表单层 Action 可含业务代码，但需提取工具函数。
  - 元件 Action 必须实现“代码下沉”，主体逻辑应全部位于函式库。

### 13.2 函式库分类与引用 (Library Classification)

| 术语 | 存储位置 | 引用语法 | 行为特征 |
| :--- | :--- | :--- | :--- |
| **全局函式庫 (ScriptLibrary)** | `AF_ScriptLibrary` (本地 `library/`) | `loadLibrary("com.pkg.Cls")` | 动态加载类/对象。推荐用于跨专案公用逻辑。 |
| **表單庫 (Form Library)** | 表单内 ITEM 元件 (Artifact 内部) | `#include ItemName` | **代码胶水**：编译时将源码直接粘贴至引用处。仅限表单内引用。 |

> [!IMPORTANT]
> **严禁混用**：对 `library/` 下的文件必须使用 `loadLibrary`；对表单内其他脚本元件（如 `scripts`）的引用必须使用 `#include`。

### 13.3 函式库信任分区 (Global ScriptLibrary)

| 路径 (Package) | 信任等级 | 说明与规则 |
| :--- | :--- | :--- |
| **`com.flowring.shenzhen`** | **核心信任 (GOLD)** | 核心通用库（Context, DB, Lo 等）。 |
| **`com.carrefour.pspo`** | **商品預購預售 (PSPO)** | 商品預購預售專案專用庫。 |
| **`com.carrefour.ccfs`** | **客戶意見表 (CCFS)** | 客戶意見表專案專用庫。 |
| **`com.carrefour.sup`** | **補點申請 (SUP)** | 補點申請專案專用庫。 |
| **`com.flowring.PS`** | **遗留库 (LEGACY)** | 仅供参考，**严禁修改**。 |

### 13.4 标杆专案代码库 (Trusted Project References)
在编写逻辑前，必须优先查阅以下标杆专案中的实现模式（包名对应见上表）：
1. **商品預購預售** (⚠️ 注意：不是“預購預售維護及排程”)
2. **客戶意見表**
3. **客戶意見表維護專案**
4. **客戶意見表排程**
5. **客戶意見分析報表**

> [!TIP]
> **开发习惯**：遇到 API 疑难杂症？先在上述专案中搜索对应的 Access Name 用法。

### 13.4 黄金流式数据库接口 (Fluent DB API)
在引用 `com.flowring.shenzhen.DB` 后，必须优先使用以下流式接口。这套接口比标准 Rhino API 更安全、更优雅。

> [!IMPORTANT]
> **深度参考**：关于 `DB.js` 的设计哲学、连接生命周期及隐藏陷阱，请务必阅读：[DB_JS.md](file:///Users/kristian/Developer/workspace/project_notes/SHARED_LIBRARIES/DB_JS.md)

#### 1. 基础查询 (Read)
使用 `once()` 可免去手动关闭连接的麻烦：
```javascript
var results = Database.once("AF40_MT")
    .query("SELECT Name FROM User WHERE ID = ?", [userId])
    .results(); // 此处自动执行并 close 连接
```

#### 2. 原子事务更新 (Write/Transaction)
`update()` 接受交替的 SQL 和参数，执行成功自动 Commit，失败自动 Rollback：
```javascript
Database.once("AF40_MT")
    .ifError(function(e, sql) { Lo.error("失敗: " + e.message); })
    .update(
        "DELETE FROM TableA WHERE ID = ?", [id],
        "INSERT INTO TableB (Name) VALUES (?)", [name]
    )
    .results();
```

#### 3. 核心方法索引
- **`Database.once(connName)`**: 创建一个“阅后即焚”的连接实例。**注意**：执行完一次 `results()` 或 `value()` 后连接会自动 `close()`。仅适用于单步查询。
- **`Database.share(connName)`**: 创建一个共享连接实例。支持多步操作。**注意**：使用完后必须手动调用 `.close()`。
- **`.query(sql, [params])`**: 挂载查询指令，支持 `?` 占位符。
- **`.update(...args)`**: 挂载更新指令（INSERT/UPDATE/DELETE）。支持：`String` (SQL), `Array` (单组/多组参数), `DbFunc` (中间逻辑)。**注意**：没有 `execute()` 方法。
- **`.results()`**: **终结符**。执行所有挂载指令。若使用 `once()`，执行后会自动 `close()`。
- **`.value()`**: **终结符**。类似 `results()`，但只返回查询结果的第一行第一列值。
- **`.ifError(callback)`**: 声明式错误处理器。

### 13.5 维护红线
- 允许修正 `shenzhen` 库中的 bug，但**严禁修改函数签名或返回值类型**。
- 任何对核心库的改动必须在对话中**明确告知人类开发者**。

---

## 14. PDE UI 注入规范 (PDE UI Injection Standards)

### 14.1 组件挂载准则 (Mounting Rules)
为了保证 AI 自动注入的组件不破坏 PDE 的 UI 树及布局，必须遵循以下层级规范：

- **parent 属性**: 所有新注入的组件（如 `FScriptLibrary`）必须设置 `parent` 属性，通常指向根容器 `ITEM1` (AccessName: `FormLayerPane`)。这确保了组件在 PDE 左侧树状图中处于正确层级。
- **childrenNameMatrix (布局矩阵)**:
  - **视觉组件** (如 Button, Text): **必须**加入父容器的 `childrenNameMatrix` 字符串中。否则 PDE 虽然在树里能看到它，但在画布上不会渲染。
  - **逻辑组件** (如 `FScriptLibrary`): **严禁**进入 `childrenNameMatrix`。逻辑组件没有视觉表现，强行加入布局矩阵会导致 PDE 渲染引擎尝试寻找其坐标而引发异常，表现为 UI 树崩溃或被空白 Pane 覆盖。

### 14.2 ID 与命名分配
- **ItemID**: 采用 `ITEM` + `MaxID+1` 格式。系统会自动扫描当前 Artifact 下所有 ITEM 编号并取最大值递增，确保 ID 唯一且不冲突。
- **AccessName**: 注入时会自动将 AccessName 设为与脚本名（或组件名）一致，便于在 `FormAPI` 中通过 `Form.getComponent("Name")` 直接引用。

### 14.4 UI 稳健性黑科技：牺牲根节点 (Sacrificial Root)
自 v4.4 起，为了解决 PDE 引擎在处理 `ArtFormItemList` 时由于 `size - 1` 边界 Bug 导致的 `FormLayerPane` 重复生成（嵌套白框）问题，采用以下策略：
1. **强制置底**：将 Artifact 中的 `FormLayerPane` (ITEM1) 的 `Order` 设为 `0`，并强制将其移动到 `ArtFormItemList` Vector 的**绝对末位**。
2. **利用 Bug 规避**：引擎在加载时会跳过末位元素，从而跳过 Artifact 中的根节点定义。
3. **引擎补全**：引擎发现缺失显式根节点后，会根据 Default 模板生成唯一且稳定的默认根节点。
4. **结果**：实现“唯一根节点 + 库组件 (9999) 正常加载”的完美平衡。

### 15. I18n 语系管理
- **同步工具**：使用 `sync_multi_lang` 工具快速将 `ZH_CN` 的修改同步至 `ZH_TW` 和 `EN`。
- **物理表**：数据存储在 `{ArtID}_Multi` 表中，字段对应 `ZH_CN`, `ZH_TW`, `EN`。
- **Base64**：表内文字通常采用 Base64 编码，同步时直接进行字段赋值即可。

*本文档最后更新于 2026-05-14。*
