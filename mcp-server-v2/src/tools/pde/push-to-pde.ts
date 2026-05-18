// src/tools/pde/push-to-pde.ts
import { z } from "zod";
import * as path from "node:path";
import * as fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../../core/pde-bridge.js";
import { ShadowFS, parseResourceUri } from "../../core/shadow-fs.js";
import { TemplateEngine } from "../../core/template-engine.js";
import { rhinoTranspile } from "../../core/rhino-babel.js";
// 模块级防抖状态（10 秒合并清理）
let debounceTimer: NodeJS.Timeout | null = null;
const pendingClearTargets = new Set<"ARTIFACT" | "PROCESS">();
const pendingPushUris = new Set<string>();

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
      code: z.string().optional().describe("直接推送的代码内容。若传空字符串則清空 PDE 脚本。若不传则从本地读取。"),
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
  params: { resourceUri: string; code?: string; clearCacheAfterPush?: boolean; dryRun?: boolean },
  bridge: PDEBridge,
  shadow: ShadowFS,
  templates: TemplateEngine
) {
  const { resourceUri, code, clearCacheAfterPush, dryRun } = params;
  const target = parseResourceUri(resourceUri);
  const localPath = shadow.uriToLocalPath(target);
  const jsEsc = (s: string) => JSON.stringify(s).slice(1, -1);
  
  // 1. 获取要推送的源码
  let codeToPush: string;
  if (code !== undefined) {
    // 优先使用直接传入的代码 (支持空字符串清空)
    codeToPush = code;
  } else {
    // 回退到本地文件读取
    const diskCode = await shadow.readIfExists(localPath);
    if (diskCode === null) {
      throw new Error(`本地文件不存在且未提供直接代码: ${localPath}`);
    }
    codeToPush = diskCode;
  }

  // 2. 本地 Shadow 存档 (同步真源)
  // 若代码为空，执行清理：删除本地文件
  const oldContent = await shadow.readIfExists(localPath);
  if (codeToPush === "") {
    if (fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } else {
    await shadow.writeScript(target.project, localPath, codeToPush, target.nodeId || "");
  }

  try {

    // 3. 增强型转译：支持多标签及标签外注释
    try {
      fs.appendFileSync("/tmp/af_mcp_debug.log", `[DEBUG] RAW codeToPush: ${JSON.stringify(codeToPush)}\n`);
    } catch(e) {}

    // 若文件被 /** ... */ 包裹，且包含标签，剥离包装以防 Babel 报错
    if (/^\s*\/\*\*[\s\S]*\*\/[ \t]*$/.test(codeToPush.trim()) && /\{[A-Z0-9_]+:/.test(codeToPush)) {
        codeToPush = codeToPush.trim().replace(/^\/\*\*([\s\S]*)\*\/$/, "$1");
    }

    let segments: { type: "tag" | "text", tagName?: string, content: string }[] = [];
    let remaining = codeToPush;
    
    // 括号匹配解析器，提取所有的 {TAG: ... } 块
    while (remaining.length > 0) {
      // 允许 { 和标签名之间有空白，但在生成时会清理掉
      const tagStartMatch = remaining.match(/\{\s*([A-Z0-9_]+):/);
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

    // 3. 处理段落：转译 (若代码为空，则跳过转译直接使用空串)
    let rhinoCode = "";
    if (codeToPush.trim() === "") {
      rhinoCode = "";
    } else {
      const hasTags = segments.some(s => s.type === "tag");
      if (!hasTags) {
        rhinoCode = rhinoTranspile(codeToPush);
      } else {
        const isCommentNoise = (s: string) => /^\s*(\/\*\*|\/\*|\*\/|\s|\*)*\s*$/.test(s);
        let pendingText = "";
        const processedSegments: string[] = [];
        
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          if (seg.type === "text") {
            pendingText += seg.content;
          } else {
            const noise = isCommentNoise(pendingText);
            const codeToTranspile = noise ? seg.content : (pendingText + seg.content);
            const transpiled = rhinoTranspile(codeToTranspile);
            processedSegments.push(`{${seg.tagName}:\n${transpiled}\n}`);
            pendingText = "";
          }
        }
        // 如果最后还有剩余文本，且不是纯注释噪音，并入最后一个标签（如果有的话）
        if (pendingText.trim() && !isCommentNoise(pendingText)) {
          if (processedSegments.length > 0) {
            const lastIdx = processedSegments.length - 1;
            const lastTag = processedSegments[lastIdx];
            const tagMatch = lastTag.match(/^\{([A-Z0-9_]+):([\s\S]*)\}$/);
            if (tagMatch) {
              const tagName = tagMatch[1];
              const content = tagMatch[2].replace(/\n\}$/, "");
              processedSegments[lastIdx] = `{${tagName}:\n${content}\n${rhinoTranspile(pendingText)}\n}`;
            }
          } else {
            rhinoCode = rhinoTranspile(pendingText);
            if (target.artifactType === "Process" || target.artifactType === "流程") {
              rhinoCode = `{ALL:\n${rhinoCode}\n}`;
            }
          }
        }
        
        if (processedSegments.length > 0) {
          rhinoCode = processedSegments.join("");
        }
      }
    }

    // 4. 构建 PDE 注入脚本
    let pdeSyncScript = "";
    if (target.artifactType === "Process" || target.artifactType === "流程") {
      const HOOK_TO_SETTER: Record<string, string> = {
        preAction: "setPreAction",
        postAction: "setPostAction",
        autoAction: "setAction",
        dispatchAction: "setDispatchAction",
        startAction: "setStartAction",
        endAction: "setEndAction",
        timeoutAction: "setTimeoutAction",
        endConditionScript: "setEndConditionScript"
      };

      const setter = HOOK_TO_SETTER[target.hook] || "setPostAction";
      const nodeId = target.nodeId || target.nodePath.split("/").pop() || "";

      pdeSyncScript = templates.render("push-process.js", {
        PROJECT_NAME: jsEsc(target.project),
        NODE_ID: jsEsc(nodeId),
        SETTER: jsEsc(setter),
        CODE: JSON.stringify(rhinoCode)
      });
} else if (target.project === "library" || target.artifactType === "AF_ScriptLibrary") {
      // 脚本库推送逻辑
      // PDE 中的 ScriptLibrary 名称通常是完整包名：com.carrefour.sup.ReasonManager
      const libraryName = target.nodePath ? `${target.nodePath.replace(/\//g, ".")}.${target.hook}` : target.hook;
      
      // 寻找宿主项目：如果是 library 虚拟项目，尝试使用 "全局配置" 或从 nodePath 推断
      const pdeProjectName = "全局配置"; 

      pdeSyncScript = templates.render("push-library.js", {
        ART_NAME: jsEsc(libraryName),
        CODE: JSON.stringify(rhinoCode)
      });
    } else {
      // 表单或应用 artName 逻辑修正
      const pathParts = target.nodePath.split("/");
      const artName = pathParts.filter(p => p !== "rhino" && p !== "browser")[0] || pathParts[0];
      
      let finalItemName = target.itemName || "Form";
      let finalHook = target.hook;
      let hookType = "method";

      // 智能识别 FScriptLibrary 前缀 (v4.1)
      if (target.itemName === "FScriptLibrary") {
        finalItemName = target.hook; // 真正的组件名在 hook 位置
        finalHook = "action";        // FScriptLibrary 固定使用 action 属性
        hookType = "library";
      } else {
        const propertyHooks = ["onLoad", "postJavaScript", "onUnload", "onResize", "onMove", "onClose", "onHide", "onShow"];
        if (propertyHooks.includes(target.hook)) {
          hookType = "property";
        }
      }

    const payload = {
      project: target.project,
      artifact: artName,
      item: finalItemName,
      hook: finalHook,
      type: hookType,
      code: rhinoCode
    };

    const base64Payload = Buffer.from(JSON.stringify(payload)).toString("base64");
    pdeSyncScript = templates.getRaw("push-artifact.js")
      .replace("ARG_BASE64", JSON.stringify(base64Payload));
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
    if (!res.success) {
      throw new Error(`PDE Sync 失败: ${res.error?.message || "No response error"}`);
    }

    let isSuccess = false;
    let isNewlyBound = false;

    if (res.value) {
      if (res.value === "SUCCESS") {
        isSuccess = true;
      } else {
        try {
          const parsed = JSON.parse(res.value);
          if (parsed && parsed.status === "SUCCESS") {
            isSuccess = true;
            isNewlyBound = !!parsed.isNewlyBound;
          }
        } catch (e) {
          // Fallback if string is not valid JSON
        }
      }
    }

    if (!isSuccess) {
      throw new Error(`PDE Sync 失败: ${res.value || "No response value"}. Full Response: ${JSON.stringify(res)}`);
    }

    const isProcess = target.artifactType === "Process" || target.artifactType === "流程";

    // 6. 精准防抖清理缓存 (10 秒防抖)
    if (clearCacheAfterPush) {
      const cacheType = isProcess ? "PROCESS" : "ARTIFACT";
      pendingClearTargets.add(cacheType);
      pendingPushUris.add(resourceUri);
      
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      
      debounceTimer = setTimeout(async () => {
        const targets = Array.from(pendingClearTargets);
        const uris = Array.from(pendingPushUris);
        pendingClearTargets.clear();
        pendingPushUris.clear();
        debounceTimer = null;
        
        const targetsStr = targets.join(", ");
        const urisStr = uris.map(uri => `    * ${uri}`).join("\n");
        const logMsg = `[Agentflow-MCP] Auto cleared Tomcat cache:\n  - Cache Targets: ${targetsStr}\n  - Updated Items:\n${urisStr}`;
        const escapedMsg = JSON.stringify(logMsg).slice(1, -1);
        
        for (const targetType of targets) {
          const clearScript = `(function() {
            try {
              var wfci = Packages.com.flowring.WebSystem.getWFCI();
              if (wfci) {
                wfci.clearCache("${targetType}");
                wfci.addInfoLog("${escapedMsg}");
                return "SUCCESS";
              }
              return "NO_WFCI";
            } catch(e) {
              return "ERROR: " + e.toString();
            }
          })()`;
          await bridge.executeTomcat(clearScript).catch(() => {});
        }
      }, 10000);
    }

    let suggestionText = "";
    if (isNewlyBound) {
      suggestionText += `\n\n⚠️  [JSP 编译警告] 检测到该元件是首次绑定 Action。请告知用户手动重新生成该表单 of JSP！`;
    }

    return {
      content: [{
        type: "text" as const,
        text: `✅ 脚本推送成功：${resourceUri}\n本地 Shadow 已更新。已注册 10 秒后自动清理 Tomcat 缓存。${suggestionText}`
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
