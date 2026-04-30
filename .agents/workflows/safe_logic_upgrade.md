---
description: 执行线上代码的安全重构、原子化验证与同步入库。
---

# Workflow: 逻辑重构与安全升级 (Safe Logic Upgrade)

## 触发场景
- 当需要对现有业务逻辑进行功能增加、Bug 修复或性能优化时。
- 当需要将旧版 JS 代码升级为现代 ES6 风格（自动 Babel 降级）时。

## 执行步骤

### 1. 现场保护 (Baseline)
- 使用 `pull_project` 同步最新线上脚本到本地。
- 确保本地 ShadowFS 状态为最新。

### 2. 本地重构
- 在本地编辑 `.js` 文件。
- **强制约束**: 遵守 `COMMON_DEV_SKILLS.md` 中的 Rhino 兼容性底线（例如：不使用 `async/await`）。

### 3. 远程原子测试 (Pre-flight)
**工具**: `execute_pase_script` 或 `execute_pde_script`
- 将新逻辑分块或全量发送至远程测试。
- 注入模拟的上下文环境。
- **确认无误**: 看到执行结果正确且无 Error。

### 4. 同步与刷效 (Sync & Refresh)
**工具**: `push_to_pde`
- 执行物理同步。
- **工具**: `clear_cache`
- 根据修改范围，清理 `pase` 或 `tomcat-form` 缓存。

### 5. 最终验证
- 再次执行 `execute_pase_script` 确认推送后的线上版本行为与预期一致。

---
> [!IMPORTANT]
> **AI 行为准则**: 每次 `push_to_pde` 后必须紧跟 `clear_cache`，否则用户的 Web 端可能仍旧运行旧代码。
