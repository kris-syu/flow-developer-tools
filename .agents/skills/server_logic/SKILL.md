---
name: server_logic
description: Expert skill for developing server-side logic (PASE) within Agentflow BPM process engine. Use this skill when modifying script hooks for Process Nodes (Pro_GenInf), Approval Nodes (Sign_GenInf), or Application Nodes (Iap_GenInf). It covers high-fidelity data access patterns via ServerAPI and MyTask context, database interaction standards, and runtime cache management. Trigger this when a task involves "PASE", "ServerAPI", "Process Hook", "Node Action", or "Server-side script".
---

# Agentflow Server Logic (PASE)

## Usage
Server-side scripts execute within the PASE (Process Application Server Engine). They are triggered by process lifecycle events (PreAction, Action, PostAction) and have access to the full Java-based Server API.

## Core Objects
- **`Server`** (`pe.pase.ServerAPI`): The primary entry point for all server-side operations (queries, updates, logging).
- **`MyTask`** (`pe.pase.Task`): The current execution context, providing access to the TaskInstance, ProcessInstance, and the underlying ArtInstance (form data).
- **`CONTEXT`**: A unified wrapper (if loaded via `com.flowring.shenzhen.Context`) for cross-environment compatibility.

## Safety Rules (CRITICAL)
- **Data Integrity**: Always use `Server.setArtInstance(artIns)` to persist changes made to form data back to the database.
- **SQL Security**: Use parameterized queries with `?` placeholders when using `Database.query()` or `Server.execSQL()` to prevent SQL injection.
- **Action Wrapper**:
    - Form Actions: MUST be wrapped in `{ALL: }`.
    - Sign Node (会签) actions: MUST be wrapped in phase keywords: `{CSANNEX: }`, `{CSAUDIT: }`, `{CSSIGN: }`, or `{CSREVIEW: }`.
    - Process Node (普通节点) actions: **DO NOT** use any wrappers. Write code directly.
- **Sync Reliability**: When pushing code via `push_to_pde`, ensure the PDE Designer state is reset (automated by MCP tool) to avoid design-time inconsistency.

## Common Tasks

### Business Data Access (Real-time)
Avoid relying on synced tables (e.g., `CCFS_DATA`). Always fetch data directly from the ArtInstance for the current task:
```javascript
var artIns = MyTask.getArtInstance();
var dataMap = artIns.getAppDataMap();
var value = dataMap.get("FieldID");

// Update and Persist
artIns.setAppValue("FieldID", "NewValue");
Server.setArtInstance(artIns);
```

### Node Action Standardization
Follow the "Thin Node, Thick Library" principle. Keep hook scripts minimal and delegate business logic to global libraries:
```javascript
loadLibrary("com.project.BusinessService");
try {
    var result = processNodeLogic(MyTask);
} catch (e) {
    Server.addErrLog("[Server][NodeName] Error: " + e);
}
```

### Database Interaction
```javascript
loadLibrary("com.flowring.shenzhen.DB");
var db = Database.share(DB_AF40_MT);
var results = db.query("SELECT Name FROM Mem_GenInf WHERE MemID=?", [memID]);
```

## What Good Looks Like
- **Atomic Operations**: Changes to form data and external databases are consistent.
- **Auditable Logs**: Use `Server.addExeLog` for key business decisions and `addDebugLog` for technical troubleshooting.
- **Performance**: Heavy loops or complex calculations are optimized or moved to background jobs if possible.

## Agent Usage
- **Verification**: Use `test_rhino_code` to verify server logic. Ensure `mockDataMap` reflects the expected state of the form.
- **Post-Sync**: Inform the user and trigger `clear_cache(target: "pase")` after pushing changes to global server properties or global libraries.
- **Diagnostics**: Use `mcp://pde-context/<prjId>` to verify that the node ID and Hook type (Pre/Post) match the intended logic location.