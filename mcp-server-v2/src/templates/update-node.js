/**
 * update-node.js — 修改流程节点属性
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{NODE_NAME}}
 *   {{PROP_KEY}}
 *   {{PROP_VALUE}}
 */

(function(prjName, nodeName, key, value) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + prjName;
    
    var node = null;
    var allProcs = [];
    var addL = function(l) { if (l) { for (var k=0; k<l.size(); k++) allProcs.push(l.get(k)); } };
    addL(typeof PM.getAllProcess === "function" ? PM.getAllProcess() : PM.getProElmList());
    addL(typeof PM.getAllCountersign === "function" ? PM.getAllCountersign() : PM.getCountersignList());
    addL(typeof PM.getAllIntegratedAuthorizationProcess === "function" ? PM.getAllIntegratedAuthorizationProcess() : PM.getIntegratedAuthorizationProcessList());
    addL(typeof PM.getAllCreateProcess === "function" ? PM.getAllCreateProcess() : PM.getCreateProcessList());
    addL(typeof PM.getAllCallProcess === "function" ? PM.getAllCallProcess() : null);

    for (var j = 0; j < allProcs.length; j++) {
      if (String(allProcs[j].getName()).equals(nodeName) || String(allProcs[j].getID()).equals(nodeName)) {
        node = allProcs[j]; break;
      }
    }
    if (!node) throw "Node not found: " + nodeName;

    node.getProperties().setProperty(key, value);
    
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{NODE_NAME}}", "{{PROP_KEY}}", "{{PROP_VALUE}}");
