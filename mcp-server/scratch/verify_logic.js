
import { PDEBridge } from "../src/core/pde-bridge.js";
import dotenv from "dotenv";
import { URL } from "node:url";

dotenv.config({ path: new URL("./.env", import.meta.url).pathname });

const bridge = new PDEBridge({
  host: process.env.PDE_HOST || "localhost",
  port: parseInt(process.env.PDE_PORT || "10001"),
  timeoutMs: 30000,
  webAgendaBase: "http://localhost:8080/WebAgenda",
});

async function runTest() {
  console.log("--- Testing SSO Generation ---");
  const targetId = "TEST_TASK_ID";
  const action = `/eform.do?taskID=${targetId}`;
  const script = `
    (function() {
      var params = "loginName=adm&checkpass=false&LOGIN_FROM_MAIL=true&action=${action}";
      return Packages.com.flowring.util.common.SecurityURL.encode(params);
    })();
  `;
  const res = await bridge.execute(script);
  if (res.success) {
    console.log("SUCCESS: Encrypted key generated:", res.value);
    console.log("SSO URL example: http://localhost:8080/WebAgenda/SingleSignon.do?key=" + res.value);
  } else {
    console.error("FAILED:", res.error);
  }

  console.log("\n--- Testing Standalone App Query ---");
  const sql = "SELECT TOP 1 FreqapID, FreqapName FROM Freqap_GenInf";
  const dbRes = await bridge.execute(`(function(){ 
    var stmt = Packages.com.flowring.util.common.WebSystem.getDatabaseProvider().getConnection().createStatement();
    var rs = stmt.executeQuery("${sql}");
    if(rs.next()) return rs.getString(1) + " | " + rs.getString(2);
    return "No Data";
  })()`);
  console.log("Database result:", dbRes.value);
}

runTest().catch(console.error);
