// src/tools/runtime/system-tools.ts
import { z } from "zod";
import { PaseBridge } from "../../core/pase-bridge.js";
import { TomcatSpy } from "../../core/tomcat-spy.js";

export const clearCacheTool = {
  name: "clear_cache",
  description: "[运行时: PASE/Tomcat] 清理 Agentflow 服务器缓存",
  schema: {
    target: z.enum(["pase", "tomcat-form", "all"]).optional().default("all").describe("清理目标")
  }
};

export async function executeClearCache(params: any, pase: PaseBridge) {
  const result = await pase.clearCache(params.target);
  return { content: [{ type: "text" as const, text: `Cache clear result: ${result}` }] };
}

export const generateSsoUrlTool = {
  name: "generate_sso_url",
  description: "[运行时: Tomcat] 生成免密登录 (SSO) 跳转链接",
  schema: {
    loginName: z.string().describe("LoginID"),
    targetId: z.string().describe("TaskID, ProID 或 StandaloneAppID"),
    targetType: z.enum(["task", "workflow", "standalone_app"]).describe("目标类型")
  }
};

export async function executeGenerateSsoUrl(params: any, tomcat: TomcatSpy) {
  const url = await tomcat.generateSsoUrl(params.loginName, params.targetId, params.targetType);
  return { content: [{ type: "text" as const, text: `SSO URL: ${url}` }] };
}
