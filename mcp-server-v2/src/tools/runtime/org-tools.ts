import { z } from "zod";
import { DbClient } from "../../core/db-client.js";

export const searchOrgTool = {
  name: "search_org",
  description: "[运行时: DB] 模糊搜索组织架构",
  schema: {
    query: z.string().describe("名称、ID 或 LoginID"),
    type: z.enum(["user", "dept", "role", "prjrole", "all"]).optional().default("all").describe("类型")
  }
};

export async function executeSearchOrg(params: any, db: DbClient) {
  const results = await db.query(`SELECT * FROM Org_Member WHERE Name LIKE '%${params.query}%'`);
  return {
    content: [{
      type: "text" as const,
      text: JSON.stringify(results, null, 2)
    }]
  };
}
