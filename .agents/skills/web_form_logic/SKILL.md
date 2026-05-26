---
name: web_form_logic
description: Expert skill for developing Web (Tomcat Server) and Browser (Client Page) logic. Web tier (Tomcat) handles Form-level Actions (openFormAction, preAction) and Component Actions (ActionPerformed) using FormAPI/ClientAPI and supports loadLibrary/#include. Browser tier (Page) handles UI events (on*), postJavaScript, and DOM manipulation in a pure Modern JS environment (No business APIs). Trigger this when a task involves "FormAPI", "onLoad", "ActionPerformed", "postJavaScript", or "UI validation".
---

# Agentflow Web (Tomcat) & Browser (Page) Logic

Logic in this tier is split between:
1. **Web (Tomcat Server / Client)**: Executes on the form server (Rhino ES3). Handles all Form-level Actions (`preAction`, `openFormAction`, `openFormUIAction`) and Component Actions (`ActionPerformed`). Default APIs: `FormAPI` (as `Form`), `ClientAPI` (as `Client`). Supports `loadLibrary` and `#include`.
2. **Browser (Client Page / Page)**: Executes in the user's browser (Modern JS). Handles UI events (`on*`), `postJavaScript`, and DOM dynamics. **NO** PASE/WFCI APIs available.

- **`Form`** (`pe.pase.FormAPI`): **WEB ONLY** (Tomcat). Used in `openFormAction`, `preAction`, and `ActionPerformed`.
- **`Client`** (`pe.pase.ClientAPI`): **WEB ONLY** (Tomcat). Used for organizational lookups.

## Safety Rules (CRITICAL)
- **Naming Convention**: Field IDs in scripts MUST match those defined in `fields.yaml` (e.g., `txtAppNo`, `cboType`). DO NOT use default IDs.
- **Action Wrapper**: All form-level actions MUST be wrapped in `{ALL:\n ... \n}`. No spaces allowed between `{` and `ALL:`.
- **Sync Reliability**: For `onLoad` scripts, the property `onLoadOrder="1"` is mandatory in the PDE definition to prevent design-time crashes.
- **Cache Management**: Always trigger `clear_cache(target: "tomcat-form")` after pushing changes to see them in the **Browser (Client Page)**.

## Common Tasks

### UI Component Manipulation
```javascript
// Get/Set values
var type = Form.getFieldValue("cboType");
Form.updateFieldValue("txtStatus", "Processing...");

// Visibility and Editability
Form.setVisible("btnSubmit", (type === "Urgent"));
Form.setEditable("txtNote", true);
```

### Form Event Hooks
- **`onLoad.js`**: **Browser (Page)**. Native window event. **NO** FormAPI access.
- **`postJavaScript.js`**: **Browser (Page)**. Runs after DOM is ready. **NO** FormAPI access.
- **Component Actions**:
    - `ActionPerformed`: **Web (Tomcat)**. Triggered by button clicks/actions.
    - `on*` (e.g., onclick): **Browser (Page)**. Native browser events.

### Data Validation Standard
Avoid fragmented alerts. Use the built-in validation message system:
```javascript
function validateForm() {
    if (!Form.getAppValue("txtRequired")) {
        Form.addDataInvalidMsg("Required field is empty!");
        return false;
    }
    return true;
}
```

### Table (Tablebeans/Subforms) Manipulation
Access columns using the `tabID.colID` notation as specified in the form metadata:
```javascript
var tableData = Form.getAppValue("tabDetails");
// Logic for iterating or updating child tables
```

## What Good Looks Like
- **Responsive UI**: Interactive elements respond instantly to state changes.
- **Standardized Libraries**: Shared UI logic is placed in `__lib__` and referenced via `#include`.
- **Informative Feedback**: Validation errors are clear and guide the user to the correct field.

## UI Orchestration Patterns (openFormUIAction)

### Running State Check
```javascript
importPackage(Packages.pe.pase);
var running = Task.TASK_STATE_RUNNING.equals(task.getTaskState())
    || Task.TASK_STATE_READY.equals(task.getTaskState())
    || Task.TASK_STATE_SUSPENDED.equals(task.getTaskState());
```
- `running == true` → 可編輯
- `running == false` (completed/canceled) → 全唯讀、req label 隱藏

### Panel-Level Editability
```javascript
Form.getComponent("pnlContent").setEnabled(running);
// Disabling a panel auto-disables all child components (Agentflow internal inheritance)
```
- **規律**: `panel.setEnabled(false)` 自動繼承到所有子元件，無需逐個禁用
- **策略**: 先全部禁用，再根據 node ID 逐步啟用對應面板

### Required Star Label Management
以 `req` 為前綴命名必填標籤（如 `reqActName`），使用 `showReqForPanel(panelName)`：
```javascript
function showReqForPanel(panelName) {
    if (!running) { return; }
    var reqMap = { "pnlContent": ["reqActName", "reqCategory"] };
    var reqs = reqMap[panelName];
    if (reqs == null) { return; }
    for (var i = 0; i < reqs.length; i++) {
        var c = Form.getComponent(reqs[i]);
        if (c != null) { c.setVisible(true); }
    }
}
```

### Batch Component Processor (cmpBatProcessor)
`com.flowring.shenzhen.client.FormUtils` 提供：
```javascript
cmpBatProcessor(
    function(component) { return component.getName().startsWith("lblRequired_"); },
    function(component) { component.setVisible(false); }
);
```
- 參數1: filter (component + type)
- 參數2: processor (action)
- 應用: 批量隱藏/禁用符合命名規則的元件

### Form Height Auto-Collapse (postJavaScript)
```javascript
$().ready(function() {
    var bottom = 0;
    $('.panelcmp[name^="pnl"]').each(function(i, p) {
        bottom = Math.max(bottom, p.getBoundingClientRect().bottom);
    });
    $("#ITEM1").height(bottom + 8);
    window.frameElement.height = bottom + 10;
});
```
- 隱藏 panel 的 `getBoundingClientRect()` 返回 0，自動排除

## Agent Usage
- **Verification**: Use `execute_pase_script` (target: tomcat) to verify logic.
- **Synchronization**: Use `push_to_pde` to inject code. The `resourceUri` must follow the format: `projects/{projectName}/表單/{artName}/[rhino|browser]/[event].js`.
- **SSO Testing**: Use `generate_sso_url` to create a test entry point for manual UI verification.