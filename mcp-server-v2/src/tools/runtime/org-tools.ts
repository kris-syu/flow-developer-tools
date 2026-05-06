import { z } from "zod";
import { DbClient, formatAsTable } from "../../core/db-client.js";

export const searchOrgTool = {
  name: "search_org",
  description: "[运行时: DB] 模糊搜索组织架构",
  schema: {
    query: z.string().describe("名称、ID 或 LoginID"),
    type: z.enum(["user", "dept", "role", "prjrole", "all"]).optional().default("all").describe("类型")
  }
};

export async function executeSearchOrg(params: any, db: DbClient) {
  let sql = "";
  const q = params.query.replace(/'/g, "''"); // 基础防注入
  
  if (params.type === "user") {
    sql = `SELECT TOP 50 MemID, UserName as Name, LoginID, EMail as Email FROM Mem_GenInf WHERE (UserName LIKE '%${q}%' OR LoginID LIKE '%${q}%' OR MemID LIKE '%${q}%') AND Resign = 'false' AND DeniedLogin = 'false'`;
  } else if (params.type === "dept") {
    sql = `SELECT TOP 50 DepID, Name, ParentID FROM Dep_GenInf WHERE Name LIKE '%${q}%' OR DepID LIKE '%${q}%'`;
  } else if (params.type === "role") {
    sql = `SELECT TOP 50 RolID, Name FROM Rol_GenInf WHERE Name LIKE '%${q}%' OR RolID LIKE '%${q}%'`;
  } else if (params.type === "prjrole") {
    // 专案职务 (Project Roles)
    sql = `SELECT TOP 50 RolID, Name FROM PrjRol_GenInf WHERE Name LIKE '%${q}%' OR RolID LIKE '%${q}%'`;
  } else {
    // all
    sql = `
      SELECT TOP 20 'User' as Type, UserName as Name, LoginID as ID FROM Mem_GenInf WHERE (UserName LIKE '%${q}%' OR LoginID LIKE '%${q}%') AND Resign = 'false' AND DeniedLogin = 'false'
      UNION ALL
      SELECT TOP 20 'Dept' as Type, Name, DepID as ID FROM Dep_GenInf WHERE Name LIKE '%${q}%'
      UNION ALL
      SELECT TOP 20 'Role' as Type, Name, RolID as ID FROM Rol_GenInf WHERE Name LIKE '%${q}%'
    `;
  }

  try {
    const results = await db.query(sql);
    return {
      content: [{
        type: "text" as const,
        text: results.length > 0 ? formatAsTable(results) : "未找到匹配的组织架构数据。"
      }]
    };
  } catch (e: any) {
    return {
      content: [{
        type: "text" as const,
        text: `❌ 组织架构搜索失败: ${e.message}\nSQL: ${sql}`
      }],
      isError: true
    };
  }
}

export const getOrgDetailsTool = {
  name: "get_org_details",
  description: "[运行时: DB] 获取组织节点的详细信息（包含成员、下级、所属职务等）",
  schema: {
    id: z.string().describe("节点 ID"),
    type: z.enum(["user", "dept", "role", "prjrole"]).describe("类型")
  }
};

export async function executeGetOrgDetails(params: any, db: DbClient) {
  const id = params.id.replace(/'/g, "''");
  let details: any = {};
  let children: any[] = [];

  try {
    if (params.type === "user") {
      const res = await db.query(`SELECT * FROM Mem_GenInf WHERE MemID = '${id}'`);
      details = res[0] || {};
      const roles = await db.query(`SELECT r.RolID, r.Name FROM Rol_GenInf r JOIN Rol_Mem rm ON r.RolID = rm.RolID WHERE rm.MemID = '${id}'`);
      details.Roles = roles;
    } else if (params.type === "role") {
      const res = await db.query(`SELECT * FROM Rol_GenInf WHERE RolID = '${id}'`);
      details = res[0] || {};
      const members = await db.query(`SELECT m.MemID, m.UserName as Name, m.LoginID FROM Mem_GenInf m JOIN Rol_Mem rm ON m.MemID = rm.MemID WHERE rm.RolID = '${id}'`);
      children = members;
    } else if (params.type === "dept") {
      const res = await db.query(`SELECT * FROM Dep_GenInf WHERE DepID = '${id}'`);
      details = res[0] || {};
      const subDepts = await db.query(`SELECT DepID, Name FROM Dep_GenInf WHERE ParentID = '${id}'`);
      const roles = await db.query(`SELECT RolID, Name FROM Rol_GenInf WHERE DepID = '${id}'`);
      children = [...subDepts.map(d => ({ ...d, type: "dept" })), ...roles.map(r => ({ ...r, type: "role" }))];
    } else if (params.type === "prjrole") {
      const res = await db.query(`SELECT * FROM PrjRol_GenInf WHERE RolID = '${id}'`);
      details = res[0] || {};
      const members = await db.query(`SELECT m.MemID, m.UserName as Name, m.LoginID FROM Mem_GenInf m JOIN PrjRol_Mem prm ON m.MemID = prm.MemID WHERE prm.RolID = '${id}'`);
      children = members;
    }

    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify({ details, children }, null, 2)
      }]
    };
  } catch (e: any) {
    return {
      content: [{ type: "text" as const, text: `❌ 获取详情失败: ${e.message}` }],
      isError: true
    };
  }
}

export const getManagerChainTool = {
  name: "get_manager_chain",
  description: "[运行时: PASE] 追踪指定人员的向上汇报链（汇报线）",
  schema: {
    memId: z.string().describe("人员 MemID")
  }
};

export async function executeGetManagerChain(params: any, db: DbClient, pase: any) {
  const chain: any[] = [];
  let currentId = params.memId;
  const visited = new Set<string>();

  try {
    for (let i = 0; i < 10; i++) {
      if (!currentId || visited.has(currentId)) break;
      visited.add(currentId);

      const userRes = await db.query(`SELECT MemID, UserName as Name, JobLevel FROM Mem_GenInf WHERE MemID = '${currentId}'`);
      if (userRes.length === 0) break;
      const user = userRes[0];

      // 调用 PASE 接口获取下一级主管
      const nextRes = await pase.execute(`(wfci.getNextManagerByID('${currentId}') || '') + ''`);
      const nextId = nextRes.success ? nextRes.value : null;

      chain.push({
        level: i,
        id: user.MemID,
        name: user.Name,
        jobLevel: user.JobLevel,
        nextManagerId: nextId || "(TOP)"
      });

      if (!nextId || nextId === "null" || nextId === "" || nextId === currentId) break;
      currentId = nextId;
    }

    return {
      content: [{
        type: "text" as const,
        text: JSON.stringify(chain, null, 2)
      }]
    };
  } catch (e: any) {
    return {
      content: [{ type: "text" as const, text: `❌ 追踪汇报链失败: ${e.message}` }],
      isError: true
    };
  }
}
