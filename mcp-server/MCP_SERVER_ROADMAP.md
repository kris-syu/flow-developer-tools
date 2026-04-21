# 🗺️ Agentflow MCP Server — 完整参考手册 (v2.0)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](../README.md) -> **MCP_SERVER_ROADMAP.md**
>
> 本文件是 `agentflow-mcp` MCP Server 的官方参考文档，包含所有工具、资源、架构说明与已知陷阱。

---

## 0. 系统架构 (Architecture)

```
AI IDE (Antigravity / Claude / Gemini)
    │
    │  MCP Protocol (JSON-RPC over stdio)
    ▼
agentflow-mcp (Node.js · dist/index.js)
    ├── 工具 (Tools)
    │   ├── push_to_pde      — ES6 双写管道
    │   ├── test_rhino_code  — 原位单测引擎
    │   ├── sql_query        — SQL 直连桥接
    │   ├── clear_cache      — 全链路缓存清理
    │   ├── list_projects    — 专案枚举
    │   └── ping             — 连通探测
    ├── 资源 (Resources)
    │   ├── mcp://pde-scripts  — 代码虚拟文件系统
    │   ├── mcp://pde-flows    — Mermaid 拓扑图
    │   ├── mcp://pde-forms    — 表单 JSON Schema
    │   └── mcp://pde-context  — 专案上下文
    └── 核心模块 (Core)
        ├── PDEBridge          — HTTP Agent (port 10001)
        ├── Babel Transpiler   — ES6+ → ES3 降级
        ├── Source Map         — 错误行号反溯
        └── Shadow FS          — 本地代码存档
```

### 运行时分层

| 层 | 组件 | 协议 |
|---|---|---|
| **PDE Client (Java Agent)** | `mcp-spy.jar` (SpyAgent) | HTTP `POST /api/mcp/execute` on `:10001` |
| **Tomcat/PASE (Servlet)** | `spy.jsp` (SpyCore) | HTTP `POST` to `spy.jsp` |
| **MCP Server (Node.js)** | `agentflow-mcp` | MCP over stdio |
| **AI IDE** | Antigravity / Claude | MCP Client |

---

## 1. 工具完整参考 (Tools Reference)

### `ping`
探测 PDE Bridge (SpyAgent) 连通状态与延迟。

```json
{ "name": "ping", "arguments": {} }
```

**返回**：连通状态、延迟毫秒数。

---

### `list_projects`
列出 PDE 中所有已加载的专案及其 ID。

```json
{ "name": "list_projects", "arguments": {} }
```

---

### `push_to_pde`
将 ES6+ 代码通过双写管道推送到 PDE 数据库。

**管道步骤**：
1. ES6+ 源码存档到 Shadow 文件（本地 `.mcp_metadata/`）
2. Babel 内存转译为 Rhino ES3，生成 Source Map
3. ES3 代码通过 PDE HTTP Agent 注入数据库
4. 更新 `sync_log.json`

```json
{
  "name": "push_to_pde",
  "arguments": {
    "resourceUri": "mcp://pde-scripts/<prj>/<flow>/<node>/<hook>",
    "code": "// ES6+ code here",
    "clearCacheAfterPush": true,
    "dryRun": false
  }
}
```

> [!IMPORTANT]
> `resourceUri` 格式：`mcp://pde-scripts/{project}/{flow}/{node}/{hook}.js`
> `clearCacheAfterPush` 默认 `true`，自动清理 **PASE** 缓存。Tomcat 表单缓存需另调用 `clear_cache`。

---

### `test_rhino_code`
在 PDE 的真实 Rhino 引擎中原位执行代码片段，支持 Mock 注入与 Source Map 错误反溯。

```json
{
  "name": "test_rhino_code",
  "arguments": {
    "code": "// ES6+ code to test",
    "mockDataMap": { "key": "value" },
    "targetFunc": "myFunction"
  }
}
```

**自动注入的 Mock 全局变量**：
- `dataMap` — 含 `mockDataMap` 内容的 Java HashMap
- `CONTEXT` — Mock 对象，`addInfoLog()` 输出会被捕获到 `stdout`
- `Server` — Mock 对象

**返回结构**：
```json
{
  "content": [{ "type": "text", "text": "=== STDOUT ===\n[TEST-INFO] ...\n==============\nRESULT: ..." }],
  "isError": false
}
```

若报错，返回经 Source Map 反溯后的 **ES6 原始行号** 与完整 Rhino 堆栈。

---

### `sql_query`
通过 SQL Bridge 直接执行对 Agentflow 数据库的查询。

```json
{
  "name": "sql_query",
  "arguments": {
    "sql": "SELECT * FROM Project WHERE PrjID LIKE '%补点%'",
    "format": "table"
  }
}
```

> [!CAUTION]
> `SELECT` 安全。`UPDATE`/`INSERT`/`DELETE` 需谨慎，**操作生产库前必须与用户确认**。

---

### `clear_cache`
清理 PASE Server 或 Tomcat 的内存缓存，使推送的代码生效。

```json
{
  "name": "clear_cache",
  "arguments": {
    "target": "all"
  }
}
```

| `target` 值 | 说明 |
|---|---|
| `pase` | 清理 PASE Server 脚本缓存 |
| `tomcat-form` | 清理 WebAgenda 表单模板缓存 |
| `all` | 两者都清理 |

---

## 2. 资源参考 (Resources Reference)

所有资源通过 `mcp://` URI 访问。

### `mcp://pde-scripts/{project}/{flow}/{node}/{hook}`
读取某个节点的脚本内容（ES6 Shadow 版本，若存在）。

- `hook` 可以是：`onload`, `onclick`, `onchange`, `postJavaScript`, `action` 等
- 在浏览器端表单脚本路径下自动映射到 `browser/` 子目录

### `mcp://pde-flows/{project}`
返回该专案所有流程的 Mermaid 流程图，直观展示节点拓扑与审批路径。

### `mcp://pde-forms/{project}/{form}`
返回指定表单的 JSON Schema，包含：
- 控件 ID、Label、控件类型
- 数据类型、对应 API 类名
- 必填/只读标记

### `mcp://pde-context/{project}`
返回专案全局上下文，包含专案基本信息与脚本统计。

---

## 3. 项目结构 (Source)

```
mcp-server/
├── MCP_SERVER_ROADMAP.md      ← 本文件
├── src/
│   ├── index.ts               — MCP Server 入口，工具注册
│   ├── core/
│   │   ├── pde-bridge.ts      — HTTP Agent 桥接 (port 10001)
│   │   ├── pde-templates.ts   — PDE 操作 JS 模板
│   │   └── shadow-fs.ts       — 本地 Shadow 文件管理
│   ├── resources/
│   │   ├── pde-scripts.ts     — 脚本资源处理器
│   │   ├── pde-flows.ts       — 拓扑资源处理器
│   │   └── pde-forms.ts       — 表单资源处理器
│   ├── transpiler/
│   │   └── rhino-babel.ts     — Babel ES6→ES3 管道
│   └── error-parser/
│       └── java-error.ts      — Source Map 反溯
└── dist/                      — 编译输出 (node dist/index.js)
```

---

## 4. Spy 微内核 (mcp-spy)

PDE Agent 与 Tomcat Servlet 均由 `mcp-spy.jar` 提供。

| 组件 | 宿主 | 入口 |
|---|---|---|
| `SpyAgent` | PDE Client (Java Agent) | `-javaagent:mcp-spy.jar` / HTTP `:10001` |
| `spy.jsp` | Tomcat WebAgenda | `POST /WebAgenda/spy.jsp` |
| `SpyCore` | 共享大脑（零依赖） | `SpyCore.get().execute(code, timeout)` |

**Spy 执行返回格式**：
```json
{
  "success": true,
  "value": "...",
  "stdout": ["[TEST-INFO] ..."],
  "error": {
    "type": "EcmaError.TypeError",
    "message": "...",
    "rhinoLineNumber": 7,
    "sourceName": "<mcp-eval>",
    "rhinoScriptStack": "  at <mcp-eval>:7",
    "javaStackTrace": ["..."]
  }
}
```

---

## 5. 环境变量

```bash
PDE_HOST=localhost          # default
PDE_PORT=10001             # SpyAgent HTTP port
PROJECTS_ROOT=/Users/kristian/Developer/workspace/projects
WEB_AGENDA_BASE=http://localhost:8080/WebAgenda
SPY_JSP_URL=http://localhost:8080/WebAgenda/spy.jsp
```

---

## 6. 已知陷阱

| 陷阱 | 说明 |
|---|---|
| `async/await` | Rhino 不支持，`push_to_pde` 会检测并拒绝 |
| `obj.delete()` | Rhino 解析级保留字冲突，Babel Plugin 已自动处理 |
| Tomcat 热重载 | 往 `WEB-INF/lib` 放新 jar 后需要**重启 Tomcat**，热加载会锁死 |
| Rhino 古早版本 | Tomcat 内 Rhino 极老，`Undefined.instance`、`VERSION_ES6` 均不可用，SpyCore 已全部通过反射兼容 |
| Source Map 反溯 | 仅在 `push_to_pde` 推送过的脚本有效（Shadow 中保存了 ES6 原文与 `.js.map`） |
| `sync_log` 并发 | 使用 `atomicWriteJson()`，禁止直接 `fs.writeFile` |

---

## 7. 构建与调试

```bash
# 构建
cd mcp-server && npm run build

# 验证 MCP Server（PDE 必须运行）
echo '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ping","arguments":{}}}' \
  | node dist/index.js

# 直接 curl 测试 SpyAgent
curl -X POST -H "Content-Type: application/json" \
  -d '{"code":"2+2"}' http://localhost:10001/api/mcp/execute

# 直接 curl 测试 spy.jsp
curl -X POST -H "Content-Type: application/json" \
  -d '{"code":"2+2"}' http://localhost:8080/WebAgenda/spy.jsp
```

---

*本文件由 Antigravity AI 维护。如有疑问参考 [KNOWLEDGE_BASE.md](../KNOWLEDGE_BASE.md)。*
*Last Updated: 2026-04-21 · v2.0 MCP Native*
