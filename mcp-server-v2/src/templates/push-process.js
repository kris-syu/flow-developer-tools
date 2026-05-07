/**
 * push-process.js — 推送流程节点脚本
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
    var node = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (prjName && !PE.getName().equals(prjName)) continue;
      var pm = M.getProjectModel(PE.getID(), true);
      var allProcs = [];
      var addL = function(l) { if (l) { for (var k=0; k<l.size(); k++) allProcs.push(l.get(k)); } };
      addL(typeof pm.getAllProcess === "function" ? pm.getAllProcess() : pm.getProElmList());
      addL(typeof pm.getAllCountersign === "function" ? pm.getAllCountersign() : pm.getCountersignList());
      addL(typeof pm.getAllIntegratedAuthorizationProcess === "function" ? pm.getAllIntegratedAuthorizationProcess() : pm.getIntegratedAuthorizationProcessList());
      addL(typeof pm.getAllCreateProcess === "function" ? pm.getAllCreateProcess() : pm.getCreateProcessList());
      addL(typeof pm.getAllCallProcess === "function" ? pm.getAllCallProcess() : null);
      
      for (var j = 0; j < allProcs.length; j++) {
        var p = allProcs[j];
        if (String(p.getID()).equals(nodeID) || String(p.getName()).equals(nodeID)) {
          node = p;
          break;
        }
      }
      if (node) break;
    }
    if (!node) return "ERROR: Node not found: " + nodeID;
    
    if (typeof node[setter] === "function") {
      node[setter](code);
      M.saveDataToDB();
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Setter not found: " + setter;
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{NODE_ID}}", "{{SETTER}}", {{CODE}});
