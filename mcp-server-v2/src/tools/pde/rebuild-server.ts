// src/tools/pde/rebuild-server.ts
import { z } from "zod";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BuildGuard } from "../../core/build-guard.js";

export function registerRebuildServer(server: McpServer, guard: BuildGuard) {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const serverRoot = join(__dirname, "../../../");

  server.tool(
    "rebuild_server",
    "重新构建并自动重启 MCP Server。执行后系统将锁定，直到用户手动点击刷新按钮重启进程。",
    {
      confirm: z.string().describe("必须填 'yes' 确认")
    },
    async ({ confirm }) => {
      if (confirm !== "yes") {
        return {
          content: [{ type: "text", text: "❌ 操作已取消。" }]
        };
      }

      console.error(`🚨 收到重构指令，正在锁定系统并启动构建流程...`);
      guard.lock();

      // 异步执行构建
      exec("npm run build", { cwd: serverRoot }, (err) => {
        if (!err) {
          console.error(`✅ Build 成功 (PID: ${process.pid})，正在尝试通过修改配置文件触发 IDE 自动刷新...`);
          guard.markSuccess();
          
          // 尝试定位 mcp_config.json
          // 注意：路径需根据实际部署环境调整，这里使用常见的用户目录路径
          const configPath = join(process.env.HOME || "", ".gemini/antigravity/mcp_config.json");
          
          try {
            if (fs.existsSync(configPath)) {
              const content = fs.readFileSync(configPath, "utf-8");
              const config = JSON.parse(content);
              
              // 注入一个随机 Token 确保内容发生实质性改变
              config.restart_token = Math.random().toString(36).substring(7);
              config.last_rebuild = new Date().toISOString();
              
              fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
              console.error(`✨ 已更新 mcp_config.json (Token: ${config.restart_token})，请观察 IDE 是否自动重启。`);
            } else {
              console.error(`⚠️ 未找到配置文件: ${configPath}，请手动点击 Refresh。`);
            }
          } catch (e) {
            console.error(`⚠️ 触发自动刷新时出错:`, e);
          }
        } else {
          console.error(`❌ Build 失败 (PID: ${process.pid})`);
          guard.markFailed(err.message);
        }
      });

      return {
        content: [{
          type: "text" as const,
          text: `🚀 构建任务已在后台启动 (PID: ${process.pid})。系统现已进入【锁定模式】。\n\n` +
                "本次重构已启用 PID 智能锁定：\n" +
                "1. 如果构建成功，IDE 通常会自动刷新重启。\n" +
                "2. 如果 30 秒后仍未恢复，请点击侧边栏的「Refresh」按钮。\n" +
                "3. 若进程意外中断，新启动的进程将能够自动清除过期旧锁，无需手动操作。"
        }]
      };
    }
  );
}
