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
**资源**: `mcp://pde-context/{prjID}`
- 获取专案的基本信息。
- **资源**: `mcp://pde-flows/{prjID}`
- 生成 Mermaid 流程图，通过可视化识别核心业务节点。

### 3. 表单结构映射
**资源**: `mcp://pde-forms/{prjID}/{formName}`
- 获取表单的组件列表和数据长度限制。
- **重点**: 识别哪些字段是必填的，哪些是 Tablebeans。

### 4. 建立本地镜像 (Optional)
- 在 `projects/` 目录下创建对应的专案文件夹。
- 将关键节点的线上原始脚本读取并写入本地 `.js` 文件，作为修改前的 Baseline。

---
> [!TIP]
> **AI 行为准则**: 在开始改 Bug 前，先用 `mcp://pde-flows` 确定该节点是否有多个入口，防止改动影响其他业务路径。
