# 📚 Agentflow / Uniportal 领域概念知识库 (Domain Knowledge Base)

> [!IMPORTANT]
> **SSOT 導引**：本文件是工作區規範的一部分。在執行任何開發動作前，請務必請查閱 **[README.md](README.md)** 以瞭解全局架構與文件優先順序。

本文档整理了华苓 Agentflow / Uniportal 相关的一切架构定义、术语缩写与产品设计范式。任何接手本系统分析或辅助开发的 AI 必须以此文档为先验认知依据，**不要再向开发者询问以下常识性问题**。

---

## 1. 系统核心组件与缩写

| 缩写 | 全称 | 说明 |
| :--- | :--- | :--- |
| **PDE** | Process Definition Environment | 流程定义客户端（Java/Swing 内部界面）。是建立流程图、配置栏位、定义 Action 代码的源头。只能手动操作，不可自动化回写表单结构。 |
| **PASE** | Process Automation Server Engine | 流程自动化服务器核心（后端）。修改数据库内容后，必须执行 `clearcache` 通知，否则 Rhino 引擎仍使用缓存旧逻辑。 |
| **WebAgenda / Tomcat** | — | 客户端使用的前端用户接取平台（审批中心）。 |

---

## 2. 数据库业务架构

Agentflow 是重度依赖数据库储存图形界面定义和业务脚本的图形化节点流程引擎。所有关系通过 `ParentID` 与 `PrjID`/`ProID` 建立嵌套树状依赖结构。

### 2.1 核心表名与术语对照

| 数据表 | 俗称 | 职责 |
| :--- | :--- | :--- |
| `Project` | 专案 | 业务最顶层容器。树的根。 |
| `Pro_GenInf` | 一般流程节点 | 若 `ParentID = PrjID` 则是根流程；否则是某父流程的子节点。PRO 开头≠根流程。 |
| `CreatePro_GenInf` (CP) | 触发节点 / 呼叫子流程 | 触发并等待新分支流程，挂在父流程下。含 `PreAction`/`PostAction`/`EndConditionScript`。 |
| `Sign_GenInf` (SGN) | 一般签核节点 | 等待人为审批。含 `PreAction`/`DispatchAction`/`PostAction`。 |
| `Iap_GenInf` (IAP) | 智慧签核 | 更复杂的签核节点。含 `StartAction`/`PreAction`/`DispatchAction`/`PostAction`/`EndAction` 等。 |
| `Mfp_GenInf` (MFP) | 多功能节点 | 聚合不同状态与流程动作的复合节点。 |
| `Art_GenInf` + `ART*_Form` | 表单定义 | 表单模板主数据。**极度特化的复合 Property 结构，禁止自动回写。** |
| `Freqap` | 应用程序 | 不绑定特定流程、直接被用户启动的独立表单/App。通过 `ArtID` 关联实际表单定义。 |
| `AF_ScriptLibrary` | 函式库 | 全局公用工具脚本/类库，映射至本地 `library/` 目录。 |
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

## 4. 生命周期挂载点 (Action 钩子)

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

---

## 4. 表单 Property 结构解析

`ART*_Form` 表的 `Property` 字段是一套极度定制化的 KV 字符串，格式为 `[key=value][key=value]...`。

### 4.1 重要属性字段

| Property Key | 含义 | 说明 |
| :--- | :--- | :--- |
| `[dbtype=...]` | 数据存储类型 | Base64 编码。解码后为 `varchar`、`nvarchar`、`boolean` 等。 |
| `[dbsize=...]` | 数据最大长度 | Base64 编码。解码后为数字字符串，如 `50`。 |
| `[flowScript=...]` | 关联的 Rhino 脚本 | Base64 编码的 XML，内部含 `<Method>` 条目，Method 内容再次 Base64 编码。 |
| `[UTF-8column=UTF-8...]` | 子表格列定义 | Base64 编码。解码后为分号 `;` 分隔的列描述（ITEMX,中文名,...,类型,...）。 |
| `[onLoad=...]` | 表单加载时的 HTML/JS | 明文或 Base64。含 `&lsb;` 和 `&rsb;` 转义（对应 `[` `]`）。 |
| `[postJavaScript=...]` | 表单加载后注入的 JS | 同上，可含 Bootstrap 引入等。 |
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
| `OtherComponent` | 非数据绑定型组件（如 DatePicker、附件控件等） |
| `FScriptLibrary` | 表单级函式库。Property 的 `[UTF-8action=UTF-8...]` 字段储存代码（Base64）。通过 `#include Name;` 在同一表单的 Rhino 脚本中引用（如 `#include FormCommon;`）。**仅在当前表单范围内生效**，区别于全局的 `AF_ScriptLibrary`。 |

### 4.4 默认组件名称过滤规则

提取字段字典时，以下模式的组件名被认为是 PDE 自动生成的默认名称，**无需收录进 fields.yaml**：
`Label[n]`、`Rectangle[n]`、`TextField[n]`、`Button[n]`、`Panel[n]`、`Line[n]`、`FButton[n]`、`FLabel[n]`、`ButtonGroup[n]`、`ResultTable[n]` 等。

---

## 5. 本地开发工具架构 (Modern MCP Ecosystem)

### 5.1 核心同步机制 (必读)

- **项目物理化 (Bootstrap)**：使用 `pull_project` 将数据库专案全量落地为物理目录。
- **推送代码回数据库**：使用 `push_to_pde` 工具，它会自动处理 Babel 降级、Shadow 存档及 Source Map 生成。
- **运行时验证**：使用 `test_rhino_code` 工具，支持 Source Map 反溯及 DataMap 模拟。
- **物理同步状态逻辑 (Sync Logic)**：
    - **ES6 优先保护**：`pull_project` 检测到本地文件已被 MCP 托管（在 `sync_log.json` 中）且内容同步时，**跳过**拉取。保留本地 ES6 源码作为单一真源。
    - **自动覆盖**：对于本地未托管的文件（即不在 `sync_log.json` 中），`pull_project` 会直接覆盖为 PDE 版本（产出为 ES3），将其纳入生命周期。
    - **元数据重建**：`pull_project` 强制重写 `meta.yaml`, `topology.yaml`, `fields.yaml` 等元数据文件，确保本地语义环境最新。

### 5.2 本地目录结构 (Mapping Strategy)

为了实现“PDE 图形界面代码化”，我们采用了一套严格的对象到目录的映射方案。

> [!TIP]
> **物理布局详见 [README.md](README.md#目录结构) 中的目录树。**

- **Project -> Directory**: 专案作为顶层目录，内含 `meta.yaml` 标识身份。
- **Process -> [Flow]/[Sign]/...**: 节点按树形嵌套，使用前缀（如 `[Sign]`）帮助 AI 快速识别节点职责。
- **Form -> Art_Name**: 表单目录存放字段定义的 `fields.yaml` 和脚本。
- **Global Lib -> library/**: 映射 `AF_ScriptLibrary`。
- **Project Notes -> project_notes/**: 手写文档区，确保同步操作（Pull/Push）不会覆盖人工记录的知识。

### 5.3 防覆盖 MD5 状态缓存机制

`.sync_state.json` 记录每次 Pull/Push 后所有文件的 MD5，实现三向冲突保护：
- **Pull 冲突**：本地文件 Hash ≠ 上次同步 Hash → `[CONFLICT-PULL]`，跳过覆盖
- **Push 冲突**：数据库 Hash ≠ 上次同步 Hash → `[CONFLICT-PUSH]`，跳过回写

### 5.4 生成产物说明

| 文件 | 来源 | 用途 |
| :--- | :--- | :--- |
| `fields.yaml` | `ART*_Form` Property 解析 | 表单组件及存储类型速查，供 AI 写代码参考 |
| `states.yaml` | `Art_State` 表 | 表单可能的所有流转状态枚举 |
| `topology.yaml` | `Pro_Lnk` + `Con_Term` + `Art_State` | 节点进出连线及触发状态，用于理解流程拓扑 |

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
- **唯讀文件 (Read Only)**：`fields.yaml`、`states.yaml`、`topology.yaml`、`meta.yaml`。
    - 這些文件是由 MCP 同步引擎生成的元數據鏡像，修改它們**不會**同步回數據庫。
    - 結構性變更（如增加欄位、修改流程線）必須在 **PDE (GUI)** 中手動完成，然後再重新拉取資源。
- **可寫文件 (Read/Write)**：所有的 `.js` 腳本文件。

### 10.2 腳本引擎限制 (Rhino ES5)
- **禁止使用 ES6+ 語法**：嚴禁使用 `let`、`const`、箭頭函數 (`=>`)、模板字串 (`` ` ``)、解構賦值或 `...` 展開運算子。
- **解決關鍵字衝突**：面對 `delete` 或 `change` 等關鍵字方法，請使用 `obj["delete"]()` 語法。

### 10.3 環境狀態判別
- 在執行 `push` 後，務必執行 `clear_cache [target: tomcat-form]` 以確保 Web 側看到最新邏輯。
- 嚴禁在未執行 Resource URI 探測的情況下盲目推測節點 Action 內容。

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
 
 ## 12. SSO 认证深度原理
 
 `SingleSignon.do` 接受加密 key。加密内容通过 Java 原生 `SecurityURL.encode()` 生成，包含以下明文参数：
 `loginName=<loginName>&checkpass=false&LOGIN_FROM_MAIL=true&action=<URL>`
 
 Agentflow Web 侧接收到 Key 后，会解密并校验 `action` 指定的资源是否在当前用户的权限范围内。
 
 ---
 
 *本文档最后更新于 2026-04-21。*
