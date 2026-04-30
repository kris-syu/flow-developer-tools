// src/tools/doc/api-browser.ts
import { z } from "zod";
import { DocParser } from "../../docs/doc-parser.js";

export const searchDocsTool = {
  name: "search_docs",
  description: "[文档: API] 搜索 PASE (Rhino) 或 WFCI 类名与方法",
  schema: {
    query: z.string().describe("搜索关键词"),
    ns: z.enum(["pase", "wfci"]).optional().default("pase").describe("命名空间")
  }
};

export async function executeSearchDocs(params: any, parser: DocParser) {
  const results = await parser.search(params.query, params.ns);
  return { content: [{ type: "text" as const, text: JSON.stringify(results, null, 2) }] };
}

export const inspectDocTool = {
  name: "inspect_doc",
  description: "[文档: API] 获取指定类或接口的详细文档",
  schema: {
    className: z.string().describe("类名"),
    ns: z.enum(["pase", "wfci"]).describe("命名空间")
  }
};

export async function executeInspectDoc(params: any, parser: DocParser) {
  const details = await parser.getDetails(params.className, params.ns);
  return { content: [{ type: "text" as const, text: details }] };
}
