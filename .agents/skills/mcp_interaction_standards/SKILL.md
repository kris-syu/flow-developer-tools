---
name: mcp_toolchain_standards
description: Expert skill for efficiently interacting with the Agentflow MCP toolchain (agentflow-mcp). Use this skill when managing the project lifecycle, performing synchronization, or configuring the development environment. It defines the "AI-Native" way to perform operations, prioritizing token efficiency, structured output, and atomic state transitions between the local workspace and the PDE/PASE engine. Trigger this when a task involves "MCP tool", "Toolchain standards", "Sync logic", "Token optimization", or "PDE Bridge".
---

# Agentflow MCP Toolchain Standards

## Usage
The `agentflow-mcp` server is the primary interface between the AI and the Agentflow runtime. All actions—code push, caching, testing, and querying—must be performed through MCP tool calls to ensure consistency and auditability.

## Safety Rules (CRITICAL)
- **MCP-First**: All environment interaction must be conducted through official MCP tools to ensure consistency and auditability.
- **Dual-Control Invariant**: All code modifications are a two-step process: (1) Local edit in `./projects`, (2) `push_to_pde` to synchronize with the database.
- **Micro-Kernel Isolation**: Runtime commands are forwarded via the PDE Bridge. Never attempt to touch the core JVM directly; always use the provided MCP tools.

## Common Tasks

### Physical Project Scaffolding
- **`pull_project`**: Use this to download a project from PDE into the local `./projects` directory.
- **ES6 Source Protection**: `pull_project` will **never** overwrite a matching ES6 file. It only pulls missed files or overwrites untracked ones.
- **`export_project`**: Use this to generate a `.prj` binary package for backups.

### Token Optimization (AI Interaction)
- **Structured Output**: Favor JSON or YAML output over verbose plain text.
- **Summary-First**: In large sync operations, only report changed items and statistics.
- **Silent Mode**: Use silent or quiet flags in automated sub-tasks to reduce context bloat.

### Branded Interaction
- **Hyphenation**: Use `-` as a separator for sub-commands and tool parameters (e.g., `agentflow-mcp`).
- **Standardized Naming**: All tool names and parameters must be lowercase and descriptive.

### Progressive Discovery
- **Discovery Routine**: When entering a new project context, follow the `Discovery -> Survey -> Dev -> Verify -> Sync` pipeline defined in the SOP.
- **Instructional Feedback**: When a tool fails due to missing arguments, provide a corrective suggestion (e.g., "Expected prjId, did you mean 'Project_A'?") rather than a stack trace.

## What Good Looks Like
- **Atomic Sync**: Local state and PDE state are always in harmony after a `push_to_pde`.
- **Minimal Context Usage**: The agent performs deep exploration using specialized resources (`mcp://pde-doc/...`) rather than bulk-reading thousands of lines.
- **High-Fidelity Feedback**: Error reports include Source Map references to the original ES6+ source code.

## Agent Usage
- **Self-Correction**: If you find yourself guessing method signatures, stop and call `search_pase_docs` or `search_wfci_docs`.
- **Pre-emptive Verification**: Always suggest `test_rhino_code` before committing a push to a production-like environment.
- **Rebuild Awareness**: If an MCP tool returns an error related to its schema, suggest `mcp_rebuild_server` to refresh the tool definitions.
