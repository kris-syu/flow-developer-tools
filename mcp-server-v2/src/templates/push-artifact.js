// projects/push-artifact.js (Template)
(function(base64Data) {
  try {
    var raw = new java.lang.String(java.util.Base64.getMimeDecoder().decode(base64Data), "UTF-8");
    var params = JSON.parse(String(raw));
    
    var prjName = params.project;
    var artName = params.artifact;
    var itemName = params.item;
    var hook = params.hook;
    var hookType = params.type;
    var code = params.code;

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
            hookType = "library";
            break;
          }
        }
      }
    }

    if (!itm) {
      if (itemName === "Form") {
        for (var i = 0; i < FL.size(); i++) if (FL.get(i).getCmpType() == "LayerPane") { itm = FL.get(i); break; }
      } else {
        for (var i = 0; i < FL.size(); i++) {
          var f = FL.get(i);
          if (f.getID() == itemName || f.getName() == itemName) { itm = f; break; }
        }
        if (!itm) {
          for (var i = 0; i < FL.size(); i++) {
            var f = FL.get(i);
            var fType = String(f.getProperties().getProperty("type") || "");
            if (fType.indexOf("FScriptLibrary") !== -1) {
              if (f.getName() == itemName || f.getID() == itemName) { itm = f; break; }
            }
          }
        }
      }
    }
    
    if (!itm) {
      if (hookType === "library") {
        var maxId = 0;
        for (var j = 0; j < FL.size(); j++) {
            var idStr = String(FL.elementAt(j).getID() || "");
            if (idStr.indexOf("ITEM") === 0) {
                var num = parseInt(idStr.substring(4), 10);
                if (!isNaN(num) && num > maxId) maxId = num;
            }
        }
        var newID = "ITEM" + (maxId + 1);

        itm = new Packages.pe.pde.ArtFormItem(newID);
        itm.setCmpType("Javabeans");
        itm.setName(itemName);
        var p = new java.util.Properties();
        p.setProperty("id", newID);
        p.setProperty("accessName", itemName);
        p.setProperty("type", "fcomponent.FScriptLibrary");
        p.setProperty("isJsp", "true");
        
        itm.setProperties(p);
        TA.addArtFormItem(itm);
      } else {
        return "ERROR: Item not found: " + itemName;
      }
    }

    var isNewlyBound = false;

    if (hookType === "property") {
      var oldProp = String(itm.getProperties().getProperty(hook) || "");
      if (oldProp.trim().length === 0 && code && code.trim().length > 0) {
        isNewlyBound = true;
      }
      itm.getProperties().setProperty(hook, code);
      if (hook.indexOf("on") === 0) itm.getProperties().setProperty(hook + "Order", "1");
    } else if (hookType === "method") {
      var xml = String(itm.getProperties().getProperty("flowScript") || "");
      
      var mName = hook;
      var esName = hook;
      
      var methodToEventSet = {
          "actionPerformed": "action",
          "valueChanged": "listSelection",
          "editingStopped": "cellEditing",
          "editingCanceled": "cellEditing"
      };
      
      if (methodToEventSet[hook]) {
          esName = methodToEventSet[hook];
          mName = hook;
      } else {
          var eventSetToMethod = {
              "action": "actionPerformed",
              "listSelection": "valueChanged",
              "cellEditing": "editingStopped"
          };
          if (eventSetToMethod[hook]) {
              esName = hook;
              mName = eventSetToMethod[hook];
          }
      }
      
      if (!xml || xml.indexOf('name="' + mName + '"') === -1) {
        if (code && code.trim().length > 0) {
          isNewlyBound = true;
        }
      }

      if (!xml || xml.trim().length == 0) {
          xml = '<?xml version="1.0" encoding="UTF-8"?>\r\n<Script version="2.0" saveVersion="3.0">\r\n</Script>\r\n';
      }
      var encoded = java.util.Base64.getEncoder().encodeToString(new java.lang.String(code).getBytes("UTF-8"));
      
      var hashVal = 0;
      var knownHashes = {
          "actionPerformed": -58531824, "openFormAction": -525836778, "openFormUIAction": -634281026,
          "valueChanged": -2093122395, "preAction": 2049586090, "okAction": -529581678,
          "postAction": 2062090458, "closeFormAction": 383449406, "editingStopped": -1331713028, "editingCanceled": -1644781652
      };
      hashVal = knownHashes[mName] || 0;

      var esKey = 'name="' + esName + '"';
      if (xml.indexOf('<EventSet') > -1 && xml.indexOf(esKey) > -1) {
           var esRegex = new RegExp('(<EventSet[^>]*name="' + esName + '"[^>]*>)([\\s\\S]*?)(<\\/EventSet>)');
           xml = xml.replace(esRegex, function(match, p1, p2, p3) {
               if (p2.indexOf('name="' + mName + '"') > -1) {
                   return p1 + p2.replace(new RegExp('<Method[^>]*name="' + mName + '"[^>]*>[\\s\\S]*?<\\/Method>'), 
                                          '<Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>') + p3;
               } else {
                   return p1 + p2 + '\r\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\r\n    ' + p3;
               }
           });
      } else {
           var newEs = '    <EventSet name="' + esName + '">\r\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\r\n    </EventSet>\r\n';
           xml = xml.replace("</Script>", newEs + "</Script>");
      }
      itm.getProperties().setProperty("flowScript", xml);
    } else if (hookType === "library") {
      var oldLib = String(itm.getProperties().getProperty("UTF-8action") || "");
      if (oldLib.trim().length === 0 && code && code.trim().length > 0) {
        isNewlyBound = true;
      }
      itm.getProperties().setProperty("UTF-8action", code);
      itm.getProperties().setProperty("action", code);
      itm.setOrder("9999");
      itm.getProperties().setProperty("order", "9999");
    }

    // High-Integrity Hierarchy Stabilization (v4.4)
    // Rule: FormLayerPane must be the sacrificial last element (Order 0, last in Vector)
    // Rule: Libraries must be at the beginning (Order 9999)
    for (var k = 0; k < FL.size(); k++) {
      var f = FL.elementAt(k);
      if (f.getCmpType().equals("LayerPane")) {
        f.setOrder("0");
      } else if (String(f.getProperties().getProperty("type") || "").indexOf("FScriptLibrary") !== -1) {
        f.setOrder("9999");
      } else {
        var ord = parseInt(f.getOrder(), 10);
        if (isNaN(ord) || ord < 1) f.setOrder("1");
      }
    }
    
    // Stable Sort to move LayerPane to the end
    java.util.Collections.sort(FL, new Packages.pe.pde.ArtifactFormItemCreateOrderComparator());
    
    // Handle tie-breaks for multiple Order 0 items: ensure LayerPane is absolute last
    var rootItem = null;
    for (var l = FL.size() - 1; l >= 0; l--) {
      if (FL.elementAt(l).getCmpType().equals("LayerPane")) {
        rootItem = FL.remove(l);
        break;
      }
    }
    if (rootItem) FL.add(rootItem);

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      return JSON.stringify({
        status: "SUCCESS",
        isNewlyBound: isNewlyBound
      });
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})(ARG_BASE64);
