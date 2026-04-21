// src/resources/pde-context.ts
// 🧠 项目快速简报资源 — AI 上下文优先加载器
//
// 我的 Killer Idea：
// mcp://pde-context/{project}
//
// 单次读取，获取整个项目的"认知全景"——帮助 AI 在
// 第一个 token 就建立正确的工程理解，不需要逐个读取脚本和表单。
//
// 内容包含：
//   1. 项目统计摘要（节点数、表单数、脚本覆盖率）
//   2. Mermaid 拓扑缩略图（只含主流程，不含 Art 节点）
//   3. 热点表单速览（按"可写字段多"排序的 Top 3）
//   4. 脚本覆盖率热力表（哪些节点有/没有自定义逻辑）
//   5. 本地同步状态（来自 .mcp_metadata/sync_log.json）
//   6. 工作建议（基于以上信息的 AI Tip）

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../core/pde-bridge.js";
import { ShadowFS } from "../core/shadow-fs.js";
import { buildAllInOneJS, type AllInOneResult, type NodeInfo } from "../core/pde-templates.js";
import { topologyToMermaid } from "./pde-flows.js";
import { extractFieldDescriptors, extractFlowScriptMethods, FORMS_SCHEME } from "./pde-forms.js";
import { FLOWS_SCHEME } from "./pde-flows.js";

export const CONTEXT_SCHEME = "mcp://pde-context";

// ─── 核心：项目简报生成器 ─────────────────────────────────────────────────────

export interface ProjectBrief {
  project: { id: string; name: string };
  stats: {
    totalNodes: number;
    processNodes: number;
    formNodes: number;
    nodesWithScripts: number;
    scriptCoverage: string;    // "75%" 格式
    totalFormItems: number;
    writableItems: number;
  };
  scriptHeatmap: NodeScriptStatus[];    // 每个节点的脚本状态
  topForms: FormBrief[];                // Top 3 最复杂表单
  mermaidAbbrev: string;                // 精简 Mermaid（50节点以内）
  syncStatus: {
    localFilesCount: number;
    outOfSyncCount: number;
    lastSyncedAt: string | null;
  };
  aiTips: string[];                     // 基于项目状态生成的工作建议
}

interface NodeScriptStatus {
  nodeId: string;
  nodeName: string;
  nodeType: string;
  hooks: Record<string, "✅ has code" | "○ empty">;
}

interface FormBrief {
  name: string;
  id: string;
  writableFields: number;
  totalFields: number;
  hasPostJs: boolean;
  keyFieldNames: string[];     // 前 5 个可写字段名
  uri: string;
}

/** 生成项目快速简报 */
export async function buildProjectBrief(
  data: AllInOneResult,
  shadow: ShadowFS
): Promise<ProjectBrief> {

  // ── 统计 ─────────────────────────────────────────────────────────────────────
  const processNodes = data.nodes.filter(n => n.type !== "Art");
  const formNodes    = data.nodes.filter(n => n.type === "Art" || n.type === "MultiFunction");

  // 脚本热力图
  const scriptHeatmap: NodeScriptStatus[] = processNodes.map(node => {
    const scripts = data.processes[node.id] ?? {};
    const hooks: Record<string, "✅ has code" | "○ empty"> = {};
    for (const [hook, code] of Object.entries(scripts)) {
      hooks[hook] = (code && code.trim().length > 0) ? "✅ has code" : "○ empty";
    }
    return { nodeId: node.id, nodeName: node.name, nodeType: node.type, hooks };
  });

  const nodesWithScripts = scriptHeatmap.filter(n =>
    Object.values(n.hooks).some(v => v === "✅ has code")
  ).length;
  const scriptCoverage = processNodes.length > 0
    ? `${Math.round(nodesWithScripts / processNodes.length * 100)}%`
    : "N/A";

  // 表单速览
  const formBriefs: FormBrief[] = formNodes.map(node => {
    const formData = data.forms[node.id];
    if (!formData) return null;
    const descriptors = extractFieldDescriptors(formData.items);
    const writable = descriptors.filter(d => d.writable);
    return {
      name: node.name,
      id: node.id,
      writableFields: writable.length,
      totalFields: descriptors.length,
      hasPostJs: formData.postJavaScript?.trim().length > 0,
      keyFieldNames: writable.slice(0, 5).map(d => d.name),
      uri: `${FORMS_SCHEME}/${encodeURIComponent(data.info.name)}/${encodeURIComponent(node.name)}`,
    };
  }).filter(Boolean) as FormBrief[];

  // 按可写字段数降序（最复杂的表单优先）
  formBriefs.sort((a, b) => b.writableFields - a.writableFields);
  const topForms = formBriefs.slice(0, 3);

  // 总字段统计
  const totalFormItems = formBriefs.reduce((s, f) => s + f.totalFields, 0);
  const writableItems  = formBriefs.reduce((s, f) => s + f.writableFields, 0);

  // ── Mermaid 缩略图 ────────────────────────────────────────────────────────────
  // 节点过多时截取前 30 个，避免 Mermaid 渲染崩溃
  let mermaidData = data;
  if (processNodes.length > 30) {
    mermaidData = {
      ...data,
      nodes: data.nodes.slice(0, 30),
      topology: data.topology.filter(t =>
        data.nodes.slice(0, 30).some(n => n.id === t.from) &&
        data.nodes.slice(0, 30).some(n => n.id === t.to)
      ),
    };
  }
  const mermaidAbbrev = topologyToMermaid(mermaidData, data.info.name);

  // ── 本地同步状态 ─────────────────────────────────────────────────────────────
  const syncLog = await shadow.readSyncLog(data.info.name).catch(() => ({}));
  const entries = Object.values(syncLog);
  const outOfSync = 0; // 暂无精确对比（需 hash 比对，留给后续版本）
  const latestSync = entries.length === 0
    ? null
    : entries.reduce((latest, e) =>
        e.syncedAt > (latest ?? "") ? e.syncedAt : latest,
        null as string | null
      );

  // ── AI Tips ───────────────────────────────────────────────────────────────────
  const tips: string[] = [];
  if (nodesWithScripts === 0) {
    tips.push("📝 所有节点均未配置自定义脚本，这可能是新专案。建议先读取 pde-flows 了解拓扑再开始编写。");
  } else if (parseFloat(scriptCoverage) < 50) {
    tips.push(`📊 脚本覆盖率 ${scriptCoverage}，较低。有部分节点可能缺少业务规则实现，请检查 scriptHeatmap。`);
  }
  if (topForms.length > 0 && topForms[0].writableFields > 30) {
    tips.push(`⚠️ ${topForms[0].name} 含 ${topForms[0].writableFields} 个可写字段，属于大型表单。建议优先读取其 YAML Schema 再编写脚本。`);
  }
  if (entries.length === 0) {
    tips.push("💡 本专案尚无本地 ES6 存档（sync_log 为空）。第一次推送后将建立本地版本控制。");
  } else if (latestSync && new Date(latestSync).getTime() < Date.now() - 7 * 86400000) {
    tips.push("🕐 最近同步时间超过 7 天，建议重新 Pull 确认 PDE 与本地状态同步。");
  }
  tips.push(`📚 快速跳转链接：\n  - 流程图: ${FLOWS_SCHEME}/${encodeURIComponent(data.info.name)}/mermaid\n  - 表单字典: ${FORMS_SCHEME}/${encodeURIComponent(data.info.name)}`);

  return {
    project: data.info,
    stats: {
      totalNodes: data.nodes.length,
      processNodes: processNodes.length,
      formNodes: formNodes.length,
      nodesWithScripts,
      scriptCoverage,
      totalFormItems,
      writableItems,
    },
    scriptHeatmap,
    topForms,
    mermaidAbbrev,
    syncStatus: {
      localFilesCount: entries.length,
      outOfSyncCount: outOfSync,
      lastSyncedAt: latestSync,
    },
    aiTips: tips,
  };
}

/** 将 ProjectBrief 渲染为 Markdown 简报文档 */
export function renderProjectBrief(brief: ProjectBrief): string {
  const sections: string[] = [
    `# 🗺️ 项目认知简报 — ${brief.project.name}`,
    `> 项目 ID: \`${brief.project.id}\` | 综合简报生成于 \`${new Date().toISOString()}\``,
    ``,
    `---`,
    `## 📊 统计摘要`,
    ``,
    `| 维度 | 数值 |`,
    `|------|------|`,
    `| 流程节点总数 | ${brief.stats.processNodes} |`,
    `| 表单节点总数 | ${brief.stats.formNodes} |`,
    `| 含自定义脚本节点 | ${brief.stats.nodesWithScripts} |`,
    `| 脚本覆盖率 | ${brief.stats.scriptCoverage} |`,
    `| 表单控件总数 | ${brief.stats.totalFormItems} |`,
    `| 可写字段总数 | ${brief.stats.writableItems} |`,
    `| 本地 ES6 存档数 | ${brief.syncStatus.localFilesCount} |`,
    `| 最后同步时间 | ${brief.syncStatus.lastSyncedAt ?? "从未同步"} |`,
    ``,
    `---`,
    `## 🔀 流程拓扑 (Mermaid)`,
    ``,
    `\`\`\`mermaid`,
    brief.mermaidAbbrev,
    `\`\`\``,
    ``,
    `---`,
    `## 📋 关键表单速览 (Top ${brief.topForms.length})`,
    ``,
    ...brief.topForms.map((form, i) => [
      `### ${i + 1}. ${form.name}`,
      `- **可写字段**: ${form.writableFields} | **控件总数**: ${form.totalFields}`,
      `- **postJavaScript**: ${form.hasPostJs ? "✅ 有" : "○ 无"}`,
      form.keyFieldNames.length > 0
        ? `- **主要字段**: \`${form.keyFieldNames.join("`, `")}\``
        : "",
      `- **数据字典**: \`${form.uri}\``,
    ].filter(Boolean).join("\n")),
    ``,
    `---`,
    `## 🌡️ 脚本覆盖热力图`,
    ``,
    `| 节点 | 类型 | preAction | postAction | action | dispatchAction |`,
    `|------|------|-----------|------------|--------|----------------|`,
    ...brief.scriptHeatmap.slice(0, 20).map(n => {
      const h = n.hooks;
      return `| ${n.nodeName.slice(0, 16)} | ${n.nodeType} | ${h.preAction ?? "—"} | ${h.postAction ?? "—"} | ${h.action ?? "—"} | ${h.dispatchAction ?? "—"} |`;
    }),
    brief.scriptHeatmap.length > 20 ? `| *(+${brief.scriptHeatmap.length - 20} 个节点)* | … | … | … | … | … |` : "",
    ``,
    `---`,
    `## 💡 AI 工作建议`,
    ``,
    ...brief.aiTips.map(t => `> ${t}`),
    ``,
  ];

  return sections.filter(s => s !== undefined).join("\n");
}

// ─── Resource 注册 ────────────────────────────────────────────────────────────

export function registerContextResources(
  server: McpServer,
  bridge: PDEBridge,
  shadow: ShadowFS
): void {
  server.resource(
    "pde-context",
    new ResourceTemplate(`${CONTEXT_SCHEME}/{project}`, { list: undefined }),
    async (uri, vars) => {
      const project = decodeURIComponent(String(vars.project));
      const res = await bridge.execute(buildAllInOneJS(project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      const brief  = await buildProjectBrief(data, shadow);
      const report = renderProjectBrief(brief);

      return {
        contents: [{
          uri: uri.href,
          mimeType: "text/plain",
          text: report,
        }],
      };
    }
  );
}
