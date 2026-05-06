// src/tools/pde/list-projects.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";
import { TemplateEngine } from "../../core/template-engine.js";

export function registerListProjects(server: McpServer, bridge: PDEBridge, templates: TemplateEngine, checkHealth: () => void) {
  server.tool(
    "list_projects",
    "列出 PDE 客户端中所有加载的专案 (Discovery Phase: Start here)",
    {},
    async () => {
      checkHealth(); // 检查构建健康状态
      const script = templates.getRaw("list-projects.js");
      const res = await bridge.execute(script);
      
      if (!res.success) {
        return { isError: true, content: [{ type: "text", text: `❌ PDE Bridge 执行失败: ${res.error?.message}` }] };
      }

      const projects = JSON.parse(res.value || "[]");
      if (projects.error) {
        return { isError: true, content: [{ type: "text", text: `❌ PDE 返回错误: ${projects.error}` }] };
      }

      const text = (projects as Array<{ id: string; name: string }>)
        .map(p => `${p.id.padEnd(10)} ${p.name}`)
        .join("\n");

      return {
        content: [{ type: "text", text: text || "(没有加载的项目)" }],
      };
    }
  );
}
