// src/core/db-client.ts
import sql from "mssql";

export class DbClient {
  private pool: sql.ConnectionPool | null = null;

  private getConfig(): sql.config {
    return {
      server: process.env.DB_HOST || "localhost",
      port: parseInt(process.env.DB_PORT || "1433", 10),
      database: process.env.DB_NAME || "Agentflow40",
      user: process.env.DB_USER || "sa",
      password: process.env.DB_PASSWORD || "",
      options: { trustServerCertificate: true, encrypt: false },
      connectionTimeout: 10000,
      requestTimeout: 30000
    };
  }

  async query(sqlText: string, params: any[] = []): Promise<any[]> {
    if (!this.pool || !this.pool.connected) {
      this.pool = await new sql.ConnectionPool(this.getConfig()).connect();
    }
    const request = this.pool.request();
    if (params && params.length > 0) {
      params.forEach((val, idx) => {
        request.input(`p${idx}`, val);
      });
      // Replace ? with @p0, @p1...
      let i = 0;
      sqlText = sqlText.replace(/\?/g, () => `@p${i++}`);
    }
    const result = await request.query(sqlText);
    return result.recordset || [];
  }

  async close() {
    if (this.pool) await this.pool.close();
  }
}

export function formatAsTable(rows: any[]): string {
  if (rows.length === 0) return "(no rows)";
  const cols = Object.keys(rows[0]);
  const header = "| " + cols.join(" | ") + " |";
  const divider = "| " + cols.map(() => "---").join(" | ") + " |";
  const body = rows.map(r => "| " + cols.map(c => String(r[c] || "")).join(" | ") + " |");
  return [header, divider, ...body].join("\n");
}
