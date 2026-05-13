---
name: common_development
description: Expert skill for developing JavaScript logic within the Agentflow BPM environment (Rhino Engine/ES3). Use this skill when writing, refactoring, or debugging scripts for Nodes (Server) or Forms (Client). It mandates strict adherence to the limitations of the ancient Rhino engine (circa 2000s) to prevent runtime crashes and ensures correct library loading, logging, and dataMap management. Trigger this when a task involves "Rhino", "ES3", "JS development", "Context", or "Library inclusion".
---

# Agentflow Common Development

## Usage
Agentflow scripts run on an ancient Java Rhino engine. Although the MCP Server allows local ES6+ authoring via Babel, the final payload and runtime capabilities must respect the ES3-era limitations of the target environment.

## Safety Rules (CRITICAL)

### Rhino Engine Compatibility (Ancient / ES3)
- **Variable Declaration**: Only `var` is allowed. Forbidden: `const`, `let`.
- **Function Syntax**: Forbidden: arrow functions `() => {}`. Use `function name() {}`.
- **Strings**: No template literals. Use strict string concatenation `+`.
- **Object/Array**: No destructuring, no spread operator `...`.
- **Array Methods**: Forbidden: `forEach`, `map`, `filter`, `reduce` (unless polyfilled).
- **JSON**: No native `JSON` object. Use `com.flowring.shenzhen.shim.JSON.parse()` and `JSON.stringify()`.
- **String Comparison**: Forbidden `===` / `!==`. Always use `.equals()` / `.equalsIgnoreCase()`. Rhino may return Java String or JS String, `===` always returns `false`.
- **loadLibrary in Form ScriptLibrary**: `loadLibrary` must be placed **inside** each function that uses it. Never place at the top level of a `FScriptLibrary$*.js` file—top-level `loadLibrary` in ScriptLibrary is ineffective.

### API & Component Usage (Strict Verification)
- **Documentation First**: Before using any `FormAPI`, `ServerAPI`, or `fcomponent` method, you **MUST** use the **Agentflow-Doc** server. Run `search_docs` or `inspect_doc` (specifying `ns: pase|wfci`) to verify the exact method signature. Never rely on general memory.
- **getComponent Rule**: Always use the **Access Name** (e.g., `tblReason`) as the parameter for `Form.getComponent()`. Never use ITEM ID (e.g., `ITEM4`). Verify names in `fields.yaml`.
- **Cross-Reference**: Before implementing new logic, search for similar patterns in the following **Trusted Resources**:
  - **Libraries/Packages**: `com.flowring.shenzhen` (Core), `com.carrefour.pspo` (商品預購預售), `com.carrefour.ccfs` (客戶意見表), `com.carrefour.sup` (補點申請).
  - **Projects**: `商品預購預售` (NOT 預購預售維護及排程), `客戶意見表`, `客戶意見表維護專案`, `客戶意見表排程`, `客戶意見分析報表`.

### Environment Segregation & Permissions

- **PASE (Server Engine / Server)**:
    - **Host**: Backend Engine.
    - **Environment**: Rhino ES3.
    - **APIs**: `ServerAPI` (as `Server`), `MyTask`. Supports `loadLibrary`.
    - **Scope**: Node-level Actions (Pro/Sign/IAP), background tasks.

- **Web (Tomcat Server / Client)**:
    - **Host**: Middleware Server.
    - **Environment**: Rhino ES3.
    - **APIs**: `ClientAPI` (as `Client`), `FormAPI` (as `Form`). Supports `loadLibrary` & `#include`.
    - **Scope**: Form-level Actions (`openFormAction`), Component Actions (`ActionPerformed`).

- **Browser (Client Page / Page)**:
    - **Host**: User Browser.
    - **Environment**: Modern JS (ES6+).
    - **APIs**: Native `window`, `document`. **NO** business APIs (No `Form`, `Client`, `Server`).
    - **Scope**: UI events (`on*`), `postJavaScript`, DOM manipulation.

### Persistent Invariants
- **Database Standards**: 
    - Business tables reside in `AF40_MT`.
    - **Global Connection**: Use full path `AF40_MT.dbo.[Table]`.
    - **SessionConnection**: Use `Database.once("AF40_MT")`. No full path needed as it is bound via `AF_DBServer`.
    - **Reuse**: Mandatory reuse of `com.flowring.shenzhen.DB` library.
- **onLoad Integrity**: Meta-property `onLoadOrder="1"` is required in PDE to prevent `NumberFormatException`.
- **Start Node Semantic**: Links from START to the first node use `trigger_state: Initialization`.

## Data Interaction Pattern
- **Preloading Data**: Must occur in `openFormAction` (**Web (Tomcat)**) using `Form.setAppValue("field", value)`.
- **Saving Data**: Must occur in button `ActionPerform` (**PASE (Server Engine)**) using `Form.getAppValue("field")` and database update.

## What Good Looks Like
- **Logging**: Include contextual header `[Project][Node][TaskID]`.
- **Fault Tolerance**: Wrap business logic in `try-catch` with `CONTEXT.addErrLog`.
- **Keywords**: Use `obj["delete"]()` instead of `obj.delete()` to avoid parser conflicts.

## Agent Usage
- **Validation**: Use `execute_pase_script` (target: pase) or `execute_pde_script` to verify logic before pushing.
- **Sync**: Always run `clear_cache` (target: "tomcat-form") after pushing UI logic.
- **Diagnostics**: Use `sql_query` to verify data state after Rhino actions.