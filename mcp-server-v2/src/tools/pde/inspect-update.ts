// src/tools/pde/inspect-update.ts
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";
import { TemplateEngine } from "../../core/template-engine.js";

const COMPONENT_SAFETY_RULES: Record<string, "SAFE" | "CAUTION" | "RISK"> = {
  "text": "SAFE",
  "UTF-8text": "SAFE",
  "name": "SAFE",
  "synopsis": "SAFE",
  "visible": "SAFE",
  "editable": "SAFE",
  "bounds": "SAFE",
  "limitFileCount": "SAFE",
  "limitFileSize": "SAFE",
  "limitAllFileSize": "SAFE",
  "attachedFileTypeList": "SAFE",
  "attachedFileTypeRestrict": "SAFE",
  "taborder": "SAFE",
  "tooltip": "SAFE",
  "isJsp": "CAUTION", 
  "dbtype": "RISK",   
  "dbsize": "RISK",   
  "id": "RISK",       
  "parent": "RISK",   
  "flowScript": "CAUTION"
};

const SAFETY_RULES: Record<string, "SAFE" | "CAUTION" | "RISK"> = {
  ...COMPONENT_SAFETY_RULES,
  "name": "CAUTION", 
  "id": "RISK",
  "parentID": "RISK",
  "type": "RISK"
};

export function registerInspect(server: McpServer, bridge: PDEBridge, templates: TemplateEngine, checkHealth: () => void) {
  server.tool(
    "inspect_artifact",
    "深度探测组件、表单、应用或流程的所有原始属性，并提供修改安全性建议",
    {
      projectName: z.string().describe("专案名称"),
      type: z.enum(["Component", "Form", "Process", "Application"]).optional().default("Component").describe("对象类型"),
      artName: z.string().describe("对象名称（表单名、流程名或应用名）"),
      itemID: z.string().optional().describe("组件 ID 或名称 (仅 Component 类型需要)")
    },
    async (params) => {
      checkHealth();
      return await executeInspectArtifact(params, bridge, templates);
    }
  );
}

export function registerUpdate(server: McpServer, bridge: PDEBridge, templates: TemplateEngine, checkHealth: () => void) {
  server.tool(
    "update_property",
    "更新对象（组件、表单、应用等）的特定属性。执行后会自动保存专案并刷新 PDE。",
    {
      projectName: z.string().describe("专案名称"),
      type: z.enum(["Component", "Form", "Process", "Application"]).optional().default("Component").describe("对象类型"),
      artName: z.string().describe("对象名称"),
      itemID: z.string().optional().describe("组件 ID 或名称 (仅 Component 类型需要)"),
      key: z.string().describe("属性键名"),
      value: z.string().describe("属性值")
    },
    async (params) => {
      checkHealth();
      return await executeUpdateProperty(params, bridge, templates);
    }
  );
}

export async function executeInspectArtifact(
  params: { projectName: string; type: string; artName: string; itemID?: string },
  bridge: PDEBridge,
  templates: TemplateEngine
) {
  const { projectName, type, artName, itemID } = params;
  let templateName = "";
  let templateParams: any = { PROJECT_NAME: projectName };

  switch (type) {
    case "Component":
      if (!itemID) throw new Error("Component 类型必须提供 itemID");
      templateName = "inspect-item.js";
      templateParams.ART_NAME = artName;
      templateParams.ITEM_ID = itemID;
      break;
    case "Form":
    case "Application":
      templateName = "inspect-artifact.js";
      templateParams.ART_NAME = artName;
      break;
    case "Process":
      templateName = "inspect-node.js";
      templateParams.NODE_NAME = artName;
      break;
    default:
      throw new Error(`不支持的类型: ${type}`);
  }

  const script = templates.render(templateName, templateParams);
  const res = await bridge.execute(script);
  if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");

  const props = JSON.parse(res.value || "{}");
  if (props.error) throw new Error(props.error);

  const report = Object.keys(props).map(key => {
    const safety = SAFETY_RULES[key] || "CAUTION";
    return {
      key,
      value: props[key],
      safety,
      advice: safety === "SAFE" ? "✅ 安全" : (safety === "RISK" ? "⚠️ 高风险" : "❔ 谨慎")
    };
  });

  const targetLabel = itemID ? `${artName}.${itemID}` : artName;
  return {
    content: [{
      type: "text" as const,
      text: `🔍 [${type}] ${targetLabel} 属性报告:\n\n` + 
            report.map(r => `[${r.safety}] ${r.key}: ${r.value} (${r.advice})`).join("\n")
    }]
  };
}

export async function executeUpdateProperty(
  params: { projectName: string; type: string; artName: string; itemID?: string; key: string; value: string },
  bridge: PDEBridge,
  templates: TemplateEngine
) {
  const { projectName, type, artName, itemID, key, value } = params;
  
  const safety = SAFETY_RULES[key] || "CAUTION";
  if (safety === "RISK") {
    throw new Error(`拒绝操作：属性 '${key}' 被标记为 [RISK]（高风险），出于安全考虑请在 PDE GUI 中手动修改。`);
  }

  let templateName = "";
  let templateParams: any = { 
    PROJECT_NAME: projectName,
    PROP_KEY: key,
    PROP_VALUE: value
  };

  switch (type) {
    case "Component":
      if (!itemID) throw new Error("Component 类型必须提供 itemID");
      templateName = "update-item.js";
      templateParams.ART_NAME = artName;
      templateParams.ITEM_ID = itemID;
      break;
    case "Form":
    case "Application":
      templateName = "update-artifact.js";
      templateParams.ART_NAME = artName;
      break;
    case "Process":
      templateName = "update-node.js";
      templateParams.NODE_NAME = artName;
      break;
    default:
      throw new Error(`不支持的类型: ${type}`);
  }

  const script = templates.render(templateName, templateParams);
  const res = await bridge.execute(script);
  if (!res.success || (res.value !== "SUCCESS" && !res.value?.includes("{"))) {
    throw new Error(res.error?.message || res.value || "Update failed");
  }

  const targetLabel = itemID ? `${artName}.${itemID}` : artName;
  return {
    content: [{
      type: "text" as const,
      text: `✅ [${type}] 属性更新成功：${targetLabel} -> ${key}=${value}`
    }]
  };
}
