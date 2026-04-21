// src/resources/pde-forms.ts
// 数据字典资源 — 将 FormData 提炼为富语义 YAML Schema
//
// URI: mcp://pde-forms/{project}[/{formName}]
// 
// 核心价值：把 fcomponent.FTextField 这样的 Java 类名，转化为
// AI 可以真正理解的语义字段描述（semantic_type / role / label 推断）

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { PDEBridge } from "../core/pde-bridge.js";
import {
  buildAllInOneJS,
  type AllInOneResult, type FormItem, type NodeInfo
} from "../core/pde-templates.js";

export const FORMS_SCHEME = "mcp://pde-forms";

// ─── 组件类型语义映射 — 核心知识库 ────────────────────────────────────────────

interface ComponentMeta {
  semanticType: string;   // AI 友好的逻辑类型
  role: string;           // UI 职责描述
  writable: boolean;      // 是否为输入控件（false = 只读/布局）
  afClass: string;        // Agentflow 组件 Java 类对应的简称
}

/** fcomponent.FXxx → 语义元数据映射 */
const COMPONENT_MAP: Record<string, ComponentMeta> = {
  // ─ 输入类 ─
  FTextField:        { semanticType: "string",     role: "单行文本输入",   writable: true,  afClass: "FTextField" },
  FTextArea:         { semanticType: "text",        role: "多行文本输入",   writable: true,  afClass: "FTextArea" },
  FComboBox:         { semanticType: "enum",        role: "可输入下拉选择", writable: true,  afClass: "FComboBox" },
  FCheckBox:         { semanticType: "boolean",     role: "复选框",         writable: true,  afClass: "FCheckBox" },
  FRadioButton:      { semanticType: "enum-radio",  role: "单选按钮",       writable: true,  afClass: "FRadioButton" },
  FPasswordField:    { semanticType: "password",    role: "密码输入",       writable: true,  afClass: "FPasswordField" },
  FAttachedFile:     { semanticType: "file",        role: "附件上传",       writable: true,  afClass: "FAttachedFile" },
  // ─ 日期/时间类 ─（通常用 FTextField + OtherComponent 包装）
  OtherComponent:    { semanticType: "date",        role: "日期选择器",     writable: true,  afClass: "DatePicker" },
  // ─ 操作类 ─
  FButton:           { semanticType: "action",      role: "操作按钮",       writable: false, afClass: "FButton" },
  FButtonGroup:      { semanticType: "action-group",role: "操作按钮组",     writable: false, afClass: "FButtonGroup" },
  // ─ 数据视图类 ─
  FTableScrollPane:  { semanticType: "table",       role: "数据表格视图",   writable: false, afClass: "FTableScrollPane" },
  FScriptLibrary:    { semanticType: "library",     role: "表单级 JS 函式库", writable: false, afClass: "FScriptLibrary" },
  // ─ 只读/布局类 ─
  FLabel:            { semanticType: "display",     role: "只读标签",       writable: false, afClass: "FLabel" },
  FImageLabel:       { semanticType: "image",       role: "图片标签",       writable: false, afClass: "FImageLabel" },
  FPanel:            { semanticType: "container",   role: "面板容器",       writable: false, afClass: "FPanel" },
  FRectangle:        { semanticType: "decoration",  role: "装饰矩形",       writable: false, afClass: "FRectangle" },
  AFLayeredPane:     { semanticType: "root",        role: "表单根容器",     writable: false, afClass: "AFLayeredPane" },
};

/** 从 Java 完整类名（fcomponent.FTextField）提取简类名（FTextField） */
function extractShortClass(fullType: string): string {
  // 处理：fcomponent.FTextField → FTextField
  //        eformcommon.eformbeans.AFLayeredPane → AFLayeredPane
  //        OtherComponent → OtherComponent
  return fullType.split(".").pop() ?? fullType;
}

/** 从 item name 推断 label（命名规约：lbl/txt/cbo/chk/btn/tar/cal/rdo/tab 前缀） */
function inferLabelFromName(name: string): string | null {
  // 常见的 Label 存在于同一个 FormItem 的 Label 控件（相邻 Label 关联策略）
  // 此处只做前缀提示，精确 Label 提取需要 UI 布局解析（超出 MCP 范围）
  const prefixMap: Record<string, string> = {
    txt: "文字输入",
    tar: "多行文字",
    cbo: "下拉选择",
    chk: "开关",
    rdo: "单选",
    btn: "按钮",
    cal: "日期",
    tab: "表格",
    lbl: "标签",
    lab: "标签",
    tmp: "隐藏暂存",
  };
  const prefix = /^([a-z]{2,4})[A-Z_]/.exec(name)?.[1]?.toLowerCase();
  if (prefix && prefixMap[prefix]) {
    return prefixMap[prefix];
  }
  return null;
}

// ─── flowScript XML 解析 ─────────────────────────────────────────────────────

interface FlowScriptMethod {
  name: string;
  /** method 的触发场景（基于方法名推断）*/
  trigger: string;
}

/** 从 flowScript XML 字符串中提取 Method 定义列表（不解码 Base64 内容） */
export function extractFlowScriptMethods(xmlStr: string): FlowScriptMethod[] {
  if (!xmlStr || xmlStr.trim().length === 0) return [];
  const methods: FlowScriptMethod[] = [];
  // <Method name="ApplyBtn" hash="0">...</Method>
  const re = /<Method[^>]*\bname="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xmlStr)) !== null) {
    const name = m[1];
    // 推断触发场景（基于按钮 ID 命名规约）
    let trigger = "点击触发";
    if (/^btn/i.test(name)) trigger = "按钮点击触发（flowScript.onClick）";
    else if (/^submit|apply|save/i.test(name)) trigger = "表单提交触发";
    else if (/^init|load/i.test(name)) trigger = "表单加载初始化";
    else if (/^validate|check/i.test(name)) trigger = "验证触发";
    methods.push({ name, trigger });
  }
  return methods;
}

// ─── 核心：FormItem → YAML 结构 ──────────────────────────────────────────────

/** AI 友好的字段描述 */
export interface FieldDescriptor {
  id: string;
  name: string;
  semantic_type: string;
  role: string;
  java_class: string;     // 完整 Java 类名
  writable: boolean;
  /** 推断的 label 提示（不精确，需人工核实）*/
  label_hint: string | null;
  events: Array<{ hook: string; hasCode: boolean; codePreview: string | null }>;
  flow_methods: FlowScriptMethod[];
  /** 是否有任何行为绑定（用于快速过滤纯布局控件）*/
  has_behavior: boolean;
}

/** 将原始 FormItem 数组转换为语义化字段描述数组 */
export function extractFieldDescriptors(items: FormItem[]): FieldDescriptor[] {
  return items.map(item => {
    const shortClass = extractShortClass(item.type);
    const meta = COMPONENT_MAP[shortClass] ?? {
      semanticType: "unknown",
      role: "未知组件",
      writable: false,
      afClass: shortClass,
    };

    const events = Object.entries(item.events)
      .filter(([, code]) => code && code.trim().length > 0)
      .map(([hook, code]) => ({
        hook,
        hasCode: true,
        // 只提供前 120 字符预览，避免撑爆上下文
        codePreview: code.trim().slice(0, 120) + (code.length > 120 ? "…" : ""),
      }));

    const flowMethods = extractFlowScriptMethods(item.flowScript ?? "");
    const labelHint = inferLabelFromName(item.name);

    return {
      id: item.id,
      name: item.name,
      semantic_type: meta.semanticType,
      role: meta.role,
      java_class: item.type,       // 保留完整 Java 类名
      writable: meta.writable,
      label_hint: labelHint,
      events,
      flow_methods: flowMethods,
      has_behavior: events.length > 0 || flowMethods.length > 0,
    };
  });
}

// ─── YAML 序列化（不引入外部 YAML 库） ────────────────────────────────────────

function yamlStr(s: string): string {
  // 含特殊字符时加引号，纯 ASCII 则裸写
  if (/[:#\[\]{}&*!,|>"'\n]/.test(s) || s.startsWith(" ") || s === "") {
    return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return s;
}

function indent(n: number, line: string): string {
  return " ".repeat(n * 2) + line;
}

/** 将 FieldDescriptor[] 序列化为 YAML 字符串 */
function fieldsToYaml(descriptors: FieldDescriptor[]): string {
  const lines: string[] = [];

  for (const f of descriptors) {
    lines.push(`- id: ${yamlStr(f.id)}`);
    lines.push(indent(1, `name: ${yamlStr(f.name)}`));
    lines.push(indent(1, `semantic_type: ${f.semantic_type}`));
    lines.push(indent(1, `role: ${yamlStr(f.role)}`));
    lines.push(indent(1, `java_class: ${yamlStr(f.java_class)}`));
    lines.push(indent(1, `writable: ${f.writable}`));
    if (f.label_hint) {
      lines.push(indent(1, `label_hint: ${yamlStr(f.label_hint)}`));
    }
    if (f.events.length > 0) {
      lines.push(indent(1, `events:`));
      for (const ev of f.events) {
        lines.push(indent(2, `- hook: ${yamlStr(ev.hook)}`));
        if (ev.codePreview) {
          lines.push(indent(3, `preview: ${yamlStr(ev.codePreview)}`));
        }
      }
    }
    if (f.flow_methods.length > 0) {
      lines.push(indent(1, `flow_methods:`));
      for (const m of f.flow_methods) {
        lines.push(indent(2, `- name: ${yamlStr(m.name)}`));
        lines.push(indent(3, `trigger: ${yamlStr(m.trigger)}`));
      }
    }
  }

  return lines.join("\n");
}

/** 生成完整的表单 YAML Schema 文档 */
export function formToYamlSchema(
  formNode: NodeInfo,
  formData: { postJavaScript: string; items: FormItem[]; states: { id: string; name: string }[] },
  project: string
): string {
  const descriptors = extractFieldDescriptors(formData.items);
  const writableFields  = descriptors.filter(d => d.writable);
  const behaviorFields  = descriptors.filter(d => d.has_behavior);
  const displayOnly     = descriptors.filter(d => !d.writable && !d.has_behavior);

  const lines: string[] = [
    `# [SYSTEM GENERATED by Agentflow MCP Server]`,
    `# 数据字典 — ${formNode.name}`,
    `# 专案: ${project} | 节点 ID: ${formNode.id}`,
    `# 生成时间: ${new Date().toISOString()}`,
    `#`,
    `# ⚠️ 此文件由 MCP Server 动态生成，含语义推断信息（label_hint 仅供参考）`,
    `# 📖 reading guide:`,
    `#   semantic_type: AI 逻辑类型（string/enum/boolean/table/action 等）`,
    `#   role: UI 职责中文描述`,
    `#   writable: true = 用户可输入的字段`,
    `#   has_behavior: true = 含事件绑定或 flowScript 方法`,
    `#`,
    ``,
    `form:`,
    `  name: ${yamlStr(formNode.name)}`,
    `  artifact_id: ${yamlStr(formNode.id)}`,
    `  type: ${formNode.type === "MultiFunction" ? "Application" : "Form"}`,
    ``,
    `  # ── 统计摘要 ─────────────────────────────────────────────────────`,
    `  stats:`,
    `    total_fields: ${descriptors.length}`,
    `    writable_fields: ${writableFields.length}`,
    `    fields_with_behavior: ${behaviorFields.length}`,
    `    display_only_fields: ${displayOnly.length}`,
    `    has_post_javascript: ${formData.postJavaScript?.trim().length > 0}`,
    ``,
  ];

  // 表单状态
  if (formData.states && formData.states.length > 0) {
    lines.push(`  # ── 工单状态 ──────────────────────────────────────────────────`);
    lines.push(`  states:`);
    for (const s of formData.states) {
      lines.push(`    - id: ${yamlStr(s.id)}`);
      lines.push(`      name: ${yamlStr(s.name)}`);
    }
    lines.push(``);
  }

  // postJavaScript（每次加载表单时运行的浏览器端脚本）
  if (formData.postJavaScript?.trim().length > 0) {
    const previewed = formData.postJavaScript.trim().slice(0, 200);
    lines.push(`  # ── 表单级 postJavaScript ────────────────────────────────────`);
    lines.push(`  # 在表单渲染完成后执行，可设置初始值、控制控件显隐`);
    lines.push(`  post_javascript_preview: ${yamlStr(previewed + (formData.postJavaScript.length > 200 ? "…" : ""))}`);
    lines.push(``);
  }

  // ── 核心输入字段 ─────────────────────────────────────────────────────────────
  lines.push(`  # ── 可写输入字段（writable=true）── AI 编写表单逻辑的主要目标`);
  lines.push(`  writable_fields:`);
  lines.push(fieldsToYaml(writableFields).split("\n").map(l => `    ${l}`).join("\n"));
  lines.push(``);

  // ── 有行为的控件（按钮/脚本触发器）──────────────────────────────────────────
  if (behaviorFields.filter(d => !d.writable).length > 0) {
    lines.push(`  # ── 行为控件（有事件绑定或 flowScript，但非输入）── 操作按钮、触发器`);
    lines.push(`  behavior_controls:`);
    const behaviorOnly = behaviorFields.filter(d => !d.writable);
    lines.push(fieldsToYaml(behaviorOnly).split("\n").map(l => `    ${l}`).join("\n"));
    lines.push(``);
  }

  // ── 只读/布局控件（简表） ─────────────────────────────────────────────────
  if (displayOnly.length > 0) {
    lines.push(`  # ── 布局/只读控件（不含行为，仅作 UI 布局参考）`);
    lines.push(`  display_only_controls:`);
    // 只输出 id/name/role，不展开事件（这些控件没有事件）
    for (const d of displayOnly) {
      lines.push(`    - id: ${yamlStr(d.id)}`);
      lines.push(`      name: ${yamlStr(d.name)}`);
      lines.push(`      role: ${yamlStr(d.role)}`);
    }
  }

  return lines.join("\n");
}

// ─── Resource 注册 ────────────────────────────────────────────────────────────

export function registerFormsResources(server: McpServer, bridge: PDEBridge): void {
  // LIST: 列出专案所有表单
  server.resource(
    "pde-forms-list",
    new ResourceTemplate(`${FORMS_SCHEME}/{project}`, { list: undefined }),
    async (_uri, vars) => {
      const project = decodeURIComponent(String(vars.project));
      const res = await bridge.execute(buildAllInOneJS(project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      // 只列 Art 节点（表单）
      const formNodes = data.nodes.filter(n => n.type === "Art" || n.type === "MultiFunction");
      return {
        contents: formNodes.map(node => {
          const formData = data.forms[node.id];
          const itemCount = formData?.items?.length ?? 0;
          const writableCount = formData?.items?.filter(i => {
            const cls = i.type.split(".").pop() ?? "";
            return COMPONENT_MAP[cls]?.writable ?? false;
          }).length ?? 0;
          return {
            uri: `${FORMS_SCHEME}/${encodeURIComponent(project)}/${encodeURIComponent(node.name)}`,
            mimeType: "text/plain",
            text: [
              `# ${node.name} (${node.type})`,
              `# ID: ${node.id}`,
              `# 控件数: ${itemCount} | 可写字段: ${writableCount}`,
            ].join("\n"),
          };
        }),
      };
    }
  );

  // READ: 单个表单的完整 YAML Schema
  server.resource(
    "pde-form-schema",
    new ResourceTemplate(`${FORMS_SCHEME}/{project}/{formName}`, { list: undefined }),
    async (uri, vars) => {
      const project  = decodeURIComponent(String(vars.project));
      const formName = decodeURIComponent(String(vars.formName));

      const res = await bridge.execute(buildAllInOneJS(project));
      if (!res.success) throw new Error(res.error?.message || "PDE bridge failure");
      const data: AllInOneResult = JSON.parse(res.value || "{}");
      if ((data as any).error) throw new Error((data as any).error);

      // 查找对应的表单节点
      const formNode = data.nodes.find(n =>
        (n.type === "Art" || n.type === "MultiFunction") &&
        (n.name === formName || n.name.includes(formName))
      );
      if (!formNode) {
        throw new Error(
          `表单未找到: ${formName}\n` +
          `可用表单: ${data.nodes.filter(n => n.type === "Art").map(n => n.name).join(", ")}`
        );
      }

      const formData = data.forms[formNode.id];
      if (!formData) {
        throw new Error(`表单 ${formName} 无控件数据（可能是空表单）`);
      }

      const yamlContent = formToYamlSchema(formNode, formData, project);
      return {
        contents: [{
          uri: uri.href,
          mimeType: "text/plain",
          text: yamlContent,
        }],
      };
    }
  );
}
