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

## 編程原則 (Coding Principles)

### 1. 日誌規範 (Logging Standard)
所有日誌調用必須帶入統一的 `logTitle`，格式為：
`[專案簡碼][流程名稱][表單流水號][節點名稱][Action 名稱]`
- 範例: `[SUP][補點申請流程][SUP202405001][補點作業][後置動作][補點完成通知]`
- 使用 `getLogPrefix()` 取得前半部 `[SUP][流程名][formNo][節點名]`，再手動拼接 `[Action]`
- **表單流水號** (`formNo`) 是 logTitle 的必要區塊，不可省略

### 2. 防禦性編程與日誌 (Defensive Programming & Logging)
**原則**: 不做過度防禦，但**若防禦可能掩蓋業務異常，必須加日誌**。
```javascript
// ✗ 錯誤：過度防禦，失敗了也沒人知道
var member = Server.getMember(id);
if (member != null) {
    addEmail(member.getEmail());
}

// ✓ 正確：防禦 + 日誌，失敗有跡可循
var member = Server.getMember(id);
if (member != null) {
    var email = member.getEmail();
    Server.addExeLog(logTitle + "[角色描述][" + id + "]" + (email != null ? email : "無Email"));
    addEmail(email);
} else {
    Server.addExeLog(logTitle + "[角色描述][" + id + "]查無成員");
}
```
- 空值、查無資料等「非正常路徑」**必須記錄到日誌**
- 日誌應包含：當前位置 (logTitle)、角色描述、關鍵 ID、實際取值（或失敗原因）

---

## ⚡ 經驗沉澱原則 (Knowledge Crystallization)

> **好記憶不如爛筆頭**：上下文有限，發現好模式立即記錄，避免重複踩坑。

- **何時記錄**: 發現一個可復用的 pattern / 好用的 utility function / 跨表單通用的解決方案
- **記錄到哪裡**:
  - `project_notes/SHARED_LIBRARIES/ARCHITECTURAL_PATTERNS.md` — 通用架構模式
  - `.agents/skills/*/SKILL.md` — 領域特定的開發技巧
  - 專案的 `project_notes/` 下新建文件 — 專案特有的技術決策
- **積極鼓勵**: 這個行為**受到積極鼓勵**。每次會話結束前檢查是否有未記錄的知識需要沉澱。

---

---

## 外部引用文件

- [.agents/skills/common_development/SKILL.md](.agents/skills/common_development/SKILL.md): Rhino ES3 语法与标准
- [.agents/skills/server_logic/SKILL.md](.agents/skills/server_logic/SKILL.md): PASE 开发技巧
- [AI_DEVELOPER_SOP.md](AI_DEVELOPER_SOP.md): 完整开发流程
- [KNOWLEDGE_BASE.md](KNOWLEDGE_BASE.md): 核心架构与表结构
