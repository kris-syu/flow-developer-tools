# Agentflow BPM 开发环境 (v30.1 · OpenCode Compatible)

> **SSOT 导航锚点**: [README.md](README.md)
> **阅读顺序**: README.md → AGENTS.md → 外部引用文件

---

## 项目概览

- **类型**: Agentflow BPM 现代化开发套件
- **接口**: MCP 原生工具链
- **核心**: 影子项目开发 + 高保真验证

---

## MCP 工具集

- `list_projects` / `pull_project` / `push_to_pde` / `clear_cache`: 同步引擎
- `execute_pase_script` / `execute_pde_script` / `sql_query`: 执行引擎
- `search_docs` / `inspect_doc` / `inspect_artifact`: 文档引擎

---

## 核心安全约束

### Rhino ES3 兼容性
- 仅 `var`，禁用 `const`/`let` / 箭头函数 / 模板 literals / forEach/map/filter

### 环境隔离
| 引擎 | APIs |
|------|-----|
| PASE | Server, MyTask |
| Web | Client, Form |
| Browser | window, document (无业务 API) |

### 安全红线
- 隔离性: 锁定专案范围
- 验证: 推送前 `execute_pase_script`
- 清理: 推送后 `clear_cache`
- **MCP 故障升级**: 若遇到 MCP Server 或工具链本身的 Bug (如同步失败、解析错误、工具报错)，**严禁**业务 Agent 尝试自行修改 MCP 源码。必须立即向用户反馈，并提供错误用例 (Error Case)，由专门的开发 Agent 处理。

---

## 外部引用文件

- [.agents/skills/common_development/SKILL.md](.agents/skills/common_development/SKILL.md): Rhino ES3 语法与标准
- [.agents/skills/server_logic/SKILL.md](.agents/skills/server_logic/SKILL.md): PASE 开发技巧
- [AI_DEVELOPER_SOP.md](AI_DEVELOPER_SOP.md): 完整开发流程
- [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md): 核心架构与表结构
