(function(base64Data) {
  try {
    var raw = new java.lang.String(java.util.Base64.getDecoder().decode(base64Data), "UTF-8");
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
        // 自动创建缺失的脚本库组件
        var nextId = 1;
        for (var i = 0; i < FL.size(); i++) {
          var idStr = String(FL.get(i).getID() || "");
          if (idStr.indexOf("ITEM") === 0) {
            var num = parseInt(idStr.substring(4));
            if (num >= nextId) nextId = num + 1;
          }
        }
        var newID = "ITEM" + nextId;
        var root = null;
        for (var i = 0; i < FL.size(); i++) if (FL.get(i).getCmpType() == "LayerPane") { root = FL.get(i); break; }
        
        itm = new Packages.pe.pde.ArtFormItem(newID);
        itm.setName(itemName);
        itm.setCmpType("Javabeans");
        itm.getProperties().setProperty("name", itemName);
        itm.getProperties().setProperty("bounds", "0,0,0,0");
        itm.getProperties().setProperty("type", "fcomponent.FScriptLibrary");
        
        if (root) {
          var pName = String(root.getProperties().getProperty("name") || "FormLayerPane");
          itm.getProperties().setProperty("parent", pName);
          
          // 更新父容器的矩阵
          var matrix = String(root.getProperties().getProperty("childrenNameMatrix") || "[[],[]]");
          try {
             // 简单的字符串替换来插入新组件，避免 JSON.parse 兼容性问题
             if (matrix.indexOf("[[") === 0) {
               var insertPos = matrix.indexOf("]");
               if (insertPos > 2) {
                 matrix = matrix.substring(0, insertPos) + ',"' + itemName + '"' + matrix.substring(insertPos);
               } else {
                 matrix = "[[\"" + itemName + "\"]" + matrix.substring(insertPos);
               }
               root.getProperties().setProperty("childrenNameMatrix", matrix);
             }
          } catch(e) {}
        }
        
        TA.addArtFormItem(itm);
      } else {
        return "ERROR: Item not found: " + itemName;
      }
    }

    if (hookType === "property") {
      itm.getProperties().setProperty(hook, code);
      if (hook.indexOf("on") === 0) itm.getProperties().setProperty(hook + "Order", "1");
    } else if (hookType === "method") {
      var xml = String(itm.getProperties().getProperty("flowScript") || "");
      if (!xml || xml.trim().length == 0) {
          xml = '<?xml version="1.0" encoding="UTF-8"?>\r\n<Script version="2.0" saveVersion="3.0">\r\n</Script>\r\n';
      }
      var encoded = java.util.Base64.getEncoder().encodeToString(new java.lang.String(code).getBytes("UTF-8"));
      
      var mName = hook;
      var esName = hook;
      
      // Mapping: Method Name -> EventSet Name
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
          // If hook is the EventSet name (old behavior), map to default Method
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
      itm.getProperties().setProperty("UTF-8action", code);
    }

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    if (M.saveDataToDB()) {
      CI.refresh();
      return "SUCCESS";
    }
    return "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})(ARG_BASE64);
