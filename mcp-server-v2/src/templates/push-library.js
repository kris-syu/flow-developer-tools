/**
 * push-library.js — 推送表单库脚本 (FScriptLibrary)
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{ART_NAME}}
 *   {{CODE}}
 */

(function(prjName, artName, code) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) return "ERROR: Project not found: " + prjName;
    
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).equals(artName)) { TA = a; break; } }
    if (!TA) return "ERROR: Artifact not found: " + artName;

    // library 脚本存放在 Artifact 的 UTF-8action 属性中
    TA.getProperties().setProperty("UTF-8action", code);

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}", "{{CODE}}");
