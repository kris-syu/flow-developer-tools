# 🏗️ Agentflow Project Navigation Guide (v2.0)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md) -> **PROJECT_GUIDE.md**
> ---

本指南解释了本地物理目录 `./projects` 与 Agentflow 数据库对象之间的映射映射关系，是 AI 助手在工作区内准确进行逻辑定位的“罗盘”。

## 1. 物理目录结构规范 (Physical Layout)

工作区使用一套带前缀的目录结构来区分不同的流程对象，以便 AI 进行快速正则匹配：

| 前缀标识 | 对应对象类型 | 说明 |
| :--- | :--- | :--- |
| **`[Flow]`** | 流程 (Pro_GenInf) | 代表一个完整的业务流程闭环。 |
| **`[Sign]`** | 签核节点 (Sign_GenInf) | 一般的人为审批节点。 |
| **`[Iap]`** | 智慧签核 (Iap_GenInf) | 系统判定的复杂流转节点。 |
| **`[CreatePro]`** | 触发节点 (CP) | 呼叫子流程的逻辑入口。 |
| **`[Mfp]`** | 多功能节点 (Mfp_GenInf)| 多路复合节点。 |

---

## 2. 元数据驱动 (Meta-Data Driven)

每一个节点目录下都有一个 **`meta.yaml`**。它包含了该节点在数据库中的唯一键值，是同步引擎的唯一凭证：
- **`id`**: 数据库中的物理主键 (如 `Pro000000001`)。
- **`name`**: 业务显示名称。
- **`type`**: 节点物理类型。

> [!IMPORTANT]
> **导航守则**:
> AI 在修改代码前，必须先校验 `meta.yaml` 中的 `id`，防止由于同名节点导致的逻辑推送错误。

---

## 3. 同步工作流 (Modern Workflow)

### 拉取与探测 (Pull/Discovery)
- **获取项目**: 运行 `list_projects` 获取 ID。
- **读取源码**: 直接访问 Resource URI `mcp://pde-scripts/<prj>/...` 进行现场查勘。
- **获取上下文**: 使用 `mcp://pde-context/<prj>` 获取专案完整结构元数据。

### 同步模式 (Push)
- 开发者修改本地 `.js` 脚本。
- 运行 `push_to_pde` 工具，参数 `resourceUri` 和 `code`。
- **自动化同步**: 工具会自动处理双写入库及 PDE UI 状态重置。
- **缓存生效**: 推送后运行 `clear_cache` 使修改生效。

---
*Reference: See [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md) for deep-dive into database schema.*
