// src/types/type-resource.ts
// 注册虚拟类型定义为 MCP Resource

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  RHINO_GLOBALS_DTS,
  AGENTFLOW_API_DTS,
  LOADLIBRARY_STUBS_DTS,
} from "./agentflow-types.js";

const SCHEME = "mcp://pde-scripts";

const VIRTUAL_TYPES: Record<string, { content: string; description: string }> = {
  "rhino-globals.d.ts": {
    content: RHINO_GLOBALS_DTS,
    description: "Rhino 全局变量 (dataMap, CONTEXT, Server, MyTask, java.*)",
  },
  "agentflow-api.d.ts": {
    content: AGENTFLOW_API_DTS,
    description: "Agentflow WFCI API + loadLibrary 类库 (DBUtil, SystemConfig)",
  },
  "loadlibrary-stubs.d.ts": {
    content: LOADLIBRARY_STUBS_DTS,
    description: "本工作区已知的 loadLibrary 类库存根 (#include 类型占位)",
  },
};

export function registerTypeResources(server: McpServer): void {
  // LIST: 枚举所有虚拟类型文件
  server.resource(
    "pde-types-list",
    new ResourceTemplate(`${SCHEME}/__types__`, { list: undefined }),
    async () => ({
      contents: Object.entries(VIRTUAL_TYPES).map(([name, { description }]) => ({
        uri: `${SCHEME}/__types__/${name}`,
        mimeType: "text/plain",
        text: `// ${description}\n// 使用 Read Resource 获取完整内容`,
      })),
    })
  );

  // READ: 读取单个虚拟类型文件
  server.resource(
    "pde-type-file",
    new ResourceTemplate(`${SCHEME}/__types__/{filename}`, { list: undefined }),
    async (_uri, vars) => {
      const filename = String(vars.filename);
      const entry = VIRTUAL_TYPES[filename];
      if (!entry) {
        throw new Error(
          `虚拟类型文件不存在: ${filename}\n` +
          `可用文件：${Object.keys(VIRTUAL_TYPES).join(", ")}`
        );
      }
      return {
        contents: [{
          uri: `${SCHEME}/__types__/${filename}`,
          mimeType: "text/plain",
          text: entry.content,
        }],
      };
    }
  );
}
