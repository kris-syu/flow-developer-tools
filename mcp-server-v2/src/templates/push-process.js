/**
 * push-process.js — 推送流程节点脚本 (v4.5 - Fix Persistence)
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{NODE_ID}}
 *   {{SETTER}} — e.g. setPreAction, setPostAction
 *   {{CODE}}
 */
(function(prjName, nodeID, setter, code) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList();
    var node = null, targetPM = null;
    
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (prjName && !PE.getName().equals(prjName)) continue;
      var pm = M.getProjectModel(PE.getID(), true);
      
      var checkAndApply = function(list, updateMethod) {
        if (!list) return false;
        for (var k = 0; k < list.size(); k++) {
          var p = list.get(k);
          if (String(p.getID()).equals(nodeID) || String(p.getName()).equals(nodeID)) {
            if (typeof p[setter] === "function") {
              p[setter](code);
              if (typeof pm[updateMethod] === "function") {
                pm[updateMethod](p);
              }
              node = p;
              return true;
            }
          }
        }
        return false;
      };

      var found = checkAndApply(typeof pm.getAllProcess === "function" ? pm.getAllProcess() : pm.getProElmList(), "updateProcess")
               || checkAndApply(typeof pm.getAllCountersign === "function" ? pm.getAllCountersign() : pm.getCountersignList(), "updateCountersign")
               || checkAndApply(typeof pm.getAllIntegratedAuthorizationProcess === "function" ? pm.getAllIntegratedAuthorizationProcess() : pm.getIntegratedAuthorizationProcessList(), "updateIntegratedAuthorizationProcess")
               || checkAndApply(typeof pm.getAllCreateProcess === "function" ? pm.getAllCreateProcess() : pm.getCreateProcessList(), "updateCreateProcess")
               || checkAndApply(typeof pm.getAllCallProcess === "function" ? pm.getAllCallProcess() : null, "updateCallProcess");

      if (found) {
        targetPM = pm;
        break;
      }
    }
    
    if (!node) return "ERROR: Node not found or setter not found: " + nodeID + "." + setter;
    
    // 强制标记项目已修改，否则 saveDataToDB 可能跳过该项目的持久化
    targetPM.setProjectModify(true);
    
    var saveOk = M.saveDataToDB();
    if (saveOk) {
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Save failed (return=" + saveOk + ")";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{NODE_ID}}", "{{SETTER}}", {{CODE}});
