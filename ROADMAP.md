# 🗺️ Agentflow Shadow Project - Roadmap (v30.0 · MCP Native)

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> **ROADMAP.md**
> ---

这是一个持久化的路线图文件，用于跟踪 Agentflow 现代化开发工具链的回溯、现状与未来规划。

---

## 🚀 愿景 (Vision)
构建一个对于 AI 和开发者都"无阻碍"的 Agentflow 开发环境。通过 **MCP (Model Context Protocol)** 原生集成，实现高可靠性的代码推送、原位测试、语义化表单理解与流程可视化。

---

- [x] **v31.0 PDE Script Hash Sync Breakthrough** *(2026-04-24)*
    - 攻克 PDE Action Editor 脚本不可见难题：发现 `ItemScriptImporter` 强依赖 Java `hashCode()` 校验
    - 实现静态 Hash 映射表：`actionPerformed` (-58531824), `openFormAction` (-525836778)
    - 升级 `push_to_pde` 工具链：强制注入经过验证的 Method Hash

## 🔮 近期计划 (Next Steps)

- [ ] **表单 Schema 深化**：`mcp://pde-forms` 支持 `fcomponent.*` 全类名映射，覆盖更复杂的 UI 控件（日期选择、附件上传、多选等）。
- [ ] **SSO 起单工具**：在 MCP Server 中增加 `launch_process` 工具，替代旧版 `debug-cli.py launch --open`，实现一键起单 + SSO URL 生成。
- [ ] **Tomcat Spy 深化**：探索通过 `spy.jsp` 访问 `WebSystem.getWFCI()` 获取更多运行时上下文，增强 PASE 端的 Mock 能力。
- [ ] **自动化回归测试**：利用 `test_rhino_code` + AI 生成针对核心业务逻辑的测试用例套件。
- [ ] **拓扑增强**：`mcp://pde-flows` 加入条件分支标签与审批人标注。

---

## ✅ 已完成里程碑 (Completed)

- [x] **v30.5 Physical Sync & Scaffolding** *(2026-04-22)*
    - 实现 `pull_project` 工具：支持 ES6 真源保护的物理拉取与语义元数据自动重建
    - 实现 `export_project` 工具：支持专案二进制 `.prj` 导出
- [x] **v30.0 MCP Native Architecture** *(2026-04-21)*
    - 完成全文档 MCP-First 改版，废弃旧版 CLI 主导流程
    - `README.md`、`AI_DEVELOPER_SOP.md`、`MCP_SERVER_ROADMAP.md` 全面 MCP 化
    - MCP Server 注册到 `mcp_config.json`，Antigravity 直接拉起

- [x] **v29.5 Spy 微内核双端贯通** *(2026-04-21)*
    - 设计并实现 `SpyCore`（零依赖 Rhino 执行核心、ThreadLocal 日志劫持）
    - `SpyAgent`（PDE Java Agent，HTTP `:10001`）与 `spy.jsp`（Tomcat Servlet）双端部署成功
    - 历经三次 Rhino 古早版本兼容性攻克：`VERSION_ES6`、`initStandardObjects`、`Undefined.instance` 全部通过反射兼容
    - MCP Server `PDEBridge` 从 TCP Socket 全面迁移至 HTTP JSON 契约
    - `test_rhino_code` 彻底重构：内部异常不再 catch，直接由 SpyCore 捕获返回结构化 Rhino 错误

- [x] **v28.0 MCP Server 初版上线** *(2026-04-20)*
    - 实现 `push_to_pde`、`test_rhino_code`、`sql_query`、`clear_cache`、`list_projects`、`ping` 六大工具
    - 集成 Babel ES6→ES3 降级管道与 Source Map 生成
    - 建立 `mcp://pde-scripts`、`mcp://pde-flows`、`mcp://pde-forms`、`mcp://pde-context` 四大资源协议
    - Shadow FS 双写机制落地，`.mcp_metadata/` 作为 ES6 源码存档真源

- [x] **v26.5+ Organizational Inspection & SQL Bridge**
    - 通过 `SQLManager` 实现高稳定性 Java 桥接
    - 组织架构递归追踪 (`org up`)

- [x] **v25.0 SSO 穿透革命**
    - 解决 `eform.do` 500 NPE 报错（根任务 vs 子任务区分）
    - 实现"一键物化"：自动寻找子任务并确认 `ArtInstance` 非空
    - 高保真还原 `SecurityURL.encode` 加密令牌

- [x] **Phase 1: Toolchain Modernization**
    - 统一 `dev-cli`，建立高保真 RMI 桥接，移除旧版 `db_explorer`
    - Cache & Sync Control：`PDE/PASE/Tomcat` 全链路缓存清理

---

## 📝 开发日志 (Development Log)

- *2026-04-24*: **PDE Hash Sync Breakthrough**。彻底解决 PDE 脚本“入庫可见但 UI 不可见”的幽灵 Bug。通过对 `ItemScriptImporter.setupCurrentMethod` 的逆向分析，确认了 XML `hash` 属性与 JVM 反射 `hashCode` 的硬校验逻辑，并将其固化为 MCP 静态模板。
- *2026-04-21*: **MCP Native v30.0**。完成所有文档的 MCP-First 改写。Spy 双端贯通，Tomcat 古早 Rhino 版本全系兼容性问题全部攻克。
- *2026-04-20*: **Spy 微内核大战**。先后攻克 `VERSION_ES6`（不支持）、`initStandardObjects` 签名突变（动态反射发现）、`Undefined.instance`（换用 `Context.getUndefinedValue()`）、`javaToJS` 签名断代（反射降级）四大 Rhino 兼容性天堑。
- *2026-04-20*: **MCP Server 上线**。完成 M1~M4 全工具验证，Babel 降级管道、Source Map 反溯正常运行。
- *2026-04-16*: **Doc Integrity Crisis resolved**。文档全量回滚，工作区安全加固。
- *2026-04-16*: **Core Breakthrough**。`debug-cli.py test` 实现远端 Rhino 执行，验证 Mock 注入机制。
- *2026-04-16*: **SSO Breakthrough**。发现 `MEMC_` 前缀问题，Root Task 穿透逻辑实现。

---
*由 Antigravity AI 维护，作为跨 Session 的全局持久化上下文。*
*Last Updated: 2026-04-21 · v30.0 MCP Native*
