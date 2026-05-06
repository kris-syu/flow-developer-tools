import { z } from "zod";

export const sqlQueryTool = {
  name: "sql_query",
  description: "[运行时: DB] 执行 SQL 查询",
  schema: {
    sql: z.string().describe("SQL 语句"),
    format: z.enum(["table", "json"]).optional().default("table").describe("输出格式")
  }
};

import { DbClient, formatAsTable } from "../../core/db-client.js";
export async function executeSqlQuery(params: any, db: DbClient) {
  try {
    const results = await db.query(params.sql);
    const output = params.format === "table" ? formatAsTable(results) : JSON.stringify(results, null, 2);
    return {
      content: [{
        type: "text" as const,
        text: output
      }]
    };
  } catch (e: any) {
    return {
      content: [{
        type: "text" as const,
        text: `❌ SQL 失败: ${e.message}`
      }],
      isError: true
    };
  }
}
