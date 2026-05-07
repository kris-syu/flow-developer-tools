/**
 * push-artifact.js — 推送表单脚本到 PDE
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{ART_NAME}}
 *   {{ITEM_NAME}}
 *   {{HOOK}}
 *   {{HOOK_TYPE}} — "property", "method", "library"
 *   {{CODE}}
 */

(function(prjName, artName, itemName, hook, hookType, code) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) return "ERROR: Project not found: " + prjName;
    
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (a.getName() == artName) { TA = a; break; } }
    if (!TA) return "ERROR: Artifact not found: " + artName;

    var FL = TA.getArtFormItemList();
    var itm = null;
    
    // 智能判定：如果 hook 名不是标准钩子，且 itemName 为 Form，则尝试寻找同名组件（针对 FScriptLibrary）
    var standardHooks = {
      "openFormAction":1,"openFormUIAction":1,"preAction":1,"postAction":1,"okAction":1,"closeFormAction":1,
      "onLoad":1,"onResize":1,"onMove":1,"onClose":1,"onHide":1,"onShow":1,"postJavaScript":1,"onUnload":1
    };
    
    if (itemName === "Form" && !standardHooks[hook]) {
      for (var i = 0; i < FL.size(); i++) {
        var f = FL.get(i);
        if (f.getName() == hook || f.getID() == hook) {
          var fType = String(f.getProperties().getProperty("type") || "");
          if (fType.indexOf("FScriptLibrary") !== -1) {
            itm = f;
            hookType = "library"; // 强制切换为库模式
            break;
          }
        }
      }
    }

    if (!itm) {
      if (itemName === "Form") {
        for (var i = 0; i < FL.size(); i++) if (FL.get(i).getCmpType() == "LayerPane") { itm = FL.get(i); break; }
      } else {
        for (var i = 0; i < FL.size(); i++) if (FL.get(i).getID() == itemName || FL.get(i).getName() == itemName) { itm = FL.get(i); break; }
      }
    }
    
    if (!itm) return "ERROR: Item not found: " + itemName + " (Hook: " + hook + ")";

    if (hookType === "property") {
      itm.getProperties().setProperty(hook, code);
      // 自动设置 Order 为 1，确保事件生效
      if (hook.indexOf("on") === 0) itm.getProperties().setProperty(hook + "Order", "1");
    } else if (hookType === "method") {
      var xml = String(itm.getProperties().getProperty("flowScript") || "");
      if (!xml || xml.trim().length == 0) {
          xml = '<?xml version="1.0" encoding="UTF-8"?>\r\n<Script version="2.0" saveVersion="3.0">\r\n</Script>\r\n';
      }
      var encoded = java.util.Base64.getEncoder().encodeToString(new java.lang.String(code).getBytes("UTF-8"));
      
      var mName = hook;
      if (hook === "action") mName = "actionPerformed";
      else if (hook === "listSelection") mName = "valueChanged";
      
      var knownHashes = {
          "actionPerformed": -58531824,
          "openFormAction": -525836778,
          "openFormUIAction": -634281026,
          "valueChanged": -2093122395,
          "preAction": 2049586090,
          "okAction": -529581678,
          "postAction": 2062090458,
          "closeFormAction": 383449406,
          "editingStopped": -1331713028,
          "editingCanceled": -1644781652
      };
      var hashVal = knownHashes[mName] || 0;

      var esKey = 'name="' + hook + '"';
      if (xml.indexOf('<EventSet') > -1 && xml.indexOf(esKey) > -1) {
           var esRegex = new RegExp('(<EventSet[^>]*name="' + hook + '"[^>]*>)([\\s\\S]*?)(<\\/EventSet>)');
           xml = xml.replace(esRegex, function(match, p1, p2, p3) {
               if (p2.indexOf('name="' + mName + '"') > -1) {
                   return p1 + p2.replace(new RegExp('<Method[^>]*name="' + mName + '"[^>]*>[\\s\\S]*?<\\/Method>'), 
                                         '<Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>') + p3;
               } else {
                   return p1 + p2 + '\r\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\r\n    ' + p3;
               }
           });
      } else {
           var newEs = '    <EventSet name="' + hook + '">\r\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\r\n    </EventSet>\r\n';
           xml = xml.replace("</Script>", newEs + "</Script>");
      }
      itm.getProperties().setProperty("flowScript", xml);
    } else if (hookType === "library") {
      itm.getProperties().setProperty("UTF-8action", code);
    }

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      try { CI.loadScriptViewerContent(); } catch(e) {}
      try { CI.setOpenObject(TA); } catch(e) {}
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}", "{{ITEM_NAME}}", "{{HOOK}}", "{{HOOK_TYPE}}", {{CODE}});
