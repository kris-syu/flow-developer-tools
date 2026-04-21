# 📜 Agentflow CLI 手册 (Legacy Recovery Suite)

> [!CAUTION]
> **注意**：本目录下的所有 Python 脚本（`dev-cli.py`、`debug-cli.py` 等）目前已进入**维护模式（Legacy Mode）**。
> 在日常开发中，AI 助手**必须优先使用 `agentflow-mcp` 服务器**提供的现代化工具。
> 仅当 MCP 服务器不可用或需要进行底层的环境迁移/恢复操作时，才考虑使用这些原始 CLI 脚本。

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [AI_DEVELOPER_SOP.md](AI_DEVELOPER_SOP.md) -> **CLI_USAGE.md (存档)**
> ---

---

## 🔄 迁移对照表 (MCP Migration Map)

| 旧版 CLI 命令 | 对应 MCP 工具/资源 |
| :--- | :--- |
| `dev-cli.py pull --prj <项目>` | `mcp://pde-scripts/<prj>/**` 资源读取 |
| `dev-cli.py push --art <节点> --file <JS>` | `push_to_pde` 工具 |
| `debug-cli.py cache clear all` | `clear_cache(target: "all")` |
| `debug-cli.py cache clear tomcat-form` | `clear_cache(target: "tomcat-form")` |
| `debug-cli.py eval "<脚本>"` | `test_rhino_code` 工具 |
| `debug-cli.py test <file.js>` | `test_rhino_code` 工具 |
| `debug-cli.py org user "<query>"`| `search_org(query, type="user")` |
| `debug-cli.py org dept "<query>"`| `search_org(query, type="dept")` |
| `debug-cli.py org role "<query>"`| `search_org(query, type="role")` |
| `debug-cli.py org up "<id>"`     | `get_manager_chain(memId)` |
| `debug-cli.py org sql "<query>"` | `sql_query` 工具 |
| `launch --create --prj <项目>`   | `start_workflow` 工具 |
| `monitor --root <RootTskID>`     | `get_workflow_instance` 工具 |
| `url open task <TaskID>`         | `generate_sso_url(targetType="task")` |
| `debug-cli.py org app "<query>"` | `search_standalone_app` 工具 |
| `debug-cli.py inspect <Flow>`    | `list_projects` + `mcp://pde-scripts` |

---

## 📚 存档参考内容

### SSO 认证机制（底层原理参考）

`launch --open` 和 `url open task` 等命令均使用系统原生的 **`SingleSignon.do`** 加密入口：

```
GET /WebAgenda/SingleSignon.do?key=<ENCRYPTED_KEY>
```

加密 Key 由 `SecurityURL.encode()` 在 Tomcat 内部生成，参数格式：
```
loginName=<loginName>&checkpass=false&LOGIN_FROM_MAIL=true&action=/eform.do?taskID=<TaskID>
```

`LOGIN_FROM_MAIL=true` 是绕过 `eformAction` 内部权限检查的必要参数。

### Root Task 与 Child Task（根任务 vs 子任务）

`wfci.createProcess()` 返回的是**根任务 ID**（state: `running`，无表单实例 `ArtInstance=NULL`），
`eform.do` 必须传入**子任务 ID**（state: `ready`，有 `ArtInstance`）才能正常渲染表单。

穿透逻辑：
1. 调用 `wfci.getTaskOfRootTask(rootId)` 遍历任务树（最多 10 次重试，每次等待 500ms）
2. 用 Java `.equals()` 跳过根任务本身（JS `==` 在比较 Java 字符串时不可靠）
3. 找到第一个 `getAFTask(id).getArtInstance() != null` 的子任务作为最终跳转目标

### SQL 查询参考（现在通过 `sql_query` 工具执行）

```sql
-- 查找专案
SELECT * FROM Project WHERE PrjName LIKE '%补点%'

-- 查找成员（注意 MEMC_ 前缀）
SELECT * FROM Mem_GenInf WHERE MemLoginName = 'F000033871'

-- 追踪流程实例
SELECT * FROM AFTask WHERE RootTskID = '<RootTaskID>'
```

---

*本文档由 CLI 时代存档，最后活跃版本 v29.0。*
*MCP Native 迁移完成于 2026-04-21。*
