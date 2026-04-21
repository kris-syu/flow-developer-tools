# 🧬 专案会话初始背景 (Initial Context)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> **INITIAL_CONTEXT.md**
> ---

# Initial Context: Agentflow Modernization Project

本文档记录了本现代化项目的起源、初期架构决策以及 Phase 1-3 的里程碑进展。

## 1. 核心痛点 (Legacy Constraints)
本项目启动于对 Agentflow 原始开发模式的“破局”需求：
- **PDE 隔离**: 所有的 Action 代码被锁死在 PDE (Swing UI) 中，无法进行版本控制，且编辑器环境极差。
- **RMI 不稳定性**: 远程 RMI 调用在防火墙外经常中断，导致同步失败。
- **环境依赖**: 本地开发必须安装庞大的 Java 开发环境和特定的 SQL Server 驱动。

## 2. 演进路线图 (Phase 1-3)

### Phase 1: 稳定性网桥构建 (Connectivity)
- **决策**: 弃用直连 RMI，采用 **Web-based Bridge (jsp)**。
- **产物**: `sql_bridge.jsp` 和 `spy.jsp`。
- **收益**: 实现了“驱动无关”的数据库访问，任何环境下只要能访问 8080 端口即可开发。

### Phase 2: 物理同步引擎 (Sync Engine)
- **决策**: 建立本地影子项目文件夹 (`/projects`)。
- **产物**: `dev-cli.py` 雏形。
- **收益**: 实现代码从数据库“落地”到本地物理文件，支持现代 IDE。

### Phase 3: 自律开发规范 (Discipline)
- **决策**: 确立 `KNOWLEDGE_BASE.md` 和 `SECURITY_GUIDELINES.md`。
- **收益**: 为 AI 助手划定了安全红线，建立了知识沉淀的雏形。

### Phase 4: MCP-Native Ecosystem (Modernization)
- **决策**: 研发接口全面转向 **Model Context Protocol (MCP)**。
- **产物**: `agentflow-mcp` 服务。
- **收益**: 彻底移除代码压缩 (minify)，支持多行 ES3/ES6 脚本，实现“所读即所得”的开发体验。

## 3. 当前技术栈
- **Backend Bridge**: Java JSP (8080/WebAgenda/spy.jsp)
- **Primary Interface**: **Antigravity MCP Tools** (Node.js / MCP SDK)
- **CLI Suite**: Python (Legacy / Fallback)
- **Shadow FS**: `/projects` + `.sync_state.json`

---
*Status: Historically Verified & Modernized. This is the source of truth for all AI interactions.*
