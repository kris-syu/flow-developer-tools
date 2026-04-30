import { z } from "zod";

export const sqlQueryTool = {
  name: "sql_query",
  description: "[运行时: DB] 执行 SQL 查询",
  schema: {
    sql: z.string().describe("SQL 语句"),
    format: z.enum(["table", "json"]).optional().default("table").describe("输出格式")
  }
};

export async function executeSqlQuery(params: any, bridge: any) {
  const code = `return JSON.stringify(ServerAPI.getDbClient().sqlQuery(${JSON.stringify(params.sql)}));`;
  const res = await bridge.execute(code, "pase");
  return {
    content: [{
      type: "text" as const,
      text: res.success ? String(res.value) : `❌ SQL 失败: ${res.error?.message}`
    }]
  };
}
