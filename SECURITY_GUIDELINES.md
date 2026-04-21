# 🛡️ Agentflow 开发安全指南 (Security Guidelines)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [GLOBAL_ENV.md](GLOBAL_ENV.md) -> **SECURITY_GUIDELINES.md**
> ---

本文档定义了在本工作区实施 AI 协作开发时必须遵守的安全边界。任何违反以下红线的操作都可能导致底层数据库损坏或系统环境崩溃。

---

## 1. 核心禁止行为 (Blacklist)

为了保护开发环境的稳定性，以下操作属于**禁区**：

- **系统脚本**: 禁止执行 `~/Developer/pde/` 或 `~/Developer/pase/` 目录下的任何 `.sh` 脚本（如 `update.sh`, `install.sh`）。
- **结构性删改**: 禁止直接通过 SQL 语句修改流程定义（如 `Project`, `Art_GenInf` 的 ID 或关联关系）。
- **底库修改**: 禁止在未经人工审查的情况下，对除了脚本代码字段以外的数据库内容进行写操作。
- **黑盒篡改**: 禁止试图通过反射机制在运行时大规模篡改 PDE/PASE 的系统 Class 逻辑。

> [!CAUTION]
> **表单 Property 风险**：
> 禁止手动或自动写入 `ART*_Form` 表的 `Property` 字段。该字段使用高度特化的自定义复合协议，任何错误的格式写入都会导致 PDE 彻底无法加载该表单。

---

## 2. 授权开发范围 (Whitelist)

AI 助手被允许且仅限操作以下范畴：

- **脚本同步**: 允许通过 `push_to_pde` 向 MS SQL 同步脚本代码字段（如 `ScriptSource`, `PreAction`, `PostAction` 等）。
- **缓存重载**: 允许使用 `clear_cache` 工具清理运行时缓存：
  ```bash
  # 示例调用 (实际通过 MCP 执行)
  clear_cache(target="all")
  ```

---

## 3. 表单开发与同步规范

进行表单级（WebAgenda）开发时，必须遵循以下持久化要求：

1.  **持久化标记**: 推送 `onLoad.js` 时，XML 属性必须包含 `onLoadOrder="1"`。
2.  **同步工具**: 严禁绕过 `push_to_pde` 工具直接操作数据库回写。

---

## 4. 专案隔离与协作 (Isolation)

- **各就其位**: 每次 Pull/Push 必须确认当前的 `PrjID`，严禁跨项目混用修改。
- **冲突保护**: 严禁删除专案目录下的 `.sync_state.json`，它是防覆盖冲突的核心凭证。
- **并发控制**: 当检测到 `[CONFLICT-PUSH]` 错误时，AI 必须停止推送，并建议用户先执行 Pull 同步最新基线。

---
## 5. 组织数据隐私 (Personnel Data Privacy)
 
 鉴于 `agentflow-mcp` 提供了深度的组织架构探测能力，AI 助手必须遵循以下隐私保护准则：
 
 - **最小可见性原则**: 仅在分析流程分派逻辑或验证审批链时使用 `search_org` 和 `get_manager_chain`。
 - **禁止批量导出**: 严格禁止利用工具进行组织架构的“全量爬取”或敏感职级信息的批量导出汇总。
 - **字段敏感性**: 
   - `SignLevel` (签核层级) 与 `JobLevel` (职级) 仅能用于推断代码中的权限逻辑。
   - `Synopsis` 字段通常含有外部系统整合的敏感元数据，除非业务逻辑明确需求，否则不应主动读取。
 - **开发约定**: 所有的成员密码在开发环境下默认为 `adm`。禁止任何脚本尝试修改 `Mem_GenInf` 中的 `Passwd` 字段。
 
 
 ---
 
 ## 6. SSO 认证安全 (SSO & Access Control)
 
 为加速开发调试，`agentflow-mcp` 提供了 `generate_sso_url` 功能，使用时必须严守以下边界：
 
 - **单次验证限制**: 生成的 SSO Key 仅具有约 30 秒的生命周期。仅限用于开发者本人的即时业务验证。
 - **禁止泄露**: 严禁将生成的 SSO URL 发送给非开发人员，或记录在公共知识库、生产环境日志中。
 - **环境匹配**: SSO 链接仅在当前 PDE Bridge 连接的 Web 服务器上生效，严禁试图跨环境（如通过本地生成的 Key 访问生产环境）使用。
 - **审计风险**: 使用 SSO 进入表单后，所有的操作都将记录在 `adm` (或指定的 `loginName`) 名下。请确保操作符合审计要求。
 
 ---
 
 > [!NOTE]
> **JDK 环境要求**：
> 本项目统一使用 `$HOME/.nix-profile` 提供的 Zulu8。请勿试图切换至系统默认 JDK。
