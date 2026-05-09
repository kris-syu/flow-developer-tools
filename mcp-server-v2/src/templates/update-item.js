/**
 * update-item.js — 修改组件属性
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{ART_NAME}}
 *   {{ITEM_ID}}
 *   {{PROP_KEY}}
 *   {{PROP_VALUE}}
 */

(function(prjName, artName, itemID, key, value) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + prjName;
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).equals(artName)) { TA = a; break; } }
    if (!TA) throw "Artifact not found: " + artName;

    var itms = TA.getArtFormItemList();
    var itm = null;
    for (var j = 0; j < itms.size(); j++) {
      var candidate = itms.get(j);
      var accessName = String(candidate.getProperties().getProperty("name") || "");
      if (candidate.getID().equals(itemID) || candidate.getName().equals(itemID) || accessName === itemID) {
        itm = candidate; break;
      }
    }
    if (!itm) throw "Item not found: " + itemID;

    // Consistency: sync name and accessName
    if (key === "name" || key === "accessName") {
        itm.getProperties().setProperty("name", value);
        itm.getProperties().setProperty("accessName", value);
        itm.setName(value);
    } 
    // Consistency: sync text and UTF-8text
    else if (key === "text" || key === "UTF-8text") {
        itm.getProperties().setProperty("text", value);
        itm.getProperties().setProperty("UTF-8text", value);
    } else {
        itm.getProperties().setProperty(key, value);
    }
    
    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      // Attempt aggressive refresh of the project tree
      if (typeof CI.refreshProjectTree === "function") CI.refreshProjectTree(PM.getProjectID());
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}", "{{ITEM_ID}}", "{{PROP_KEY}}", "{{PROP_VALUE}}");
