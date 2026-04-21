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

### Persistent Invariants
- **onLoad Integrity**: For Form `onLoad` scripts, the meta-property `onLoadOrder="1"` must be present in the target PDE property to prevent design-time `NumberFormatException`.

## Common Tasks

### Scaffolding & Bootstrapping
- **`pull_project`**: The primary tool to materialize a project's physical directory structure and scripts. It respects local ES6 source code and will not overwrite synced files.
- **Sync Routine**: `Pull (Get Baseline) -> Edit (ES6) -> Test (Rhino Eval) -> Push (Babel ES3)`.

### Library Management
| Method | Target | Local Path |
| :--- | :--- | :--- |
| **`#include Name;`** | Form Library | `表單/<Form>/__lib__/<Name>.js` |
| **`loadLibrary("pkg")`** | Global Library | `library/` |

### Context Compatibility (Server/Client)
Use the following pattern for code intended to run on both PASE (Server) and Tomcat (Client):
```javascript
loadLibrary("com.flowring.shenzhen.Context");
var CONTEXT = getContext(); 
// CONTEXT_TYPE will be "Server" or "Client"
```

### Complex DataMap Handling (Vector<HashMap>)
When initializing tables or sub-forms:
```javascript
var vec = new java.util.Vector();
var row = new java.util.HashMap();
row.put("FieldID", "Value");
vec.add(row);
dataMap.put("table_field", vec);
```

## What Good Looks Like
- **Logging**: All critical operations include a contextual log header: `[Project][Node][TaskID]`.
- **Fault Tolerance**: Business logic is wrapped in `try-catch` with `CONTEXT.addErrLog`.
- **Synchronization**: Local `.js` files use ES6+ but avoid `async/await` (which MCP cannot down-level).

## Agent Usage
- **Validation**: Use `test_rhino_code` to verify logic before pushing.
- **Sync**: Always prompt to `clear_cache` (target: "tomcat-form") after pushing UI logic.
- **Diagnostics**: Combine `sql_query` with `addDebugLog` for deep runtime observation.