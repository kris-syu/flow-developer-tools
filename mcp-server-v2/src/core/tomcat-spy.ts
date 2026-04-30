// src/core/tomcat-spy.ts
import { PDEBridge, SpyResult } from "./pde-bridge.js";

/**
 * Tomcat Spy — 专门用于 Web 层 (spy.jsp) 执行
 */
export class TomcatSpy {
  private bridge: PDEBridge;

  constructor() {
    this.bridge = new PDEBridge();
  }

  async execute(code: string): Promise<SpyResult> {
    return this.bridge.executeTomcat(code);
  }

  async generateSsoUrl(loginName: string, targetId: string, targetType: string): Promise<string> {
    // 逻辑占位
    return `http://localhost:8080/WebAgenda/sso.jsp?user=${loginName}&id=${targetId}&type=${targetType}`;
  }
}
