// src/core/tomcat-spy.ts
import { PDEBridge, SpyResult } from "./pde-bridge.js";
import { DbClient } from "./db-client.js";

/**
 * Tomcat Spy — 专门用于 Web 层 (spy.jsp) 执行
 */
export class TomcatSpy {
  private bridge: PDEBridge;
  private db: DbClient | null = null;

  constructor(db?: DbClient) {
    this.bridge = new PDEBridge();
    if (db) this.db = db;
  }

  async execute(code: string): Promise<SpyResult> {
    return this.bridge.executeTomcat(code);
  }

  async generateSsoUrl(loginName: string, targetId: string, targetType: string): Promise<string> {
    let action = "";
    
    if (targetType === "task") {
      action = "/eform.do?taskID=" + targetId;
    } else if (targetType === "workflow") {
      action = "/SignProcess.do?ProID=" + targetId;
    } else if (targetType === "standalone_app") {
      let freID = targetId;
      let artID = "";
      
      // 如果提供了 db，尝试解析 Freqap 信息
      if (this.db) {
        try {
          const sql = freID.startsWith("FAP") 
            ? `SELECT ArtID, FreID FROM Freqap WHERE FreID = '${freID}'`
            : `SELECT ArtID, FreID FROM Freqap WHERE Name = '${freID}'`;
          const rows = await this.db.query(sql);
          if (rows && rows.length > 0) {
            artID = rows[0].ArtID;
            freID = rows[0].FreID;
          }
        } catch (e) {
          console.error("Failed to resolve Freqap metadata:", e);
        }
      }
      
      // Standalone App (MFP) 正确的入口是 /apeform.do
      action = `/apeform.do?freqAPID=${freID}&artID=${artID}`;
    }

    const script = `
      (function() {
        var loginName = "${loginName}";
        var action = "${action}";
        
        var queryString = "loginName=" + loginName + "&checkpass=false&block=false&action=" + java.net.URLEncoder.encode(action, "UTF-8");
        
        var key = "";
        var error = "";
        
        // 尝试所有已知的 SecurityURL 路径
        var possiblePaths = [
          "com.flowring.util.common.SecurityURL",
          "util.SecurityURL",
          "pe.util.SecurityURL"
        ];
        
        for (var i = 0; i < possiblePaths.length; i++) {
          try {
            var cls = java.lang.Class.forName(possiblePaths[i]);
            var method = cls.getMethod("encode", [java.lang.String]);
            key = method.invoke(null, [queryString]);
            if (key) break;
          } catch (e) {
            error += possiblePaths[i] + ": " + e.toString() + "; ";
          }
        }
        
        if (!key) {
           // 尝试直接通过 Packages 访问 (Rhino 风格)
           try { key = Packages.util.SecurityURL.encode(queryString); } catch(e) {
             try { key = Packages.pe.util.SecurityURL.encode(queryString); } catch(e2) {
               try { key = Packages.com.flowring.util.common.SecurityURL.encode(queryString); } catch(e3) {
                 return "ERROR: SecurityURL not found. Log: " + error + " lastErr: " + e3.toString();
               }
             }
           }
        }
        
        if (!key) return "ERROR: No key generated. Action: " + action;
        
        return "BASE_URL_PLACEHOLDER/SingleSignon.do?key=" + String(key).replace(/[\\r\\n]/g, "");
      })()
    `;
    
    let res = await this.bridge.executeTomcat(script);
    if (!res.success) {
      const errMsg = res.error?.message || (typeof res.value === "string" ? res.value : JSON.stringify(res));
      throw new Error(`SSO URL 脚本执行失败: ${errMsg}`);
    }
    
    let url = String(res.value || "");
    if (!url) {
      throw new Error("SSO URL 脚本返回了空值");
    }
    
    if (url.startsWith("ERROR:")) {
      throw new Error(url);
    }
    
    // 如果脚本返回了占位符，使用 bridge 中配置的基准地址
    if (url.includes("BASE_URL_PLACEHOLDER")) {
      const base = this.bridge.webAgendaBase.endsWith("/") ? this.bridge.webAgendaBase.slice(0, -1) : this.bridge.webAgendaBase;
      url = url.replace("BASE_URL_PLACEHOLDER", base);
    } else if (!url.startsWith("http")) {
      // 如果既没有占位符也不是完整 URL，补全它
      const base = this.bridge.webAgendaBase.endsWith("/") ? this.bridge.webAgendaBase.slice(0, -1) : this.bridge.webAgendaBase;
      url = base + (url.startsWith("/") ? "" : "/") + url;
    }
    
    return url;
  }
}
