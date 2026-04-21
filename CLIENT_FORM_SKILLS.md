# 📱 Agentflow 客户端 (WebAgenda) 表单开发技巧

> [!IMPORTANT]
> **SSOT 导航锚点**：[README.md](README.md) -> [COMMON_DEV_SKILLS.md](COMMON_DEV_SKILLS.md) -> **CLIENT_FORM_SKILLS.md**
> ---

# 📱 Agentflow 客户端/表单开发技能规范
本指南专注于 **客户端运行时 (Tomcat/WebAgenda)** 的开发，适用于 `Art_Form` (表单) 的交互逻辑。


## 1. 核心全局对象

- **`Client`** (pe.pase.ClientAPI): 组织架构查询、组织单位及系统级工具。

- **`Form`** (pe.pase.FormAPI): **UI 操作的核心入口。** 用于控制组件属性、表单状态及数据校验。


## 2. 表单事件钩子 (Hooks)
位于 `表單/<表单名>/` 目录下的核心文件：

- **`onLoad.js`**: 表单启动加载时的逻辑（HTML/JS）。

- **`postJavaScript.js`**: 页面 DOM 加载完成后的注入逻辑。

- **组件 Action**: 组件值变更触发的逻辑（如 `cboType_onChanged.js`）。


## 3. UI 组件控制
由于 PDE 生成的控件名极其特化，编写代码前务必查阅 `fields.yaml`。

- **获取/设置组件值**:
    ```javascript
    var val = Form.getAppValue("txtID");
    Form.setAppValue("txtID", "NewValue");
    ```

- **控制组件状态 (可见性/编辑性)**:
    ```javascript
    Form.setVisible("btnSubmit", false); // 隐藏按钮
    Form.setEditable("txtNote", true);   // 设为可编辑
    ```


## 4. 复杂校验与标准化
避免使用过于复杂的临时模式，优先使用标准的表单校验流程。

- **标准化校验模式**:
    ```javascript
    function validateForm() {
        if (!Form.getAppValue("txtRequired")) {
            Form.addDataInvalidMsg("必填项不能为空！");
            return false;
        }
        return true;
    }
    ```


## 5. 表单级函式库 (`__lib__`)
在**同一张表单**内被多个组件 Action 复用的逻辑，应放入 `__lib__/` 目录下。

- 引用方式：`#include CommonLogic;`

- **特性**：代码会按原样展开。因此尽量保持这些库仅包含简单的 UI 联动逻辑，避免放入沉重的业务计算。


## 6. 表格组件 (Tablebeans) 技巧
操作子表格数据：
```javascript
var table = Form.getAppValue("tabDetails");
// 根据 fields.yaml 中定义的 tabName.ColumnID 语法访问列数据
```

---


## 7. 高保真同步规范 (Modern Sync Patterns)
通过 `push_to_pde` 工具同步表单代码时，AI 助手必须遵循：

- **Payload 无限制**：利用 MCP Bridge 传输机制，复杂表单的 `onLoad` 代码可一次性完整写入。

- **持久化约束**：在表单 `Property` 中更新 `onLoad` 时，确保 XML 包含 `onLoadOrder="1"`。

- **状态同步**：Push 成功后，自动执行 `clear_cache(target: "tomcat-form")` 以观察实时效果。

---

*参考：使用 `pase-doc methods pe.pase.FormAPI` 获取完整方法列表。*