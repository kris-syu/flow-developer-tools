# 🏆 Agentflow 核心开发参考标准 (Golden Reference Standards)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md) -> **REFERENCE_STANDARDS.md**

本文档定义了本工作区中被视为可信的代码范式与架构模式。任何 AI 助手或新进开发者在编写代码时，必须优先参考这些资源，以确保代码质量与系统一致性。

---

## 1. 核心思想：Good vs. Bad

| 维度 | ✅ 推荐模式 (现代/认可) | ❌ 避免模式 (陈旧/远古) |
| :--- | :--- | :--- |
| **逻辑位置** | 封装在 `library/com.*` 中的公用函数 | 直接堆叠在 PDE 节点的 Action 脚本中 |
| **数据库** | 使用 `SQL` 工具类，参数化查询 | 字符串拼接 SQL，硬编码连接字符串 |
| **工具库** | 优先复用 `com.flowring.shenzhen.DB` | 直接调用 `pe.pase.SessionConnection` 原始接口 |
| **库分层** | 业务支持表放入 `AF40_MT` | 业务表直接混入 `Agentflow40` 系统库 |
| **SQL 引用** | 短期资料库连接下使用简写；全局连接下使用全路径 | 混淆引用方式导致跨环境失效 |
| **Java 交互** | 复杂的业务逻辑写在 Java 原生接口中 | 在 Rhino 中编写极其复杂的逻辑 (Rhino 性能较差) |
| **异常处理** | 完善的 `try-catch` 与业务级异常映射 | 忽略错误或仅打印控制台，导致流程卡死 |
| **排程任务** | 使用 `WebAgenda/process` + Windows 定时任务 | 使用产品原生的 Schedule (易堵塞) |
| **开单 (实例创建)** | **[现代]** 显式指定 Identity Context (UserID/RoleID) | **[远古]** 仅提供 FreqApID，依赖会话推断身份 |
| **开单接口** | 使用 WFCI (外部) 或 PASE (内部) 正式 API | 依赖 URL 拼接重定向或前端 UI 点击模拟 |

---

## 2. 认可的参考专案 (Approved Reference Projects)

这些专案的代码风格和处理模式可被信任，包含了常见的业务场景实现。

| 专案 ID | 专案名称 | 推荐参考内容 |
| :--- | :--- | :--- |
| `PRJ00041511859581988` | 客戶意見表 | 建议参考其表单控制逻辑 |
| `PRJ00081515032294931` | 客戶意見表排程专案 | 客戶意見表相关排程 |
| `PRJ00141513316040518` | 客戶意見表維護專案 | 客戶意見表参数管理和设定 |
| `PRJ00191514530571570` | 客戶意見表报表 | 报表与统计逻辑参考 |
| `PRJ00421542780075591` | 商品預購預售 | 核心业务模式参考 |
| `PRJ00011705395538840` | 全局配置 | 系统文件清理排程及相关参数维护 |
| `PRJ00031767681932151` | 補點申請 | 典型审批流转范本（开发中） |

---

## 3. 核心工具类库 (Approved Library Paths)

在 Rhino 脚本中通过 `loadLibrary` 引用时，应优先使用以下路径下的工具：

- **基础工具**: `com.flowring.shenzhen.*` (开发者个人维护)
- **数据库操作**: `com.flowring.shenzhen.db.*`
- **客户意见表业务**: `com.carrefour.ccfs.*`
- **预购预售业务**: `com.carrefour.pspo.*`

---

## 4. 高性能后端实现 (Java Servlet API)

当业务逻辑涉及高并发、大数据量或过于复杂的运算时，不应在 Rhino 中实现，而应参考：

- **Java 源码**: `/Users/kristian/Developer/agentflow`
- **Servlet 路径**: `com.flowring.servlet.api.carrefour.*`
- **部署位置**: `WebAgenda/WEB-INF/classes/`

---

## 5. 运维与自动化

- **排程替代方案**: 开发排程任务时，应参考 `WebAgenda/process` 下的脚本，该方案通过 Windows Server 定时任务触发，具有极高的稳定性，可有效防止大批量排程导致的系统拥塞。

---
6.  **流程与表单开单标准 (Instance Creation Standards)**

在创建流程或表单实例（开单）时，必须遵守以下层级原则：

-   **Tier 1: Browser URL (用于前端集成)**
    -   必须包含 `userID` 和 `roleID` 参数以初始化完整的 UniPortal 框架。
    -   模式：`/FlowDoc.do?action=create&freqapid={FreqApID}&userID={UserID}&roleID={RoleID}`
-   **Tier 2: API Integration (用于静默/自动化操作)**
    -   **外部控制 (CLI/Java)**：优先使用 `si.wfinterface.WCCI.createProcess` 或 `TaskManager` 接口。
    -   **内部逻辑 (Rhino)**：使用 `pe.pase.ClientAPI.createProcess` 带有完整参数的版本。
-   **身份声明**：绝不应假设系统能“猜到”当前用户。在涉及代开单、排程触发或跨系统调用时，必须显式传递身份。

---

> [!IMPORTANT]
> **AI 助手准则**：
> 1. 在开始任何任务前，优先检查目标专案是否在上述列表中。
> 2. 如果任务涉及新功能开发，优先从 `com.flowring.shenzhen` 中寻找现有工具，而不是重新发明轮子。
> 3. 严禁模仿任何 2020 年以前的代码片段，除非是进行必要的维护性修复。
