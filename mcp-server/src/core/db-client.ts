// src/core/db-client.ts
// 直连 MSSQL 数据库（不经 WFCI，避免 WFCI 的原始限制）
// 连接信息从 .env 文件读取（或环境变量）

import sql from "mssql";

// ─── 配置（优先读环境变量，供 .env 注入） ─────────────────────────────────────

function getConfig(): sql.config {
  return {
    server:   process.env.DB_HOST     ?? "127.0.0.1",
    port:     parseInt(process.env.DB_PORT ?? "1433", 10),
    database: process.env.DB_NAME     ?? "Agentflow40",
    user:     process.env.DB_USER     ?? "sa",
    password: process.env.DB_PASSWORD ?? "",
    options: {
      trustServerCertificate: true,   // 本地开发环境，跳过证书验证
      enableArithAbort: true,
      encrypt: false,                  // 本地开发不加密（避免 TLS SNI IP 限制）
    },
    connectionTimeout: 10000,
    requestTimeout:    30000,
    pool: {
      max: 5,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  };
}

// ─── 连接池（单例） ────────────────────────────────────────────────────────────

let _pool: sql.ConnectionPool | null = null;
let _connectPromise: Promise<sql.ConnectionPool> | null = null;

async function getPool(): Promise<sql.ConnectionPool> {
  if (_pool?.connected) return _pool;

  if (_connectPromise) return _connectPromise;

  _connectPromise = (async () => {
    try {
      const pool = new sql.ConnectionPool(getConfig());
      pool.on("error", (err: Error) => {
        console.error("[db-client] Pool error:", err.message);
        _pool = null;
        _connectPromise = null;
      });
      await pool.connect();
      _pool = pool;
      _connectPromise = null;
      console.error("[db-client] Connected to MSSQL:", getConfig().database);
      return pool;
    } catch (err) {
      _connectPromise = null;
      throw err;
    }
  })();

  return _connectPromise;
}

// ─── 公开 API ──────────────────────────────────────────────────────────────────

export interface QueryRow {
  [column: string]: unknown;
}

export interface QueryResult {
  rows: QueryRow[];
  rowCount: number;
  /** 影响的行数（INSERT/UPDATE/DELETE）*/
  rowsAffected?: number[];
}

/**
 * 执行 SQL 语句，返回结构化结果
 * @param sqlText  SQL 语句（支持参数化，但此处直接传字符串，调用方负责安全性）
 */
export async function executeQuery(sqlText: string): Promise<QueryResult> {
  const pool = await getPool();
  const result = await pool.request().query(sqlText);

  return {
    rows:         result.recordset ? Array.from(result.recordset) : [],
    rowCount:     result.recordset?.length ?? 0,
    rowsAffected: result.rowsAffected,
  };
}

/**
 * 格式化输出为 Markdown 表格（便于 AI 读取）
 */
export function formatAsTable(rows: QueryRow[]): string {
  if (rows.length === 0) return "(no rows)";

  const cols = Object.keys(rows[0]);
  const header = "| " + cols.join(" | ") + " |";
  const divider = "| " + cols.map(() => "---").join(" | ") + " |";
  const body = rows.map(r =>
    "| " + cols.map(c => String(r[c] ?? "").replace(/\|/g, "\\|")).join(" | ") + " |"
  );

  return [header, divider, ...body].join("\n");
}

/**
 * 关闭连接池（进程退出时调用）
 */
export async function closePool(): Promise<void> {
  if (_pool) {
    await _pool.close();
    _pool = null;
  }
}
