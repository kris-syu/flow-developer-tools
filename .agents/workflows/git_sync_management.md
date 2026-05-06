---
description: 检查 git 未提交的更改，归类并分次提交，写上合适的 commit msg。
---

# Workflow: Git 变更管理与提交 (Git Sync Management)

## 触发场景
- 当一阶段开发任务完成，需要将代码入库时。
- 当环境配置、文档或 MCP Server 发生变动需要同步时。
- 用户明确要求“检查并提交”时。

## 执行步骤

### 1. 状态盘点 (Scan)
- 执行 `git status` 了解全局变动。
- 使用 `git status --porcelain` 获取无截断的文件列表。

### 2. 变更归类 (Categorize)
按以下逻辑将文件变动划分为不同的逻辑块：
- **docs**: `README.md`, `KNOWLEDGE_BASE.md`, `.agents/` 规则等文档更新。
- **feat/fix (mcp)**: `mcp-server-v2/` 内部的工具链逻辑改进。
- **feat/fix (project)**: `projects/` 下的业务逻辑、表单脚本变动。
- **chore**: 元数据、`.gitignore`、库文件同步等。

### 3. 原子化提交 (Atomic Commit)
- **Staging**: 使用 `git add` 逐块暂存文件，严禁一次性 `git add .`（除非变动极小）。
- **Messaging**: 编写符合 Conventional Commits 规范的提交信息。
    - 格式：`<type>(scope): <description>`
    - 包含详细的 Bullet Points 描述具体改动。

### 4. 冲突与遗留处理
- 检查是否有未跟踪的临时文件（如 `*.log`, `scratch/`）。
- 确保敏感信息（如 `.env`）已被 `.gitignore` 排除。

---
> [!TIP]
> **AI 行为准则**: 在提交前，优先确认 `projects/` 下的 `meta.yaml` 和 `.mcp_metadata` 是否与代码改动同步，保证环境一致性。
