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
    
    const clearTomcatCache = async (type: "ARTIFACT" | "PROCESS"): Promise<string> => {
      const script = `(function() {
        try {
          var wfci = Packages.com.flowring.WebSystem.getWFCI();
          if (wfci) {
            wfci.clearCache("${type}");
            return "SUCCESS";
          }
          return "NO_WFCI";
        } catch(e) {
          return "ERROR: " + e.toString();
        }
      })()`;
      try {
        const res = await this.bridge.executeTomcat(script);
        if (res.success && res.value === "SUCCESS") {
          return `TOMCAT_${type}:SUCCESS`;
        }
        return `TOMCAT_${type}:FAILED(${res.value || "unknown"})`;
      } catch (e: any) {
        return `TOMCAT_${type}:FAILED(${e.message})`;
      }
    };

    if (target === "tomcat-form" || target === "all") {
      const tomcatRes = await clearTomcatCache("ARTIFACT");
      results.push(tomcatRes);
    }

    if (target === "pase" || target === "all") {
      const tomcatRes = await clearTomcatCache("PROCESS");
      results.push(tomcatRes);
    }

    return results.join(" | ");
  }
}

