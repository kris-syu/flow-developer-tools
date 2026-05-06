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
    const script = `
      (function() {
        var loginName = "${loginName}";
        var targetId = "${targetId}";
        var targetType = "${targetType}";
        var action = "";
        
        if (targetType === "task") {
          action = "/eform.do?taskID=" + targetId;
        } else if (targetType === "workflow") {
          action = "/SignProcess.do?ProID=" + targetId;
        } else if (targetType === "standalone_app") {
          action = "/FreqapProcess.do?FreqapID=" + targetId;
        }
        
        // 严格遵循旧版本 SCUtils.getWebUrl 逻辑
        var queryString = "loginName=" + loginName + "&checkpass=false&block=false&action=" + action;
        
        var key = "";
        try {
          // 尝试常用的两种路径
          if (typeof Packages !== "undefined" && Packages.util && Packages.util.SecurityURL) {
            key = Packages.util.SecurityURL.encode(queryString);
          } else if (typeof Packages !== "undefined" && Packages.pe && Packages.pe.util && Packages.pe.util.SecurityURL) {
            key = Packages.pe.util.SecurityURL.encode(queryString);
          } else {
            throw new Error("SecurityURL class not found");
          }
        } catch (e) {
          return "ERROR: " + e.message;
        }
        
        var serverUrl = Packages.pe.pase.ServerAPI.getServerEnv().getWebAgendaURL();
        return serverUrl + "/SingleSignon.do?key=" + key;
      })()
    `;
    const res = await this.bridge.executeTomcat(script);
    if (!res.success) {
      throw new Error(`SSO URL 生成失败: ${res.error?.message || res.value}`);
    }
    if (!res.value) {
      throw new Error(`SSO URL 生成成功但返回内容为空`);
    }
    if (res.value.startsWith("ERROR:")) {
      throw new Error(res.value);
    }
    return res.value;
  }
}
