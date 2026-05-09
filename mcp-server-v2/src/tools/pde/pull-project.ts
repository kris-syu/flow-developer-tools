/**
 * @fileoverview pull_project 工具实现
 * [运行时: PDE Bridge → PDE IDE]
 *
 * 职责：
 * 1. 调用 all-in-one 模板，从 PDE 拉取项目完整数据
 * 2. 按命名规范 v4.0 将脚本写入本地文件系统
 * 3. 生成 meta.yaml / topology.yaml / fields.yaml / states.yaml
 * 4. 孤儿文件清理（prune）
 *
 * 文件命名规范（单一权威来源：naming-rules.ts）：
 *   组件事件    → 组件名$事件名.js   (如 btnSave$actionPerformed.js)
 *   表单层钩子  → 钩子名.js          (如 openFormAction.js)
 *   流程节点    → 钩子名.js          (如 preAction.js)
 *   library     → mcp://pde-scripts/library/...
 */

import * as path from "node:path";
import * as fsPromises from "node:fs/promises";
import * as yaml from "js-yaml";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { PDEBridge } from "../../core/pde-bridge.js";
import { ShadowFS } from "../../core/shadow-fs.js";
import { renderTemplate } from "../../core/template-engine.js";
import {
  getComponentScriptName,
  getFormLevelScriptName,
  getProcessScriptName,
  getLibraryScriptName,
  FORM_LEVEL_RHINO_HOOKS,
  FORM_LEVEL_BROWSER_HOOKS,
  PROCESS_NODE_HOOKS,
  LIBRARY_PREFIX,
} from "../../core/naming-rules.js";
import { AllInOneResult, FormData, ProcessScripts } from "../../types/agentflow-types.js";

// ─── 工具注册 ─────────────────────────────────────────────────────────────

export function registerPullProject(server: McpServer, bridge: PDEBridge, shadow: ShadowFS, checkHealth: () => void) {
  server.tool(
    "pull_project",
    [
      "从 PDE 全量同步项目到本地文件系统。",
      "[运行时: PDE Bridge]",
      "",
      "执行后本地目录结构：",
      "  projects/{项目名}/",
      "    meta.yaml                  — 项目元数据",
      "    表單/{表单名}/",
      "      meta.yaml                — 表单元数据",
      "      fields.yaml              — 组件字段定义",
      "      states.yaml              — 表单状态枚举",
      "      rhino/                   — Tomcat 层 Rhino 脚本",
      "        openFormAction.js      — 表单层钩子（无组件名前缀）",
      "        btnSave$actionPerformed.js  — 组件事件（组件名$事件名）",
      "      browser/                 — 浏览器层脚本",
      "        onLoad.js              — 表单层 Browser 钩子",
      "        cboStore$onChange.js   — 组件 Browser 事件",
      "    流程/{流程名}/{节点名}/",
      "      meta.yaml",
      "      topology.yaml",
      "      preAction.js             — 流程节点钩子（直接用钩子名）",
    ].join("\n"),
    { projectName: z.string().describe("项目名称或 ID") },
    async ({ projectName }) => {
      return await pullProjectHandler(projectName, bridge, shadow);
    }
  );
}

// ─── 核心处理逻辑 ─────────────────────────────────────────────────────────

async function pullProjectHandler(
  projectName: string,
  bridge: PDEBridge,
  shadow: ShadowFS
): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  // 1. 从 PDE 获取完整项目数据
  const js = renderTemplate("all-in-one.js", { PROJECT_QUERY: projectName });
  const res = await bridge.execute(js);
  if (!res.success) throw new Error(`AllInOne 失败: ${res.error?.message}`);

  const data: AllInOneResult = JSON.parse(res.value || "{}");
  if ((data as any).error) throw new Error(`AllInOne 错误: ${(data as any).error}`);

  const project = data.info.name;
  const prjPath = shadow.getProjectRoot(project);
  await fsPromises.mkdir(prjPath, { recursive: true });

  const stats = { written: 0, skippedManaged: 0, conflicts: 0, metadata: 0, pruned: 0 };
  const writtenFiles = new Set<string>();
  const writtenDirs = new Set<string>();

  // 2. 写入项目元数据
  await writeYaml(prjPath, "meta.yaml", {
    id: data.info.id,
    name: data.info.name,
    pulledAt: new Date().toISOString(),
  }, writtenFiles, writtenDirs, stats);

  // 3. 写入流程节点
  await writeProcessTree(project, data, prjPath, bridge, shadow, writtenFiles, writtenDirs, stats);

  // 4. 写入表单/应用程式
  await writeFormArtifacts(project, data, prjPath, bridge, shadow, writtenFiles, writtenDirs, stats);

  // 5. 孤儿文件清理
  await pruneOrphans(prjPath, writtenFiles, writtenDirs, stats);

  return {
    content: [{
      type: "text",
      text: [
        `✅ 项目 '${project}' PULL 完成！`,
        `- 写入脚本: ${stats.written}`,
        `- 保护 ES6 源码 (跳过): ${stats.skippedManaged}`,
        `- 检测到本地冲突: ${stats.conflicts}`,
        `- 重建元数据 (YAML): ${stats.metadata}`,
        `- 清理孤儿文件: ${stats.pruned}`,
      ].join("\n"),
    }],
  };
}

// ─── 流程节点写入 ─────────────────────────────────────────────────────────

async function writeProcessTree(
  project: string,
  data: AllInOneResult,
  prjPath: string,
  bridge: PDEBridge,
  shadow: ShadowFS,
  writtenFiles: Set<string>,
  writtenDirs: Set<string>,
  stats: Record<string, number>
): Promise<void> {
  const processRoot = path.join(prjPath, "流程");
  markDirWritten(processRoot, prjPath, writtenDirs);

  const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
  const childrenMap = new Map<string, string[]>();
  for (const n of data.nodes) {
    if (n.table?.includes("_GenInf") && n.type !== "Art") {
      const pid = n.parentID || "ROOT";
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid)!.push(n.id);
    }
  }

  const getPath = (nodeId: string, visited: Set<string> = new Set()): string => {
    if (visited.has(nodeId)) return "LOOP_DETECTED";
    visited.add(nodeId);
    const n = nodeMap.get(nodeId);
    if (!n) return "Unknown";
    if (n.parentID === data.info.id || n.parentID === "ROOT" || n.parentID === "FreqAp" || !n.parentID) {
      return n.name;
    }
    return `${getPath(n.parentID, visited)}/${n.name}`;
  };

  const walk = async (parentId: string, currentDir: string, visited: Set<string> = new Set()) => {
    const children = childrenMap.get(parentId) || [];
    for (const nodeId of children) {
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);

      const node = nodeMap.get(nodeId);
      if (!node) continue;

      const nodeDir = path.join(currentDir, sanitizeName(node.name));
      const nodePath = getPath(node.id);

      // 元数据
      const meta: any = {
        id: node.id, name: node.name, type: node.type, parentID: node.parentID,
        auto_exec: !!node.auto_exec, pro_sign: !!node.pro_sign,
        assign_policy: node.assign_policy || ""
      };

      const scripts = data.processes[node.id];
      if (scripts) {
        if (scripts.entry_node_id) meta.entry_node_id = scripts.entry_node_id;
        if (scripts.exit_node_ids) meta.exit_node_ids = scripts.exit_node_ids;
      }
      await writeYaml(nodeDir, "meta.yaml", meta, writtenFiles, writtenDirs, stats);

      // 拓扑
      const routes_incoming = data.topology
        .filter(t => t.to === node.id)
        .map(t => ({ from_node: t.from, from_name: nodeMap.get(t.from)?.name || "START", trigger_state: t.label }));
      
      const routes_outgoing = data.topology
        .filter(t => t.from === node.id)
        .map(t => ({ to_node: t.to, to_name: nodeMap.get(t.to)?.name || (t.to.startsWith("End") ? "END" : "Unknown"), trigger_state: t.label, coj_id: t.coj }));

      if (routes_incoming.length || routes_outgoing.length) {
        const header = "# [AI WARNING] This file is auto-generated. DO NOT modify manually.\n# Property updates should be done via 'update_property' tool.";
        await writeYaml(nodeDir, "topology.yaml", { node_id: node.id, routes_incoming, routes_outgoing }, writtenFiles, writtenDirs, stats, header);
      }

      // 脚本
      if (scripts) {
        for (const hook in scripts) {
          const code = (scripts as any)[hook];
          if (typeof code === "string" && code.trim() && PROCESS_NODE_HOOKS.has(hook === "action" ? "autoAction" : hook)) {
            const finalHook = (hook === "action") ? "autoAction" : hook;
            const fileName = getProcessScriptName(finalHook);
            await writeScript(project, nodeDir, "", fileName, code, node.id, shadow, writtenFiles, writtenDirs, stats);
          }
        }
      }

      await walk(node.id, nodeDir, visited);
    }
  };

  await walk(data.info.id, processRoot);
  await walk("ROOT", processRoot);
  if (data.info.id !== "FreqAp") await walk("FreqAp", processRoot);
}

// ─── 表单/应用程式写入 ────────────────────────────────────────────────────

async function writeFormArtifacts(
  project: string,
  data: AllInOneResult,
  prjPath: string,
  bridge: PDEBridge,
  shadow: ShadowFS,
  writtenFiles: Set<string>,
  writtenDirs: Set<string>,
  stats: Record<string, number>
): Promise<void> {
  for (const artId in data.forms) {
    const node = data.nodes.find((n) => n.id === artId);
    if (!node) continue;

    const artifactType = resolveArtifactType(node, data);
    const artDir = path.join(prjPath, artifactType, sanitizeName(node.name));

    markDirWritten(artDir, prjPath, writtenDirs);

    // 元数据
    await writeYaml(artDir, "meta.yaml", {
      id: node.id, name: node.name, type: node.type, parentID: node.parentID,
    }, writtenFiles, writtenDirs, stats);

    const formData = data.forms[artId];

    // fields.yaml
    if (formData.items.length) {
      const header = "# [AI WARNING] This file is auto-generated. DO NOT modify manually.\n# Property updates should be done via 'update_property' tool.";
      await writeYaml(artDir, "fields.yaml",
        buildFieldsYaml(formData.items), writtenFiles, writtenDirs, stats, header);
    }

    // states.yaml
    if (formData.states?.length) {
      await writeYaml(artDir, "states.yaml", formData.states, writtenFiles, writtenDirs, stats);
    }

    // 表单层钩子（openFormAction, onLoad 等）
    for (const hook in formData.events) {
      const code = formData.events[hook];
      if (!code?.trim()) continue;

      const isBrowser = FORM_LEVEL_BROWSER_HOOKS.has(hook);
      const subDir = isBrowser ? "browser" : "rhino";
      
      let fileName: string;
      if (hook.startsWith(LIBRARY_PREFIX + "$")) {
        const libName = hook.split("$")[1];
        fileName = getLibraryScriptName(libName);
      } else {
        fileName = getFormLevelScriptName(hook); // 校验并生成 "openFormAction.js"
      }
      
      await writeScript(project, artDir, subDir, fileName, code, artId, shadow, writtenFiles, writtenDirs, stats);
    }

    // 组件事件（btnSave$actionPerformed.js, cboStore$onChange.js 等）
    for (const item of formData.items) {
      for (const eventKey in item.events) {
        // eventKey 格式来自 all-in-one 模板的约定：
        //   Rhino 事件: "组件名$actionPerformed" 或 "组件名$listSelection"
        //   Browser 事件: "组件名$onChange" 等
        const code = item.events[eventKey];
        if (!code?.trim()) continue;

        const [compName, eventName] = eventKey.split("$");
        if (!compName || !eventName) continue; // 格式不合法，跳过

        const isBrowser = eventName.startsWith("on") && !PROCESS_NODE_HOOKS.has(eventName);
        const subDir = isBrowser ? "browser" : "rhino";
        const fileName = getComponentScriptName(compName, eventName);
        await writeScript(project, artDir, subDir, fileName, code, item.id, shadow, writtenFiles, writtenDirs, stats);
      }
    }
  }
}

async function writeScript(
  project: string,
  artDir: string,
  subDir: string,
  fileName: string,
  code: string,
  nodeId: string,
  shadow: ShadowFS,
  writtenFiles: Set<string>,
  writtenDirs: Set<string>,
  stats: Record<string, number>
): Promise<void> {
  const fullDir = path.normalize(subDir ? path.join(artDir, subDir) : artDir);
  markDirWritten(fullDir, artDir, writtenDirs);
  await fsPromises.mkdir(fullDir, { recursive: true });

  const localPath = path.join(fullDir, fileName);
  const normalizedLocalPath = path.normalize(localPath);
  writtenFiles.add(normalizedLocalPath);

  const status = await shadow.getSyncStatusByPath(normalizedLocalPath);

  if (status.isManaged) {
    if (status.isInSync) {
      stats.skippedManaged++;
      return; 
    } else {
      stats.conflicts++;
      return; 
    }
  }

  await fsPromises.writeFile(normalizedLocalPath, code, "utf-8");
  stats.written++;
  await shadow.initializeSyncLog(project, normalizedLocalPath, code, nodeId);
}

function sanitizeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

function markDirWritten(dir: string, root: string, writtenDirs: Set<string>): void {
  let current = path.normalize(dir);
  while (current.length >= root.length && current.startsWith(root)) {
    writtenDirs.add(current);
    current = path.dirname(current);
  }
}

// ─── 辅助函数 ─────────────────────────────────────────────────────────────

function resolveArtifactType(
  node: AllInOneResult["nodes"][number],
  data: AllInOneResult
): "表單" | "應用程式" {
  // MFP (MultiFunction) 或 parentID === "FreqAp" → 應用程式
  // 其他 → 表單
  const isMfp = node.type === "MultiFunction" || node.type === "MfpProcess";
  const isFreqAp = node.parentID === "FreqAp" || data.faps?.some(f => f.artID === node.id);
  return (isMfp || isFreqAp) ? "應用程式" : "表單";
}

async function writeYaml(
  dir: string,
  filename: string,
  content: unknown,
  writtenFiles: Set<string>,
  writtenDirs: Set<string>,
  stats: Record<string, number>,
  header?: string
): Promise<void> {
  const fullDir = path.normalize(dir);
  markDirWritten(fullDir, path.dirname(fullDir), writtenDirs); // Ensure parents are marked
  await fsPromises.mkdir(fullDir, { recursive: true });
  const fullPath = path.join(fullDir, filename);
  
  let yamlStr = yaml.dump(content, { schema: yaml.JSON_SCHEMA });
  if (header) {
    yamlStr = header + "\n" + yamlStr;
  }
  
  await fsPromises.writeFile(fullPath, yamlStr, "utf-8");
  writtenFiles.add(path.normalize(fullPath));
  stats.metadata++;
}

function buildFieldsYaml(items: FormData["items"]): unknown[] {
  // 识别标签组件，用于推断字段 Label
  const labels = items.filter(i => {
    const type = (i.type || "").toLowerCase();
    const comp = (i.component || "").toLowerCase();
    const name = i.name.toLowerCase();
    const text = (i.text || "").trim();
    const isLabel = type === "label" || comp === "label" || name.includes("label") || name.includes("lbl");
    const isDefault = /^(label|lbl|textfield|button|panel|rectangle|line)\d+$/i.test(name);
    return isLabel && (text.length > 0 || !isDefault);
  });

  const fields = items.map(i => {
    const name = i.name.toLowerCase();
    const type = (i.type || "").toLowerCase();
    const comp = (i.component || "").toLowerCase();
    const isLabel = type === "label" || comp === "label" || name.includes("label");
    
    const inferred = isLabel ? undefined : (() => {
      let minWeight = Infinity;
      let best: { text: string; id: string; name: string } | undefined = undefined;

      for (const lbl of labels) {
        if (lbl.id === i.id) continue;
        
        // 1. Grid-based distance (row/col)
        if (typeof i.row === 'number' && typeof lbl.row === 'number' && i.row === lbl.row) {
           if (typeof i.col === 'number' && typeof lbl.col === 'number') {
              const colDiff = i.col - lbl.col;
              if (colDiff > 0 && colDiff < 3) {
                  const w = colDiff * 10; 
                  if (w < minWeight) { 
                      minWeight = w; 
                      best = { text: lbl.text || lbl.name, id: lbl.id, name: lbl.name }; 
                  }
              }
           }
        }

        // 2. Pixel-based distance
        const icx = (i.x || 0) + (i.width || 0) / 2;
        const icy = (i.y || 0) + (i.height || 0) / 2;
        const lcx = (lbl.x || 0) + (lbl.width || 0) / 2;
        const lcy = (lbl.y || 0) + (lbl.height || 0) / 2;
        const dx = icx - lcx;
        const dy = icy - lcy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        
        let weight = 2.0;
        if (dx > 0 && Math.abs(dy) < 20) weight = 0.5; // Left
        else if (dy > 0 && Math.abs(dx) < 20) weight = 0.8; // Above
        else if (dx > 0 && dy > 0) weight = 1.0; // Left-Above

        const weightedDist = dist * weight;
        if (weightedDist < minWeight && dist < 400) {
          minWeight = weightedDist;
          best = { text: lbl.text || lbl.name, id: lbl.id, name: lbl.name };
        }
      }
      return best;
    })();

    return {
      id: i.id,
      name: i.name,
      text: i.text || undefined,
      type: i.type,
      db_info: i.db_info || undefined,
      bounds: [i.x, i.y, i.width, i.height],
      taborder: (i.taborder !== undefined && i.taborder !== -1) ? i.taborder : undefined,
      columns: i.columns || undefined,
      inferred_label: inferred ? { 
          text: inferred.text, 
          label_id: inferred.id, 
          label_name: inferred.name 
      } : undefined
    };
  });

  // 过滤容器和装饰性组件
  const EXCLUDE_TYPES = ["rectangle", "line", "shape", "separator", "layerpane", "hline", "vline", "panel", "buttongroup"];
  return fields.filter(f => {
    const n = f.name.toLowerCase();
    const t = (f.type || "").toLowerCase();
    // 强制保留 FScriptLibrary
    if (t.includes("fscriptlibrary")) return true;
    return !EXCLUDE_TYPES.some(e => n.includes(e) || t.includes(e));
  });
}

async function pruneOrphans(
  prjPath: string,
  writtenFiles: Set<string>,
  writtenDirs: Set<string>,
  stats: Record<string, number>
): Promise<void> {
  const managedCategories = ["流程", "表單", "應用程式"];
  for (const cat of managedCategories) {
    const catPath = path.join(prjPath, cat);
    try {
      const entries = await fsPromises.readdir(catPath, { recursive: true, withFileTypes: true });
      const sortedEntries = entries.sort((a, b) => b.name.length - a.name.length);
      
      for (const entry of sortedEntries) {
         const fullPath = path.normalize(path.join(entry.parentPath, entry.name));
         if (entry.isDirectory()) {
           if (!Array.from(writtenDirs).some(d => d === fullPath || d.startsWith(fullPath + path.sep))) {
              await fsPromises.rm(fullPath, { recursive: true, force: true });
              stats.pruned++;
           }
         } else {
           if (!writtenFiles.has(fullPath)) {
              await fsPromises.unlink(fullPath);
              stats.pruned++;
           }
         }
      }
    } catch (e) {
      // Ignore missing directories
    }
  }
}
