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
      clearCacheAfterPush: z.boolean().optional().default(true).describe("推送成功后是否自动清理 PASE 缓存"),
      dryRun: z.boolean().optional().default(false).describe("若为 true，只执行本地存档和 Babel 转译，不写入 PDE")
    },
    async (params) => {
      checkHealth();
      // 不再接收 code 参数，始终从本地文件读取
      return await executePushPipeline(params, bridge, shadow, templates);
    }
  );
}

/**
 * 推送核心流水线: Local ES6+ -> Transpile -> PDE Bridge -> Update SyncLog
 */
export async function executePushPipeline(
  params: { resourceUri: string; clearCacheAfterPush?: boolean; dryRun?: boolean },
  bridge: PDEBridge,
  shadow: ShadowFS,
  templates: TemplateEngine
) {
  const { resourceUri, clearCacheAfterPush, dryRun } = params;
  const target = parseResourceUri(resourceUri);
  const localPath = shadow.uriToLocalPath(target);
  
  // 从本地文件读取代码
  var codeToPush = await shadow.readIfExists(localPath);
  if (!codeToPush || !codeToPush.trim()) {
    throw new Error(`本地文件不存在: ${localPath}`);
  }

  // 2. 本地 Shadow 存档 (ES6+ 源码)
  // 这是同步的真源，必须优先成功
  var oldContent = await shadow.readIfExists(localPath);
  await shadow.writeScript(target.project, localPath, codeToPush, target.nodeId || "");

  try {

    // 3. 增强型转译：支持多标签及标签外注释
    let segments: { type: "tag" | "text", tagName?: string, content: string }[] = [];
    let remaining = codeToPush;
    
    // 括号匹配解析器，提取所有的 {TAG: ... } 块
    while (remaining.length > 0) {
      const tagStartMatch = remaining.match(/\{([A-Z0-9_]+):/);
      if (tagStartMatch && tagStartMatch.index !== undefined) {
        // 保存标签前的文本
        if (tagStartMatch.index > 0) {
          segments.push({ type: "text", content: remaining.substring(0, tagStartMatch.index) });
        }
        
        const tagName = tagStartMatch[1];
        const startIdx = tagStartMatch.index;
        const contentStartIdx = startIdx + tagStartMatch[0].length;
        
        // 查找匹配的闭合括号 }
        let braceCount = 1;
        let endIdx = -1;
        for (let i = contentStartIdx; i < remaining.length; i++) {
          if (remaining[i] === "{") braceCount++;
          else if (remaining[i] === "}") braceCount--;
          
          if (braceCount === 0) {
            endIdx = i;
            break;
          }
        }
        
        if (endIdx !== -1) {
          segments.push({
            type: "tag",
            tagName: tagStartMatch[1],
            content: remaining.substring(contentStartIdx, endIdx)
          });
          remaining = remaining.substring(endIdx + 1);
        } else {
          // 括号不匹配，当作普通文本处理
          segments.push({ type: "text", content: remaining.substring(0, contentStartIdx) });
          remaining = remaining.substring(contentStartIdx);
        }
      } else {
        segments.push({ type: "text", content: remaining });
        break;
      }
    }

    // 3. 处理段落：为了 PDE 相容性，若存在标签，则所有内容必须包裹在标签内
    let rhinoCode = "";
    const hasTags = segments.some(s => s.type === "tag");

    if (!hasTags) {
      rhinoCode = rhinoTranspile(codeToPush);
    } else {
      // 若存在标签，将标签外的文本并入相邻标签
      let pendingText = "";
      const processedSegments: string[] = [];
      
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.type === "text") {
          pendingText += seg.content;
        } else {
          // 如果是第一个标签，把前面的文本塞进去
          const combinedContent = pendingText + seg.content;
          const transpiled = rhinoTranspile(combinedContent);
          processedSegments.push(`{${seg.tagName}:${transpiled}}`);
          pendingText = "";
        }
      }
      // 如果最后还有剩余文本，并入最后一个标签（如果有的话）
      if (pendingText.trim()) {
        if (processedSegments.length > 0) {
          const lastIdx = processedSegments.length - 1;
          const lastTag = processedSegments[lastIdx];
          // 拆开最后一个标签，塞进去再封起来
          const tagMatch = lastTag.match(/^\{([A-Z0-9_]+):([\s\S]*)\}$/);
          if (tagMatch) {
            const tagName = tagMatch[1];
            const content = tagMatch[2];
            processedSegments[lastIdx] = `{${tagName}:${content}\n${rhinoTranspile(pendingText)}}`;
          }
        } else {
          // 只有文本没有标签？
          rhinoCode = rhinoTranspile(pendingText);
        }
      }
      
      if (processedSegments.length > 0) {
        rhinoCode = processedSegments.join("");
      }
    }

    // 4. 构建 PDE 注入脚本
    let pdeSyncScript = "";
    if (target.artifactType === "流程") {
      const setter = `set${target.hook.charAt(0).toUpperCase()}${target.hook.slice(1)}`;
      pdeSyncScript = templates.render("push-process.js", {
        PROJECT_NAME: target.project,
        NODE_ID: target.nodeId || "",
        SETTER: setter,
        CODE: rhinoCode
      });
} else if (target.project === "library" || target.artifactType === "AF_ScriptLibrary") {
      // 脚本库推送逻辑
      // PDE 中的 ScriptLibrary 名称通常是完整包名：com.carrefour.sup.ReasonManager
      const libraryName = target.nodePath ? `${target.nodePath.replace(/\//g, ".")}.${target.hook}` : target.hook;
      
      // 寻找宿主项目：如果是 library 虚拟项目，尝试使用 "全局配置" 或从 nodePath 推断
      const pdeProjectName = "全局配置"; 

      pdeSyncScript = templates.render("push-library.js", {
        ART_NAME: libraryName,
        CODE: rhinoCode
      });
    } else {
      // 表单或应用 artName 逻辑修正
      // nodePath 格式: 補點原因維護/rhino 或 補點原因維護/browser
      const pathParts = target.nodePath.split("/");
      // 过滤掉环境文件夹，取第一个部分作为 artName
      const artName = pathParts.filter(p => p !== "rhino" && p !== "browser")[0] || pathParts[0];
      
      // 自动判定 Hook 类型
      let hookType = "method";
      const propertyHooks = ["onLoad", "onResize", "onMove", "onClose", "onHide", "onShow"];
      if (propertyHooks.includes(target.hook)) {
        hookType = "property";
      } else if (target.hook === "library") {
        hookType = "library";
      }

      pdeSyncScript = templates.render("push-artifact.js", {
        PROJECT_NAME: target.project,
        ART_NAME: artName,
        ITEM_NAME: target.itemName || "Form",
        HOOK: target.hook,
        HOOK_TYPE: hookType,
        CODE: rhinoCode
      });
    }

    // 5. 通过 PDE Bridge 注入数据库
    if (dryRun) {
      return {
        content: [{
          type: "text" as const,
          text: `🔍 [Dry Run] 生成的 PDE 脚本:\n\n${pdeSyncScript}`
        }]
      };
    }

    const res = await bridge.execute(pdeSyncScript);
    if (!res.success || res.value !== "SUCCESS") {
      throw new Error(`PDE Sync 失败: ${res.error?.message || (res.value === null ? "null" : res.value) || "No response value"}. Full Response: ${JSON.stringify(res)}`);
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
      await shadow.writeScript(target.project, localPath, oldContent, target.nodeId || "");
    }
    throw new Error(`PUSH 管道崩溃，已自动回滚本地文件。原因: ${error.message}`);
  }
}
