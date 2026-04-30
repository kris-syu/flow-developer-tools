// src/tools/pde/execute-pde.ts
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";
import { rhinoTranspile } from "../../core/rhino-babel.js";

export function registerExecutePde(server: McpServer, bridge: PDEBridge, checkHealth: () => void) {
  server.tool(
    "execute_pde_script",
    "在 PDE 客户端执行 Rhino 脚本。常用于 IDE 自动化（如自动打开表单、保存并刷新等）。",
    {
      code: z.string().describe("要执行的 Rhino 脚本代码"),
    },
    async ({ code }) => {
      checkHealth();
      const transpiledCode = await rhinoTranspile(code);
      const res = await bridge.execute(transpiledCode);
      if (!res.success) {
        return { isError: true, content: [{ type: "text", text: `❌ PDE 执行失败：${res.error?.message}` }] };
      }
      return { content: [{ type: "text", text: `✅ PDE 执行结果：\n${res.value}` }] };
    }
  );
}
