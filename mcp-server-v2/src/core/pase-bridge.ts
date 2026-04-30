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
    const script = `Packages.pe.pase.ServerAPI.clearCache();`;
    const res = await this.bridge.execute(script);
    return res.success ? "SUCCESS" : res.value || "FAILED";
  }
}
