# 📐 Agentflow 工具链设计准则 (Design Guidelines)

> [!WARNING]
> **存档参考**：旧版 CLI 工具已被 **`agentflow-mcp`** MCP Server 取代。本文档保留作为工具链设计原则参考。

为了确保本地开发工具链不仅形象易懂，且对 AI 助手高效友好，所有工具的开发与维护应遵循以下核心原则。

## 1. 命名与形象 (Branding)
- **简洁直观**：名称应直接反映其核心领域（如 `agentflow-mcp` 封装所有开发操作）。
- **连字符优先**：统一使用 `-` 作为分隔符（如 `pde-spy`），禁止使用 `_`。
- **全小写**：命令名及子命令名均采用全小写。

## 2. 渐进式认知设计 (Progressive Cognition)
- **深度按需展示**：一级命令应只展示最常用的操作。复杂参数或高级功能应归入详细模式或特定子命令。
- **自解释工作流**：CLI 的 `--help` 或 `guide` 命令应能引导用户理清业务逻辑，而不是简单的参数列表。
- **错误引导**：当参数缺失或错误时，应提供明确的修正建议，而非仅仅抛出堆栈信息。

## 3. Token 极约化 (Token Efficiency)
AI 助手的上下文窗口是宝贵的资源。CLI 输出必须针对 AI 消费进行优化：
- **拒绝冗余**：避免大型文本装饰（如艺术字、过多的横线）。
- **结构化输出**：优先输出简洁的 YAML、JSON 或简洁的 Key-Value 列表。
- **差异化概括**：在 `sync` 或 `diff` 操作中，只列出变动项及其统计，避免打印数千行未更改的文件名。
- **静默模式**：支持 `-q` 或 `silent` 模式，在自动化脚本中关闭非关键进度条。

## 4. 后台执行一致性
- **同质化逻辑**：所有# 📜 CLI 交互与脚本使用规范

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [AI_DEVELOPER_SOP.md](AI_DEVELOPER_SOP.md) -> **CLI_GUIDELINES.md**
> ---
- **MCP 优先**：所有 AI 可调用的操作均应封装为 MCP 工具。工具调用契约（输入/输出 JSON schema）是 AI 与系统交互的唯一边界。
- **双维度控制（历史参考）**：
  - **push_to_pde** (Static Sync): 负责 PDE 内存与数据库的静态资源同步。
  - **clear_cache** (Dynamic Control): 负责 Tomcat/PASE 运行时的缓存重置。
- **Spy Micro-Kernel**：运行时指令经由 `SpyAgent`（PDE，HTTP `:10001`）或 `spy.jsp`（Tomcat）转发，保持核心 JVM 的不可触碰性。
