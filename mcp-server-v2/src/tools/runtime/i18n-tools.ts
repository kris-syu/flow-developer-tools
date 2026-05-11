import { z } from "zod";
import { DbClient } from "../../core/db-client.js";

export const syncMultiLangTool = {
  name: "sync_multi_lang",
  description: "[运行时: DB] 语系同步：将指定表单/应用的 ZH_CN 语系文字同步至 ZH_TW 和 EN",
  schema: {
    artId: z.string().describe("Artifact ID (如 ART00221...) 或 Artifact 名称"),
    projectName: z.string().optional().describe("如果提供名称，则需要专案名称进行查找"),
    sourceLang: z.enum(["ZH_CN", "ZH_TW", "EN"]).optional().default("ZH_CN").describe("源语系，默认为 ZH_CN")
  }
};

export async function executeSyncMultiLang(params: any, db: DbClient) {
  try {
    let artId = params.artId;
    let sourceLang = params.sourceLang || "ZH_CN";

    // 如果 artId 不符合 ART 开头，尝试按名称查找
    if (!artId.startsWith("ART")) {
      if (!params.projectName) {
        throw new Error("按名称同步需要提供 projectName");
      }
      
      // 查找 ArtID
      const sql = `
        SELECT a.ArtID 
        FROM Art_GenInf a 
        JOIN Project p ON a.PrjID = p.PrjID 
        WHERE a.Name = ? AND p.Name = ?
      `;
      const rows = await db.query(sql, [artId, params.projectName]);
      if (rows.length === 0) {
        throw new Error(`找不到 Artifact: ${artId} (专案: ${params.projectName})`);
      }
      artId = rows[0].ArtID;
    }

    if (!artId.match(/^[A-Za-z0-9_]+$/)) {
      throw new Error("非法的 Artifact ID 格式");
    }

    const tableName = `${artId}_Multi`;
    
    // 检查表是否存在
    const checkTableSql = `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = ?`;
    const tableExists = await db.query(checkTableSql, [tableName]);
    if (tableExists.length === 0) {
      throw new Error(`语系表不存在: ${tableName}`);
    }

    // 执行同步
    const targetLangs = ["ZH_CN", "ZH_TW", "EN"].filter(l => l !== sourceLang);
    const updateSql = `UPDATE ${tableName} SET ${targetLangs[0]} = ${sourceLang}, ${targetLangs[1]} = ${sourceLang}`;
    
    await db.query(updateSql);

    return {
      content: [{
        type: "text" as const,
        text: `✅ 语系同步成功: ${artId} (${tableName})\n已将 ${sourceLang} 同步至 ${targetLangs.join(", ")}`
      }]
    };
  } catch (e: any) {
    return {
      content: [{
        type: "text" as const,
        text: `❌ 语系同步失败: ${e.message}`
      }],
      isError: true
    };
  }
}
