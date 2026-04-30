// src/tools/pde/ping.ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";

export function registerPingDev(server: McpServer, bridge: PDEBridge, checkHealth: () => void) {
  server.tool(
    "ping_pde",
    "测试 PDE Bridge 连接状态，返回延迟和版本信息",
    {},
    async () => {
      checkHealth();
      const status = await bridge.ping();
      const pid = process.pid;
      return {
        content: [{
          type: "text" as const,
          text: [
            status.connected
              ? `✅ PDE Bridge 连通 (${bridge.host}:${bridge.port})`
              : `❌ PDE Bridge 无法连接 (${bridge.host}:${bridge.port})`,
            `延迟: ${status.latencyMs}ms`,
            `PID:  ${pid} (用于验证自重启)`,
            `响应: ${status.raw}`,
            !status.connected ? `\n💡 请确认 PDE (Java 客户端) 正在运行` : "",
          ].filter(Boolean).join("\n"),
        }],
      };
    }
  );
}
