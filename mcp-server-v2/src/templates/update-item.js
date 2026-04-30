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
      if (itms.get(j).getID().equals(itemID) || itms.get(j).getName().equals(itemID)) {
        itm = itms.get(j); break;
      }
    }
    if (!itm) throw "Item not found: " + itemID;

    itm.getProperties().setProperty(key, value);
    
    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}", "{{ITEM_ID}}", "{{PROP_KEY}}", "{{PROP_VALUE}}");
