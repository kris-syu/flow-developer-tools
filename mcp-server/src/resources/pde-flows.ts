// src/resources/pde-flows.ts
// 视觉地图资源 — 将 AllInOneResult 拓扑转换为 Mermaid 流程图
//
// URI: mcp://pde-flows/{project}[/{format}]
// format: "mermaid" (default) | "stateDiagram" | "json"

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../core/pde-bridge.js";
import { buildAllInOneJS, type AllInOneResult, type NodeInfo, type TopologyLink } from "../core/pde-templates.js";

export const FLOWS_SCHEME = "mcp://pde-flows";

// ─── 节点形状与样式映射 ───────────────────────────────────────────────────────

/** Agentflow 节点类型 → Mermaid 形状 + CSS class */
const NODE_STYLE: Record<string, { open: string; close: string; cls: string; icon: string }> = {
  Process:                        { open: "[/\"",  close: "\"/]", cls: "proc",  icon: "⚙️" },
  SignProcess:                    { open: "[[\"",  close: "\"]]", cls: "sign",  icon: "✍️" },
  IntegratedAuthorizationProcess: { open: "{{\"",  close: "\"}}", cls: "iap",   icon: "🔐" },
  MultiFunction:                  { open: "[\"",   close: "\"]",  cls: "mfp",   icon: "📦" },
  Art:                            { open: "([\"",  close: "\"])", cls: "art",   icon: "📋" },
  // fallback
  DEFAULT:                        { open: "[\"",   close: "\"]",  cls: "node",  icon: "◻️" },
};

/** 所有 Mermaid classDef 颜色定义 */
const MERMAID_CLASS_DEFS = [
  `classDef proc fill:#3d85c8,color:#fff,stroke:#2c5f8a,stroke-width:2px`,
  `classDef sign fill:#e69138,color:#fff,stroke:#b45309,stroke-width:2px`,
  `classDef iap fill:#8e44ad,color:#fff,stroke:#6c3483,stroke-width:2px`,
  `classDef mfp fill:#16a085,color:#fff,stroke:#0e6655,stroke-width:2px`,
  `classDef art fill:#2e7d32,color:#fff,stroke:#1b5e20,stroke-width:2px`,
  `classDef start fill:#263238,color:#fff,stroke:#000,stroke-width:2px`,
  `classDef terminus fill:#b71c1c,color:#fff,stroke:#7f0000,stroke-width:2px`,
].join("\n");

// ─── 核心：Mermaid 流程图生成器 ──────────────────────────────────────────────

/**
 * 将 AllInOneResult 转换为 Mermaid flowchart TD 字符串
 * 
 * 图表特性：
 * - 节点形状区分 Process/Sign/IAP/Art/Mfp
 * - 节点上的 📝 图标表示含有自定义脚本
 * - 边上显示跳转状态（trigger state）名称
 * - 自动识别并标注入口节点（虚拟 START）和出口节点
 */
export function topologyToMermaid(data: AllInOneResult, project: string): string {
  const nodeMap = new Map<string, NodeInfo>(data.nodes.map(n => [n.id, n]));

  // 统计哪些节点有脚本
  const hasScript = new Set<string>();
  for (const [id, scripts] of Object.entries(data.processes)) {
    if (Object.values(scripts).some(s => s && s.trim().length > 0)) {
      hasScript.add(id);
    }
  }
  for (const [id, form] of Object.entries(data.forms)) {
    const hasEvents = form.items.some(i => Object.values(i.events).some(e => e?.trim()));
    const hasPost = form.postJavaScript?.trim().length > 0;
    if (hasEvents || hasPost) hasScript.add(id);
  }

  // 找入口/出口节点
  const hasIncoming = new Set(data.topology.map(t => t.to));
  const hasOutgoing = new Set(data.topology.map(t => t.from));

  // 生成安全的 Mermaid 节点 ID（只含字母数字+下划线）
  const safeId = (id: string) => "N" + id.replace(/\W/g, "_");

  const lines: string[] = [
    `%% Agentflow 流程图 — ${project}`,
    `%% 生成时间: ${new Date().toISOString()}`,
    `flowchart TD`,
    ``,
    `  %% ─── 样式定义 ─────────────────────────────────────────────`,
  ];

  // 添加 classDef（2个空格缩进）
  for (const def of MERMAID_CLASS_DEFS.split("\n")) {
    lines.push(`  ${def}`);
  }
  lines.push(``);

  // ── 虚拟起点（无入边的流程节点）────────────────────────────────────────────
  const entryNodes = data.nodes.filter(n =>
    n.type !== "Art" &&   // 表单不参与拓扑起点
    !hasIncoming.has(n.id)
  );
  if (entryNodes.length > 0) {
    lines.push(`  %% ─── 入口 ─────────────────────────────────────────────────`);
    lines.push(`  START([\"🚀 流程起点\"]):::start`);
    for (const en of entryNodes) {
      lines.push(`  START --> ${safeId(en.id)}`);
    }
    lines.push(``);
  }

  // ── 节点定义 ─────────────────────────────────────────────────────────────────
  lines.push(`  %% ─── 节点 ─────────────────────────────────────────────────`);
  const flowNodes = data.nodes.filter(n => n.type !== "Art"); // 表单不进主流程图
  for (const node of flowNodes) {
    const style = NODE_STYLE[node.type] ?? NODE_STYLE.DEFAULT;
    const scriptIcon = hasScript.has(node.id) ? " 📝" : "";
    // 截断过长名称，避免 Mermaid 渲染溢出
    const label = node.name.length > 20 ? node.name.slice(0, 18) + "…" : node.name;
    lines.push(`  ${safeId(node.id)}${style.open}${style.icon} ${label}${scriptIcon}${style.close}:::${style.cls}`);
  }
  lines.push(``);

  // ── 边定义 ───────────────────────────────────────────────────────────────────
  lines.push(`  %% ─── 跳转边 ───────────────────────────────────────────────`);
  for (const link of data.topology) {
    const from = nodeMap.get(link.from);
    const to   = nodeMap.get(link.to);
    if (!from || !to) continue;
    if (from.type === "Art" || to.type === "Art") continue; // 跳过表单-流程连接

    const labelPart = link.label ? `|"${link.label}"| ` : "";
    const condPart  = link.coj ? ` %% COJ: ${link.coj}` : "";
    lines.push(`  ${safeId(link.from)} -->${labelPart}${safeId(link.to)}${condPart}`);
  }
  lines.push(``);

  // ── 出口节点 ─────────────────────────────────────────────────────────────────
  const exitNodes = data.nodes.filter(n =>
    n.type !== "Art" &&
    !hasOutgoing.has(n.id) &&
    hasIncoming.has(n.id)
  );
  if (exitNodes.length > 0) {
    lines.push(`  %% ─── 出口 ─────────────────────────────────────────────────`);
    lines.push(`  END([\"🏁 结束\"]):::terminus`);
    for (const en of exitNodes) {
      lines.push(`  ${safeId(en.id)} --> END`);
    }
  }

  return lines.join("\n");
}

/**
 * 生成 Mermaid stateDiagram-v2（以触发状态命名各阶段，聚焦业务语义）
 * 
 * stateDiagram-v2 更适合展示表单生命周期，流程拓扑用 flowchart
 */
export function topologyToStateDiagram(data: AllInOneResult, project: string): string {
  const nodeMap = new Map<string, NodeInfo>(data.nodes.map(n => [n.id, n]));
  const lines = [
    `%% Agentflow 状态机 — ${project}`,
    `stateDiagram-v2`,
    `  [*] --> 流程进行中`,
    ``,
  ];

  // 收集所有触发状态名 → 状态节点
  const stateNames = new Set<string>();
  for (const link of data.topology) {
    if (link.label) stateNames.add(link.label);
  }
  for (const name of stateNames) {
    lines.push(`  ${name.replace(/\s/g, "_")} : ${name}`);
  }
  lines.push(``);

  // 节点 → 状态转移
  for (const link of data.topology) {
    const from = nodeMap.get(link.from);
    const to   = nodeMap.get(link.to);
    if (!from || !to) continue;
    const fromLabel = from.name.slice(0, 15);
    const toLabel   = to.name.slice(0, 15);
    const trigger   = link.label || "→";
    lines.push(`  ${fromLabel.replace(/\s/g, "_")} --> ${toLabel.replace(/\s/g, "_")} : ${trigger}`);
  }
  lines.push(`  流程进行中 --> [*]`);

  return lines.join("\n");
}

// ─── Resource 注册 ────────────────────────────────────────────────────────────

export function registerFlowsResources(server: McpServer, bridge: PDEBridge): void {
  // LIST: 列出专案有哪些可视化视图
  server.resource(
    "pde-flows-list",
    new ResourceTemplate(`${FLOWS_SCHEME}/{project}`, { list: undefined }),
    async (_uri, vars) => {
      const project = decodeURIComponent(String(vars.project));
      return {
        contents: [
          {
            uri: `${FLOWS_SCHEME}/${encodeURIComponent(project)}/mermaid`,
            mimeType: "text/plain",
            text: `// Mermaid flowchart TD — 主流程拓扑图`,
          },
          {
            uri: `${FLOWS_SCHEME}/${encodeURIComponent(project)}/stateDiagram`,
            mimeType: "text/plain",
            text: `// Mermaid stateDiagram-v2 — 状态机视图`,
          },
          {
            uri: `${FLOWS_SCHEME}/${encodeURIComponent(project)}/json`,
            mimeType: "application/json",
            text: `// 原始拓扑 JSON（nodes + topology）`,
          },
        ],
      };
    }
  );

  // READ: 按格式返回可视化内容
  server.resource(
    "pde-flows-view",
    new ResourceTemplate(`${FLOWS_SCHEME}/{project}/{format}`, { list: undefined }),
    async (uri, vars) => {
      const project = decodeURIComponent(String(vars.project));
      const format  = String(vars.format ?? "mermaid");

      const res = await bridge.execute(buildAllInOneJS(project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      let content: string;
      let mime: string;

      switch (format) {
        case "stateDiagram":
          content = topologyToStateDiagram(data, project);
          mime = "text/plain";
          break;
        case "json":
          content = JSON.stringify({
            project: data.info,
            nodeCount: data.nodes.length,
            edgeCount: data.topology.length,
            nodes: data.nodes.map(n => ({
              id: n.id, name: n.name, type: n.type, parentID: n.parentID
            })),
            topology: data.topology,
          }, null, 2);
          mime = "application/json";
          break;
        case "mermaid":
        default:
          content = topologyToMermaid(data, project);
          mime = "text/plain";
          break;
      }

      return {
        contents: [{ uri: uri.href, mimeType: mime, text: content }],
      };
    }
  );
}
