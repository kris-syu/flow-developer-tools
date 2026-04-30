---
description: 快速理解新专案的业务拓扑、表单结构和逻辑入口。
---

# Workflow: 专案快速勘测 (Project Onboarding)

## 触发场景
- 当用户提到一个从未处理过的 PrjID 或专案名称时。
- 当你需要理解某个复杂业务模块的全局逻辑拓扑时。

## 执行步骤

### 1. 专案发现
**工具**: `list_projects`
- 确认该专案在当前环境中确实存在，并获取准确的 `prjID`。

### 2. 拓扑与元数据提取
**工具**: `inspect_artifact` (type: Application)
- 获取专案的基本信息。
- **工具**: `pull_project`
- 同步专案结构，生成 Mermaid 流程图，通过可视化识别核心业务节点。

### 3. 表单结构映射
**工具**: `inspect_artifact` (type: Form)
- 获取表单的组件列表和数据长度限制。
- **重点**: 识别哪些字段是必填的，哪些是 Tablebeans。

### 4. 物理物化 (Scaffolding)
**工具**: `pull_project`
- 一键建立本地 `projects/` 镜像目录。
- 自动生成脚本文件、字段定义 (`fields.yaml`) 和拓扑描述 (`topology.yaml`)。
- **注意**: 若已有本地 ES6 源码，此工具将自动执行保护，不会覆盖你的本地修改。

---
> [!TIP]
> **AI 行为准则**: 在开始改 Bug 前，先通过 `pull_project` 确认 `topology.yaml` 中的节点流转，确定该节点是否有多个入口，防止改动影响其他业务路径。
