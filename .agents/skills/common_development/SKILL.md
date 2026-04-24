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

### Environment Segregation & Permissions
- **Rhino Environment** (e.g., `ActionPerform`, `openFormAction`):
    - **Host**: Tomcat / PASE Server.
    - **Permissions**: Full access to `PASE API` (Form, Server, Database), `dataMap`, `SessionConnection`, and `java.*`.
    - **Usage**: Mandatory for all database operations, complex validations, and initial form data population.
- **Browser Environment** (e.g., `onclick`, `onLoad`):
    - **Host**: User Browser.
    - **Permissions**: **No** access to `FormAPI` (the `Form` object is undefined). **No** access to database or `loadLibrary`.
    - **Standard Access**: Use the **`DynamicForm`** object to access and modify form fields.
    - **Usage**: Strictly for UI interactions, animations, and immediate client-side feedback.

### Persistent Invariants
- **Database Standards**: 
    - Business tables reside in `AF40_MT`.
    - **Global Connection**: Use full path `AF40_MT.dbo.[Table]`.
    - **SessionConnection**: Use `Database.once("AF40_MT")`. No full path needed as it is bound via `AF_DBServer`.
    - **Reuse**: Mandatory reuse of `com.flowring.shenzhen.DB` library.
- **onLoad Integrity**: Meta-property `onLoadOrder="1"` is required in PDE to prevent `NumberFormatException`.
- **Start Node Semantic**: Links from START to the first node use `trigger_state: Initialization`.

## Data Interaction Pattern
- **Preloading Data**: Must occur in `openFormAction` (Rhino) using `Form.setAppValue("field", value)`.
- **Saving Data**: Must occur in button `ActionPerform` (Rhino) using `Form.getAppValue("field")` and database update.

## What Good Looks Like
- **Logging**: Include contextual header `[Project][Node][TaskID]`.
- **Fault Tolerance**: Wrap business logic in `try-catch` with `CONTEXT.addErrLog`.
- **Keywords**: Use `obj["delete"]()` instead of `obj.delete()` to avoid parser conflicts.

## Agent Usage
- **Validation**: Use `test_rhino_code` to verify logic before pushing.
- **Sync**: Always run `clear_cache` (target: "tomcat-form") after pushing UI logic.
- **Diagnostics**: Use `sql_query` to verify data state after Rhino actions.