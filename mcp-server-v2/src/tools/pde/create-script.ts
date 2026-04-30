// src/tools/pde/create-script.ts
import { z } from "zod";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { ShadowFS } from "../../core/shadow-fs.js";
import { 
  getProcessScriptName, getFormLevelScriptName, getComponentScriptName,
  PROCESS_NODE_HOOKS, FORM_LEVEL_BROWSER_HOOKS, FORM_LEVEL_RHINO_HOOKS
} from "../../core/naming-rules.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

export function registerCreateScript(server: McpServer, shadow: ShadowFS, checkHealth: () => void) {
  server.tool(
    "create_script",
    "在本地项目中创建新的脚本文件（遵循 v4 命名规范）。",
    {
      projectName: z.string().describe("项目名称"),
      section: z.enum(["表單", "應用程式", "流程"]).describe("专案区域"),
      artName: z.string().describe("具体的表单/应用/流程名"),
      componentId: z.string().describe("组件名或节点名"),
      event: z.string().describe("事件名"),
      type: z.enum(["rhino", "browser"]).describe("环境类型")
    },
    async ({ projectName, section, artName, componentId, event, type }) => {
      checkHealth();
      return await executeCreateScript({ projectName, section, artName, componentId, event, type }, shadow);
    }
  );
}

export async function executeCreateScript(params: any, shadow: ShadowFS) {
  const { projectName, section, artName, componentId, event, type } = params;
  let fileName = "";
  if (section === "流程") {
    const hook = event === "action" ? "autoAction" : event;
    if (!PROCESS_NODE_HOOKS.has(hook)) throw new Error(`Invalid process event: ${event}`);
    fileName = getProcessScriptName(hook);
  } else {
    const isForm = componentId.toLowerCase() === "form";
    if (isForm) {
      const isValid = type === "rhino" ? FORM_LEVEL_RHINO_HOOKS.has(event) : FORM_LEVEL_BROWSER_HOOKS.has(event);
      if (!isValid) throw new Error(`Invalid form event: ${event}`);
      fileName = getFormLevelScriptName(event);
    } else {
      fileName = getComponentScriptName(componentId, event);
    }
  }

  const localPath = shadow.uriToLocalPath({ project: projectName, artifactType: section, nodePath: artName, itemName: componentId.toLowerCase() === "form" ? undefined : componentId, hook: event });
  if (await shadow.readIfExists(localPath)) return { content: [{ type: "text" as const, text: `Exists: ${localPath}` }] };

  const code = type === "rhino" ? `/**\n * @runtime Rhino\n */\n(function() {\n})();` : `// Browser script`;
  await fs.mkdir(path.dirname(localPath), { recursive: true });
  await fs.writeFile(localPath, code, "utf-8");
  await shadow.initializeSyncLog(projectName, localPath, code);

  return { content: [{ type: "text" as const, text: `✅ Created: ${path.relative(shadow.getProjectRoot(projectName), localPath)}` }] };
}
