# 📐 Agentflow BPM 现代化开发套件 (v30.0 · MCP Native)

一套面向 AI 与人类开发者的高性能 Agentflow 现代化开发工具链，通过原生 **MCP (Model Context Protocol)** 与 PDE/PASE/Tomcat 深度集成，实现基于 VS Code / Antigravity 的高效率智能开发。

---

## 🏆 核心开发手则 (Core Directive)

> [!IMPORTANT]
> **SSOT (单一事实来源)**：本工作区所有的技术准则与开发逻辑均以根目录的 `.md` 文件为准。AI 助手在开始任何任务前，必须遵守以下阅读优先顺序。

> [!CAUTION]
> **MCP 优先原则 (MCP-First)**：所有代码推送、测试执行、缓存清理、SQL 查询，**必须通过 `agentflow-mcp` 工具调用完成**。严禁直接在 Terminal 执行 `dev-cli.py` / `debug-cli.py` 等旧版 CLI！旧版 CLI 仅作为内部文档参考保留。

---

### 📚 文档导航树 (Documentation Hierarchy)

- **[README.md](README.md)** (本文件): 核心索引与全局导航入口。

**1. 开发流程与规范 (Workflow & SOP)**
- [AI_DEVELOPER_SOP.md](AI_DEVELOPER_SOP.md): "察-作-验-同"开发者标准作业程序 (MCP Native)。
- **精细化工作流 (AI Skills)**:
    - [.agents/workflows/api_exploration.md](.agents/workflows/api_exploration.md): API 深度探测指南。
    - [.agents/workflows/project_onboarding.md](.agents/workflows/project_onboarding.md): 专案快速入门。
    - [.agents/workflows/safe_logic_upgrade.md](.agents/workflows/safe_logic_upgrade.md): 安全逻辑重构与升级。

**2. 领域知识与架构 (Domain & Architecture)**
- [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md): Agentflow 核心架构、表结构与 Rhino 引擎底层百科。
    - [PROJECT_GUIDE.md](PROJECT_GUIDE.md): 物理目录与 Agentflow 逻辑对象映射指南。
    - [REFERENCE_STANDARDS.md](REFERENCE_STANDARDS.md): 认可的 Golden Reference 参考专案与代码范式。

**3. 编码技巧与环境 (Skills & Env)**
- [COMMON_DEV_SKILLS.md](COMMON_DEV_SKILLS.md): 通用 Rhino (Ancient) 语法限制与开发标准。
    - [CLIENT_FORM_SKILLS.md](CLIENT_FORM_SKILLS.md): WebAgenda 表单交互與 UI 聯動規範。
    - [SERVER_DEV_SKILLS.md](SERVER_DEV_SKILLS.md): PASE 服务端运行时开发技巧。
- [GLOBAL_ENV.md](GLOBAL_ENV.md): 全局环境配置、数据库凭据（秘钥敏感）。
    - [SECURITY_GUIDELINES.md](SECURITY_GUIDELINES.md): 安全红线与数据防护指南。

**4. MCP 服务器 (MCP Server)**
- [mcp-server/MCP_SERVER_ROADMAP.md](mcp-server/MCP_SERVER_ROADMAP.md): MCP Server 架构与工具列表。

**5. 专案生命周期 (Lifecycle)**
- [INITIAL_CONTEXT.md](INITIAL_CONTEXT.md): 會話啟動時的全域背景。
    - [AI_CONTEXT.md](AI_CONTEXT.md): 會話過程中動態生成的上下文紀錄。
- [ROADMAP.md](ROADMAP.md): 專案進程与未来规划。

---

## ⚡ MCP 工具速查 (Quick Reference)

AI 助手通过 **`agentflow-mcp`** MCP Server 操作一切，以下是核心工具：

| MCP 工具 | 功能 | 对应旧 CLI |
| :--- | :--- | :--- |
| `push_to_pde` | ES6 代码双写入库（Babel降级 + Shadow存档） | `dev-cli.py push` |
| `test_rhino_code` | 远程执行/调试 JS | `test-parser.js`, 单元测试 |
| `sql_query` | 直接执行 SQL 查询 | `debug-cli.py org sql` |
| `search_org` | 搜索人员/部门/职务 | `debug-cli.py org user/dept/role` |
| `get_org_details` | 获取节点详情及子级 | - |
| `get_manager_chain` | 追踪汇报线 (向上 10 层)| `debug-cli.py org up` |
| `clear_cache` | 清理 PASE / Tomcat 缓存 | `debug-cli.py cache clear` |
| `list_projects` | 列出所有 PDE 专案 | `debug-cli.py inspect` |
| `start_workflow` | 启动流程实例 (含 DataMap) | `launch --create` |
| `get_workflow_instance`| 追踪流程任务树 | `debug-cli.py monitor` |
| `generate_sso_url` | 生成免密跳转链接 | `url open` |
| `search_standalone_app`| 搜索独立应用 (MFP) | `debug-cli.py org app` |
| `ping` | 探测 PDE Bridge 连通状态 | — |

**MCP 资源 (Resources)**：

| 资源 URI | 内容 |
| :--- | :--- |
| `mcp://pde-scripts/<prj>/<flow>/<node>/<hook>` | 读取/写入脚本 |
| `mcp://pde-flows/<prj>` | Mermaid 流程拓扑图 |
| `mcp://pde-forms/<prj>/<form>` | 表单控件 JSON Schema |
| `mcp://pde-context/<prj>` | 专案全局上下文 |

---

## 📁 目录结构与权限 (Physical Layout & Permissions)

| 目录/文件 | 职责 | 可写性 (Writeable) | 同步说明 |
| :--- | :--- | :--- | :--- |
| **`/projects`** | 业务镜像区。 | **仅 .js 可写** | `fields.yaml` 等元数据由 MCP 生成，禁止修改。|
| **`/library`** | 全局函式库区。 | ✅ **Read/Write** | 修改后需 `clear_cache`（MCP 工具）。 |
| **`*.js`** | 业务逻辑。 | ✅ **Read/Write** | 核心开发对象，通过 `push_to_pde` 提交。 |
| **`*.yaml`** | 结构元数据。 | ❌ **ReadOnly** | 由 MCP 资源层生成，修改无效。 |
| **`.mcp_metadata/`** | Shadow 文件与 SourceMap | ❌ **ReadOnly** | 由 `push_to_pde` 自动管理。 |

---

## 🔄 核心同步链路 (MCP-Native Sync)

```
1. 探测   → ping (确认 PDE Bridge 在线)
2. 勘测   → list_projects / mcp://pde-scripts (取得当前线上代码)
3. 开发   → 在本地编辑 .js，使用 ES6+ 语法
4. 测试   → test_rhino_code (原位执行，Source Map 精准报错)
5. 推送   → push_to_pde (Babel 降级 → 双写入库)
6. 生效   → clear_cache (清理 PASE + Tomcat)
```

---
*Last Updated: 2026-04-21 · Migrated to MCP-Native v30.0*
