---
description: 引导 AI 探究和校验 Agentflow PASE/WFCI API，利用文档引擎确保代码准确性。
---

# Workflow: API 深度探测 (API Exploration Loop)

## 触发场景
- 当你需要调用不熟悉的 Java 类或 Rhino 全局对象（如 `ServerAPI`, `dataMap`, `Context`）时。
- 当你对某个方法的参数顺序、返回值类型或异常抛出有疑问时。
- 当你需要确认某个 PDE 函式库 (`FScriptLibrary`) 的内容时。

## 执行步骤

### 1. 关键词搜索 (Search)
**工具**: `search_docs`
- 指定 `ns` (命名空间: pase 或 wfci)。
- 输入模糊类名或方法名。
- **目标**: 获取准确的类全名 (FQCN) 或方法所属类。

### 2. 类/方法详情验证 (Inspect)
**工具**: `inspect_doc`
- 使用准确的类名和 `ns` 获取详细文档。
- 查阅完整的方法列表及其注释。
- **重点关注**:
    - 参数类型是否为 `String`, `int` 或 `Map`。
    - 方法是否为 `static`。
    - 是否有更现代/更安全的替代方法。

### 3. 代码片段测试 (Test)
**工具**: `execute_pase_script`
- 编写一个微型测试脚本，直接调用该 API。
- 确认在真实 Rhino 环境下不会抛出 `NoSuchMethodError` 或 `TypeError`。

### 4. 实施 (Implement)
- 根据验证后的签名编写正式业务逻辑。
- 严禁参考 2023 年之前的过时互联网资料。

---
> [!TIP]
> **AI 行为准则**: 永远不要假设 `dataMap.get("key")` 返回的一定是字符串，先查文档，再用 `execute_pase_script` 打印 `typeof`。
