import { z } from "zod";
import { PaseBridge } from "../../core/pase-bridge.js";

export const executePaseScriptTool = {
  name: "execute_pase_script",
  description: "[运行时: PASE/Tomcat] 执行 JS 代码。自动注入 Server (PASE) 或 Client (Tomcat) 变量。",
  schema: {
    code: z.string().describe("JS 代码 (支持 ES6+)"),
    target: z.enum(["pase", "tomcat"]).optional().default("pase").describe("目标环境")
  }
};

export async function executePaseScript(params: any, bridge: any) {
  const res = params.target === "tomcat" 
    ? await bridge.executeTomcat(params.code)
    : await bridge.execute(params.code);
    
  return {
    content: [{
      type: "text" as const,
      text: res.success ? String(res.value) : `❌ 执行失败: ${res.error?.message || JSON.stringify(res.error)}`
    }]
  };
}
