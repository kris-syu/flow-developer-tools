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
      
      if (this.db) {
        try {
          let sql = "";
          if (freID.startsWith("FAP") || freID.startsWith("MFP")) {
            sql = "SELECT ArtID, FreID FROM Freqap WHERE FreID = '" + freID + "'";
          } else if (freID.startsWith("ART")) {
            sql = "SELECT ArtID, FreID FROM Freqap WHERE ArtID = '" + freID + "'";
          } else {
            sql = "SELECT ArtID, FreID FROM Freqap WHERE Name = '" + freID + "'";
          }
          
          const rows = await this.db.query(sql);
          if (rows && rows.length > 0) {
            artID = rows[0].ArtID;
            freID = rows[0].FreID;
          }
        } catch (e) {
          console.error("Failed to resolve Freqap metadata:", e);
        }
      }
      
      action = "/apeform.do?freqAPID=" + freID + "&artID=" + artID;
    }

    const script = "(function() {\n" +
      "  var loginName = '" + loginName + "';\n" +
      "  var action = '" + action + "';\n" +
      "  // 按官方示例：action 直接拼入，不做 URLEncode；block=true\n" +
      "  var queryString = 'loginName=' + loginName + '&checkpass=false&block=true&action=' + action;\n" +
      "  var key = '';\n" +
      "  var possiblePaths = ['com.flowring.util.common.SecurityURL', 'util.SecurityURL', 'pe.util.SecurityURL'];\n" +
      "  for (var i = 0; i < possiblePaths.length; i++) {\n" +
      "    try {\n" +
      "      var cls = java.lang.Class.forName(possiblePaths[i]);\n" +
      "      var method = cls.getMethod('encode', [java.lang.String]);\n" +
      "      key = method.invoke(null, [queryString]);\n" +
      "      if (key) break;\n" +
      "    } catch (e) {} \n" +
      "  }\n" +
      "  if (!key) {\n" +
      "    try { key = Packages.util.SecurityURL.encode(queryString); } catch(e) {\n" +
      "      try { key = Packages.pe.util.SecurityURL.encode(queryString); } catch(e2) {\n" +
      "        try { key = Packages.com.flowring.util.common.SecurityURL.encode(queryString); } catch(e3) {\n" +
      "          return 'ERROR: SecurityURL not found';\n" +
      "        }\n" +
      "      }\n" +
      "    }\n" +
      "  }\n" +
      "  if (!key) return 'ERROR: No key generated';\n" +
      "  // 按官方示例：SecurityURL.encode 的结果直接 append，不再 URLEncode\n" +
      "  return 'BASE_URL_PLACEHOLDER/SingleSignon.do?key=' + key;\n" +
      "})()";
    
    let res = await this.bridge.executeTomcat(script);
    if (!res.success) {
      const errMsg = res.error?.message || (typeof res.value === "string" ? res.value : JSON.stringify(res));
      throw new Error("SSO URL 脚本执行失败: " + errMsg);
    }
    
    let rawResult = String(res.value || "");
    if (!rawResult) {
      throw new Error("SSO URL 脚本返回了空值");
    }
    
    // Rhino 层已经做了完整 URLEncoder.encode，TS 层不再重复处理
    let url = rawResult;
    
    if (url.startsWith("ERROR:")) {
      throw new Error(url);
    }
    
    if (url.indexOf("BASE_URL_PLACEHOLDER") !== -1) {
      const base = this.bridge.webAgendaBase.endsWith("/") ? this.bridge.webAgendaBase.slice(0, -1) : this.bridge.webAgendaBase;
      url = url.replace("BASE_URL_PLACEHOLDER", base);
    } else if (!url.startsWith("http")) {
      const base = this.bridge.webAgendaBase.endsWith("/") ? this.bridge.webAgendaBase.slice(0, -1) : this.bridge.webAgendaBase;
      url = base + (url.startsWith("/") ? "" : "/") + url;
    }
    
    return url;
  }
}
