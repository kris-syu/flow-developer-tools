---
name: web_form_logic
description: Expert skill for developing client-side form logic (WebAgenda) within the Agentflow BPM interface. Use this skill when modifying script hooks for Forms (Art_Form), including onLoad, postJavaScript, and Component Actions. It covers UI manipulation via FormAPI, organization queries via ClientAPI, and complex table (Tablebean) handling. Trigger this when a task involves "WebAgenda", "FormAPI", "onLoad script", "Component Action", "UI validation", or "Client-side script".
---

# Agentflow Web Form Logic (WebAgenda)

## Usage
Client-side scripts execute within the WebAgenda (Tomcat) environment. They manage user interaction, UI visibility, data validation, and real-time computation within a business form.

## Core Objects
- **`Form`** (`pe.pase.FormAPI`): The central entry point for UI manipulation. Used to get/set field values, toggle visibility, and trigger validations.
- **`Client`** (`pe.pase.ClientAPI`): Used for organizational lookups (users, roles, departments) from the client-side context.

## Safety Rules (CRITICAL)
- **Naming Convention**: Field IDs in scripts MUST match those defined in `fields.yaml` (e.g., `txtAppNo`, `cboType`). DO NOT use default IDs.
- **Action Wrapper**: All form-level actions MUST be wrapped in `{ALL:\n ... \n}`. No spaces allowed between `{` and `ALL:`.
- **Sync Reliability**: For `onLoad` scripts, the property `onLoadOrder="1"` is mandatory in the PDE definition to prevent design-time crashes.
- **Cache Management**: Always trigger `clear_cache(target: "tomcat-form")` after pushing changes to see them in the browser.

## Common Tasks

### UI Component Manipulation
```javascript
// Get/Set values
var type = Form.getAppValue("cboType");
Form.setAppValue("txtStatus", "Processing...");

// Visibility and Editability
Form.setVisible("btnSubmit", (type === "Urgent"));
Form.setEditable("txtNote", true);
```

### Form Event Hooks
- **`onLoad.js`**: Primary initialization script. Sets initial UI states and populates dropdowns.
- **`postJavaScript.js`**: Runs after DOM is ready. Used for advanced HTML/CSS injections.
- **Component Actions**: Triggered by value changes (e.g., `txtPrice_onChanged.js`).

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

## Agent Usage
- **Verification**: Use `test_rhino_code` to verify the logic. Provide a `mockDataMap` that mimics the form's field structure.
- **Synchronization**: Use `push_to_pde` to inject the code. Ensure the `resourceUri` follows the pattern `mcp://pde-scripts/<prj>/表單/<form>/...`.
- **SSO Testing**: After pushing, generate a test entry point using `generate_sso_url` to manually verify the UI behavior if needed.