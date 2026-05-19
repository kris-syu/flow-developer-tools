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
        ...((node as any).properties || {})
      };

      if ((node as any).rules) {
        meta.approval_rules = (node as any).rules.map((r: string, idx: number) => parseIapRule(r, idx));
      }

      if ((node as any).roles) {
        meta.roles = (node as any).roles;
      }
      if ((node as any).goback_settings) {
        meta.goback_settings = (node as any).goback_settings;
      }
      if ((node as any).prosign_settings) {
        meta.prosign_settings = (node as any).prosign_settings;
      }

      const scripts = data.processes[node.id];
      if (scripts) {
        if (scripts.entry_node_id) meta.entry_node_id = scripts.entry_node_id;
        if (scripts.exit_node_ids) meta.exit_node_ids = scripts.exit_node_ids;
      }
      await writeYaml(nodeDir, "meta.yaml", meta, writtenFiles, writtenDirs, stats);

      // 拓扑
      const routes_incoming: any[] = [];
      for (const t of data.topology) {
        if (t.to === node.id) {
          const condStates = (t as any).condInfo?.states || [];
          if (condStates.length > 0) {
            for (const s of condStates) {
              routes_incoming.push({
                from_node: t.from,
                from_name: nodeMap.get(t.from)?.name || "START",
                state_id: s.id,
                trigger_state: s.name,
                is_reject: s.isReject,
                condition: s.condition || undefined
              });
            }
          } else {
            routes_incoming.push({
              from_node: t.from,
              from_name: nodeMap.get(t.from)?.name || "START",
              state_id: "",
              trigger_state: t.label,
              is_reject: false,
              condition: undefined
            });
          }
        }
      }

      const routes_outgoing: any[] = [];
      for (const t of data.topology) {
        if (t.from === node.id) {
          const condStates = (t as any).condInfo?.states || [];
          if (condStates.length > 0) {
            for (const s of condStates) {
              routes_outgoing.push({
                to_node: t.to,
                to_name: nodeMap.get(t.to)?.name || (t.to.startsWith("End") ? "END" : "Unknown"),
                state_id: s.id,
                trigger_state: s.name,
                is_reject: s.isReject,
                condition: s.condition || undefined
              });
            }
          } else {
            routes_outgoing.push({
              to_node: t.to,
              to_name: nodeMap.get(t.to)?.name || (t.to.startsWith("End") ? "END" : "Unknown"),
              state_id: "",
              trigger_state: t.label,
              is_reject: false,
              condition: undefined
            });
          }
        }
      }

      if (routes_incoming.length || routes_outgoing.length) {
        await writeYaml(nodeDir, "topology.yaml", { node_id: node.id, routes_incoming, routes_outgoing }, writtenFiles, writtenDirs, stats);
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
      await writeYaml(artDir, "fields.yaml",
        buildFieldsYaml(formData.items), writtenFiles, writtenDirs, stats);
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
  customHeader?: string
): Promise<void> {
  const fullDir = path.normalize(dir);
  markDirWritten(fullDir, path.dirname(fullDir), writtenDirs); // Ensure parents are marked
  await fsPromises.mkdir(fullDir, { recursive: true });
  const fullPath = path.join(fullDir, filename);
  
  let yamlStr = yaml.dump(content, { schema: yaml.JSON_SCHEMA });
  
  // 优化：将 bounds 和 rel_bounds 转换为简洁的一行格式 [x, y, w, h]
  yamlStr = yamlStr.replace(/(bounds|rel_bounds):\n\s+- (-?\d+)\n\s+- (-?\d+)\n\s+- (-?\d+)\n\s+- (-?\d+)/g, '$1: [$2, $3, $4, $5]');

  const defaultHeader = [
    "# ============================================================================",
    "# [AI READ-ONLY] This file is automatically generated from PDE metadata.",
    "# DO NOT manually edit this file. Your changes will be overwritten.",
    "# To update properties, use the 'update_property' tool.",
    "# ============================================================================"
  ].join("\n");

  yamlStr = (customHeader || defaultHeader) + "\n" + yamlStr;
  
  await fsPromises.writeFile(fullPath, yamlStr, "utf-8");
  writtenFiles.add(path.normalize(fullPath));
  stats.metadata++;
}

/**
 * 解析 IAP 规则字符串 {key=value, key2=[...]}
 */
function parseIapRule(ruleStr: string, index: number): any {
    const raw: any = {};
    const content = ruleStr.trim().replace(/^\{/, "").replace(/\}$/, "");
    
    const pairs = content.split(/, (?=[a-zA-Z]+=[^ ])/);
    for (const pair of pairs) {
        const idx = pair.indexOf("=");
        if (idx !== -1) {
            const k = pair.substring(0, idx).trim();
            const v = pair.substring(idx + 1).trim();
            raw[k] = v;
        }
    }

    // 映射 PDE UI 术语 (精简为 3 种模式)
    const typeMap: Record<string, string> = {
        "0": "表單條件指派",
        "1": "指派組織人員",
        "3": "讀取欄位人員"
    };

    const res: any = {
        order: index,
        rule_name: raw.Synopsis || "未命名規則",
        type: typeMap[raw.RuleType] || `未知(${raw.RuleType})`
    };

    if (raw.RuleType === "3") {
        res.read_field_id = raw.AddASAstID || "Unknown";
    } else {
        res.patterns = parseEvaluationPattern(raw.IapEvaluationPattern || "");
    }

    return res;
}

/**
 * 解析 IAP 判定模式串 [SignFrom;Level;;Condition, ...]
 */
function parseEvaluationPattern(patternStr: string): any[] {
    const res: any[] = [];
    if (!patternStr || patternStr === "[]") return res;

    // 移除外层 []
    const inner = patternStr.trim().replace(/^\[/, "").replace(/\]$/, "");
    
    // 按逗号分割，但要保护条件中的逗号（IAP pattern 通常用分号作为段分隔）
    // 观察：ManagerOf(申请人填单);35;;rdoOpenPoint == false
    const items = inner.split(/, (?=[^;]+;[^;]+;)/);
    
    items.forEach((item, idx) => {
        const parts = item.split(";");
        if (parts.length >= 4) {
            res.push({
                order: idx,
                sign_from: parts[0].trim(),
                to_level: parseInt(parts[1]) || 0,
                condition: parts[3].trim() || "Always"
            });
        }
    });
    
    return res;
}

function buildFieldsYaml(items: FormData["items"]): unknown[] {
  // 1. 建立组件映射 (通过名称和 ID)
  const nameMap = new Map<string, any>();
  const idMap = new Map<string, any>();
  for (const item of items) {
    nameMap.set(item.name, item);
    idMap.set(item.id, item);
  }

  // 2. 解析绝对坐标 (递归累加 Parent 偏移)
  const resolved = items.map(i => {
    let absX = i.x || 0;
    let absY = i.y || 0;
    let current = i;
    const pathSet = new Set<string>();
    
    // 递归查找父容器坐标
    while (current.parent && current.parent !== "FormLayerPane" && current.parent !== "Form") {
      // 处理 dot 路径 parent (如 FormLayerPane.pnlTitle)
      const segments = current.parent.split('.');
      const parentName = segments[segments.length - 1];
      
      if (pathSet.has(parentName)) break;
      pathSet.add(parentName);
      
      const parentItem = nameMap.get(parentName);
      if (parentItem) {
        absX += (parentItem.x || 0);
        absY += (parentItem.y || 0);
        current = parentItem;
      } else {
        break;
      }
    }
    return { ...i, absX, absY };
  });

  // 3. 识别标签、容器和障碍物 (Rectangle)
  const isLabelType = (i: any) => {
    const t = (i.type || "").toLowerCase();
    const c = (i.component || "").toLowerCase();
    const n = i.name.toLowerCase();
    const txt = (i.text || "").trim();
    const isL = t.includes("label") || c.includes("label") || n.includes("label") || n.includes("lbl");
    const isD = /^(label|lbl|textfield|button|panel|rectangle|line)\d+$/i.test(n);
    return isL && (txt.length > 0 || !isD);
  };

  const labels = resolved.filter(isLabelType);
  const rectangles = resolved.filter(i => (i.type || "").toLowerCase().includes("rectangle"));

  // 4. 字段处理与标签推断
  const fields = resolved.map(i => {
    const name = i.name.toLowerCase();
    const type = (i.type || "").toLowerCase();
    const comp = (i.component || "").toLowerCase();
    const isLabel = isLabelType(i);
    
    const inferred = isLabel ? undefined : (() => {
      let minWeight = Infinity;
      let best: { text: string; id: string; name: string } | undefined = undefined;

      for (const lbl of labels) {
        if (lbl.id === i.id) continue;
        
        // 准则 A: 容器隔离 (必须在同一个 Parent 下，或者 Parent 就是该容器)
        if (lbl.parent !== i.parent) continue;

        // 准则 B: 障碍物检测 (Rectangle 阻断)
        const hasBarrier = rectangles.some(r => {
            if (r.parent !== i.parent) return false;
            // 忽略太小的矩形（可能是标签背景或装饰）
            if (r.width < 150 && r.height < 100) return false;

            // 使用中心点判定，避免边缘重叠导致的误阻断
            const iCX = i.absX + i.width / 2;
            const iCY = i.absY + i.height / 2;
            const lCX = lbl.absX + lbl.width / 2;
            const lCY = lbl.absY + lbl.height / 2;

            const iIn = iCX >= r.absX && iCX <= r.absX + r.width && iCY >= r.absY && iCY <= r.absY + r.height;
            const lIn = lCX >= r.absX && lCX <= r.absX + r.width && lCY >= r.absY && lCY <= r.absY + r.height;
            return iIn !== lIn;
        });
        if (hasBarrier) continue;

        // 准则 C: 距离计算 (基于绝对坐标)
        const dx = i.absX - (lbl.absX + lbl.width); // 标签在左侧
        const dy = i.absY - lbl.absY;
        
        // 简化：优先考虑水平左侧，其次是垂直上方
        let weight = 2.0;
        const dist = Math.sqrt(Math.pow(i.absX - lbl.absX, 2) + Math.pow(i.absY - lbl.absY, 2));

        // 准则 C1: 水平对齐优先 (同一行)
        if (Math.abs(dy) < 12) {
          if (dx >= 0) {
            weight = 0.1; // 同行左侧 (极高优先级，哪怕距离远)
          } else {
            weight = 3.0; // 同行右侧 (极低优先级)
          }
        } 
        // 准则 C2: 紧邻左上方
        else if (dx >= 0 && dx < 100 && dy > 0 && dy < 50) {
            weight = 0.5; 
        }
        // 准则 C3: 正上方
        else if (dy > 0 && dy < 50 && Math.abs(i.absX - lbl.absX) < 20) {
            weight = 0.8;
        }

        const weightedDist = dist * weight;
        // 同行标签的距离限制放宽到 800
        const maxDist = Math.abs(dy) < 12 ? 800 : 500;
        if (weightedDist < minWeight && dist < maxDist) {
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
      bounds: [i.absX, i.absY, i.width, i.height], // 输出绝对坐标
      rel_bounds: [i.x, i.y, i.width, i.height],   // 保留原始相对坐标
      parent: i.parent !== "FormLayerPane" ? i.parent : undefined,
      taborder: (i.taborder !== undefined && i.taborder !== -1) ? i.taborder : undefined,
      columns: i.columns || undefined,
      inferred_label: inferred ? { 
          text: inferred.text, 
          label_id: inferred.id, 
          label_name: inferred.name 
      } : undefined
    };
  });

  // 5. 过滤并按视觉位置排序: Top -> Bottom, Left -> Right
  const EXCLUDE_TYPES = ["rectangle", "line", "shape", "separator", "layerpane", "hline", "vline", "buttongroup"];
  const filtered = fields.filter(f => {
    const n = f.name.toLowerCase();
    const t = (f.type || "").toLowerCase();
    if (t.includes("fscriptlibrary")) return true;
    // 允许 Panel 出现在输出中，因为用户说 fields.yaml 需要支持记录 Panel
    if (t.includes("panel")) return true; 
    return !EXCLUDE_TYPES.some(e => n.includes(e) || t.includes(e));
  });

  return filtered.sort((a: any, b: any) => {
    const [ax, ay] = a.bounds;
    const [bx, by] = b.bounds;
    // 如果纵坐标差距小于 15px，视为同一行，按横坐标排序
    if (Math.abs(ay - by) < 15) {
        return ax - bx;
    }
    // 否则按纵坐标排序
    return ay - by;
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
