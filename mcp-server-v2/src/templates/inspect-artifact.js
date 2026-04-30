/**
 * inspect-artifact.js — 探测表单/应用程式属性
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{ART_NAME}}
 */

(function(prjName, artName) {
  try {
    var F = pde, M = F.getModel(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + prjName;
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).equals(artName)) { TA = a; break; } }
    if (!TA) throw "Artifact not found: " + artName;

    var props = TA.getProperties();
    var result = {};
    var keys = props.propertyNames();
    while (keys.hasMoreElements()) {
      var k = String(keys.nextElement());
      result[k] = String(props.getProperty(k) || "");
    }
    return JSON.stringify(result);
  } catch(e) { return JSON.stringify({ error: String(e) }); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}");
