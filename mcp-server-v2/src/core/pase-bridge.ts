// src/core/pase-bridge.ts
import { PDEBridge, SpyResult } from "./pde-bridge.js";

/**
 * PASE Bridge — 专门用于后端脚本执行
 * 目前封装在 PDEBridge 中，但在 v2 架构中作为独立实体存在
 */
export class PaseBridge {
  private bridge: PDEBridge;

  constructor() {
    this.bridge = new PDEBridge();
  }

  async execute(code: string): Promise<SpyResult> {
    return this.bridge.execute(code);
  }

  async clearCache(target: "pase" | "tomcat-form" | "all"): Promise<string> {
    const results: string[] = [];
    
    if (target === "pase" || target === "all") {
      const script = `Packages.pe.pase.ServerAPI.clearCache(); "OK"`;
      const res = await this.bridge.execute(script);
      results.push(res.success ? "PASE:SUCCESS" : `PASE:FAILED(${res.error?.message || "unknown"})`);
    }
    
    if (target === "tomcat-form" || target === "all") {
      try {
        // 使用预定义的端点
        await this.bridge.httpGet("/mcp_cache.jsp?action=clear-web-form");
        results.push("TOMCAT:SUCCESS");
      } catch (e: any) {
        results.push(`TOMCAT:FAILED(${e.message})`);
      }
    }
    
    return results.join(" | ");
  }
}
