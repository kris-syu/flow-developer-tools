// src/core/pde-bridge.ts
// PDE Bridge — 独立的 TCP + HTTP 双模客户端
// 不依赖任何 CLI 工具（spy.jar / spy.jsp 归属 CLI 工具链）

import * as net from "node:net";
import * as http from "node:http";
import * as querystring from "node:querystring";

// ─── 配置与类型 ──────────────────────────────────────────────────────────────

export interface PDEBridgeConfig {
  host: string;
  port: number;
  timeoutMs: number;
  webAgendaBase: string; // e.g. "http://localhost:8080/WebAgenda"
}

export interface PDEBridgeStatus {
  connected: boolean;
  latencyMs: number;
  raw: string;
}

export interface SpyResult {
  success: boolean;
  value?: string;
  stdout: string[];
  error?: {
    type: string;
    message: string;
    rhinoLineNumber: number;
    sourceName: string;
    rhinoScriptStack: string;
    javaStackTrace: string[];
  };
}

// ─── Bridge 类 ───────────────────────────────────────────────────────────────

export class PDEBridge {
  readonly host: string;
  readonly port: number;
  private readonly timeoutMs: number;
  public readonly webAgendaBase: string;

  constructor(config?: Partial<PDEBridgeConfig>) {
    this.host = config?.host || process.env.PDE_HOST || "localhost";
    this.port = config?.port || parseInt(process.env.PDE_PORT || "10001", 10);
    this.timeoutMs = config?.timeoutMs || 30000;
    this.webAgendaBase = config?.webAgendaBase || process.env.WEB_AGENDA_BASE || "http://localhost:8080/WebAgenda";
  }

  private executionQueue: Promise<any> = Promise.resolve();

  /**
   * 真正的执行入口，直接请求 Agent/Servlet 的 /api/mcp/execute
   * 增加串行化队列，防止并发调用导致 PDE 模型保存冲突 (v4.6)
   */
  async execute(code: string): Promise<SpyResult> {
    const task = () => this._doExecute(code);
    this.executionQueue = this.executionQueue.then(task, task);
    return this.executionQueue;
  }

  private async _doExecute(code: string): Promise<SpyResult> {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify({ code, timeout: Math.floor(this.timeoutMs / 1000) });
      const options = {
        hostname: this.host,
        port: this.port, // 10001
        path: '/api/mcp/execute',
        method: 'POST',
        timeout: this.timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        }
      };

      const req = http.request(options, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch (e) {
              resolve({ success: false, stdout: [], value: "Invalid JSON response: " + body });
            }
          } else {
            resolve({ success: false, stdout: [], value: `Agent HTTP ${res.statusCode}: ${body}` });
          }
        });
      });

      req.on("error", (e) => resolve({ success: false, stdout: [], value: "Network Error: " + e.message }));
      req.on("timeout", () => { req.destroy(); resolve({ success: false, stdout: [], value: "AGENT_TIMEOUT" }); });
      req.write(payload);
      req.end();
    });
  }

  /**
   * 通过 Tomcat spy.jsp 执行 Rhino 代码（不依赖 PDE 是否启动）
   * 用于缓存清理等需要在 Tomcat JVM 内执行的操作
   * spy.jsp 端口：8080（WebAgenda），接受 POST + JSON { code, timeout }
   */
  async executeTomcat(code: string): Promise<SpyResult> {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify({ code, timeout: Math.floor(this.timeoutMs / 1000) });
      const url = new URL("/WebAgenda/spy.jsp", this.webAgendaBase);
      const options = {
        hostname: url.hostname,
        port: parseInt(url.port || "8080", 10),
        path: url.pathname,
        method: "POST",
        timeout: this.timeoutMs,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      };

      const req = http.request(options, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch (e) {
              reject(new Error("Invalid JSON response from spy.jsp: " + body.slice(0, 200)));
            }
          } else {
            reject(new Error(`spy.jsp HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
          }
        });
      });

      req.on("error", reject);
      req.on("timeout", () => { req.destroy(); reject(new Error("SPY_JSP_TIMEOUT")); });
      req.write(payload);
      req.end();
    });
  }

  /**
   * 兼容旧版 TCP 的包裹层（pde-templates 和 pull 工具依赖这个返回大 JSON 字符串）
   */
  async sendCommand(command: string): Promise<string> {
    if (command === "status") {
      const res = await this.execute("1");
      if (res.success) return "v2 Online. HTTP Agent.";
      throw new Error("Agent failed");
    }

    const code = command.startsWith("js ") ? command.slice(3) : command;
    const res = await this.execute(code);

    if (!res.success) {
      if (res.error) {
        // 兼容 java-error 的正则提取
        throw new Error(`${res.error.type}: ${res.error.message}\n${res.error.rhinoScriptStack || ""}\n(script#0)#${res.error.rhinoLineNumber}`);
      }
      throw new Error("Agent execution failed");
    }

    return res.value ?? "";
  }

  /**
   * 向 WebAgenda 发送不需要认证的 HTTP GET 请求
   * 用于缓存清理端点 (mcp_cache.jsp?action=...)
   *
   * @param path 相对路径，例如 "/mcp_cache.jsp?action=clear-web-form"
   */
  async httpGet(path: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const url = new URL(path, this.webAgendaBase);
      const req = http.get(url, {
        timeout: this.timeoutMs,
        agent: false,
      }, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => resolve(body));
      });

      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("HTTP_GET_TIMEOUT"));
      });
    });
  }

  /**
   * 向 spy.jsp 发送 form-urlencoded POST（供 test_rhino_code 工具使用）
   *
   * @param path 相对路径，例如 "/spy.jsp"
   * @param params form 参数，例如 { action: "eval", script: "..." }
   */
  async httpPost(path: string, params: Record<string, string>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const postData = querystring.stringify(params);
      // 确保 base URL 以 / 结尾，path 不以 / 开头，以实现正确的子路径拼接
      const base = this.webAgendaBase.endsWith("/") ? this.webAgendaBase : `${this.webAgendaBase}/`;
      const relativePath = path.startsWith("/") ? path.slice(1) : path;
      const url = new URL(relativePath, base);
      const options = {
        method: "POST",
        timeout: this.timeoutMs,
        agent: false,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(postData),
        },
      };

      const req = http.request(url, options, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch {
              resolve(body);
            }
          } else {
            reject(new Error(`HTTP POST error: ${res.statusCode} - ${body}`));
          }
        });
      });

      req.on("error", reject);
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("HTTP_POST_TIMEOUT"));
      });

      req.write(postData);
      req.end();
    });
  }

  /** 简单连通性测试，返回 PDE Bridge 的状态信息 */
  async ping(): Promise<PDEBridgeStatus> {
    const start = Date.now();
    try {
      const raw = await this.sendCommand("status");
      return { connected: true, latencyMs: Date.now() - start, raw };
    } catch (e: any) {
      return { connected: false, latencyMs: Date.now() - start, raw: e.message };
    }
  }
}
