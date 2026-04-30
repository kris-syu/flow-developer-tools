// src/tools/pde/push-to-pde.ts
import { z } from "zod";
import * as path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";
import { ShadowFS, parseResourceUri } from "../../core/shadow-fs.js";
import { TemplateEngine } from "../../core/template-engine.js";
import { rhinoTranspile } from "../../core/rhino-babel.js";

export function registerPushToPde(server: McpServer, bridge: PDEBridge, shadow: ShadowFS, templates: TemplateEngine, checkHealth: () => void) {
  server.tool(
    "push_to_pde",
    "将脚本推送到 PDE 数据库，执行 Dual-Write 管道：\n" +
    "  1) ES6+ 源码存档到本地 Shadow 文件\n" +
    "  2) Babel 转译为 Rhino ES3\n" +
    "  3) ES3 代码通过 PDE Bridge 注入\n" +
    "  4) 更新 sync_log.json",
    {
      resourceUri: z.string().describe("目标虚拟 URI，指定写入位置"),
      code: z.string().describe("要推送的 JS 代码（支持完整 ES6+ 现代语法）"),
      clearCacheAfterPush: z.boolean().optional().default(true).describe("推送成功后是否自动清理 PASE 缓存"),
      dryRun: z.boolean().optional().default(false).describe("若为 true，只执行本地存档和 Babel 转译，不写入 PDE")
    },
    async (params) => {
      checkHealth();
      return await executePushPipeline(params, bridge, shadow, templates);
    }
  );
}

/**
 * 推送核心流水线: Local ES6+ -> Transpile -> PDE Bridge -> Update SyncLog
 */
export async function executePushPipeline(
  params: { resourceUri: string; code: string; clearCacheAfterPush?: boolean; dryRun?: boolean },
  bridge: PDEBridge,
  shadow: ShadowFS,
  templates: TemplateEngine
) {
  const { resourceUri, code, clearCacheAfterPush, dryRun } = params;

  // 1. 解析 URI 获取目标元数据
  const target = parseResourceUri(resourceUri);
  const localPath = shadow.uriToLocalPath(target);

  // 2. 本地 Shadow 存档 (ES6+ 源码)
  // 这是同步的真源，必须优先成功
  const oldContent = await shadow.readIfExists(localPath);
  await shadow.writeScript(localPath, code, target.nodeId || "");

  try {
    if (dryRun) return { content: [{ type: "text" as const, text: "Dry run completed. Shadow file updated." }] };

    // 3. 转译为 Rhino ES3
    const rhinoCode = rhinoTranspile(code);

    // 4. 构建 PDE 注入脚本
    let pdeSyncScript = "";
    if (target.artifactType === "流程") {
      pdeSyncScript = templates.render("push-process.js", {
        PROJECT_NAME: target.project,
        NODE_ID: target.nodeId || "",
        HOOK_NAME: target.hook,
        JS_CODE: rhinoCode
      });
    } else {
      // 表单或应用
      pdeSyncScript = templates.render("push-artifact.js", {
        PROJECT_NAME: target.project,
        ART_NAME: target.nodePath,
        ITEM_NAME: target.itemName || "",
        HOOK_NAME: target.hook,
        JS_CODE: rhinoCode
      });
    }

    // 5. 通过 PDE Bridge 注入数据库
    const res = await bridge.execute(pdeSyncScript);
    if (!res.success || res.value !== "SUCCESS") {
      throw new Error(`PDE Sync 失败: ${res.error?.message || res.value}`);
    }

    // 6. 清理缓存 (可选但建议)
    if (clearCacheAfterPush) {
      await bridge.execute("Packages.pe.pase.ServerAPI.clearCache();");
    }

    return {
      content: [{
        type: "text" as const,
        text: `✅ 脚本推送成功：${resourceUri}\n本地 Shadow 已更新。`
      }]
    };

  } catch (error: any) {
    // 7. 失败回滚：若 PDE 写入失败，本地 Shadow 必须回滚到旧版本以保持一致
    if (oldContent !== null) {
      await shadow.writeScript(localPath, oldContent, target.nodeId || "");
    }
    throw new Error(`PUSH 管道崩溃，已自动回滚本地文件。原因: ${error.message}`);
  }
}
