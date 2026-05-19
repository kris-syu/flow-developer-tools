/**
 * all-in-one.js — PDE 项目全量拉取模板
 *
 * 占位符：
 *   {{PROJECT_QUERY}} — 项目名称或 ID
 */

(function (prjIDOrName) {
  try {
    var F = pde, M = F.getModel(), PL = M.getProjectElmList();
    var pm = null, PE = null;
    for (var i = 0; i < PL.size(); i++) {
      var p = PL.get(i);
      if (p.getID().equals(prjIDOrName) || p.getName().equals(prjIDOrName)) {
        PE = p; pm = M.getProjectModel(p.getID(), true); break;
      }
    }
    if (!pm) return JSON.stringify({ error: "Project not found: " + prjIDOrName });

    var res = {
      info: { id: String(PE.getID()), name: String(PE.getName()) },
      nodes: [],
      processes: {},
      forms: {},
      topology: []
    };

    var getTable = function(t) {
      if (t == "IntegratedAuthorizationProcess" || t == "IapProcess") return "Iap_GenInf";
      if (t == "Countersign" || t == "SignProcess" || t == "Sign_GenInf") return "Sign_GenInf";
      if (t == "CreateProcess" || t == "CallProcess") return "CreatePro_GenInf";
      if (t == "MultiFunction" || t == "MfpProcess") return "Mfp_GenInf";
      if (t == "Process" || t == "Pro_GenInf") return "Pro_GenInf";
      if (t == "WebServicesProcess") return "WSR_GenInf";
      if (t == "GatherProcess") return "GPro_GenInf";
      if (t == "DBAdapterProcess") return "DBA_GenInf";
      return t + "_GenInf";
    };

    var allProcs = [];
    var addL = function(l) { if (l) { for (var j=0; j<l.size(); j++) allProcs.push(l.get(j)); } };
    addL(typeof pm.getAllProcess === "function" ? pm.getAllProcess() : pm.getProElmList());
    addL(typeof pm.getAllCountersign === "function" ? pm.getAllCountersign() : pm.getCountersignList());
    addL(typeof pm.getAllIntegratedAuthorizationProcess === "function" ? pm.getAllIntegratedAuthorizationProcess() : pm.getIntegratedAuthorizationProcessList());
    addL(typeof pm.getAllCreateProcess === "function" ? pm.getAllCreateProcess() : pm.getCreateProcessList());
    addL(typeof pm.getAllCallProcess === "function" ? pm.getAllCallProcess() : null);
    addL(typeof pm.getAllWebServicesProcess === "function" ? pm.getAllWebServicesProcess() : pm.getWebServicesProcessList());
    addL(typeof pm.getAllGatherProcess === "function" ? pm.getAllGatherProcess() : pm.getGatherProcessList());
    addL(typeof pm.getAllDBAdapterProcess === "function" ? pm.getAllDBAdapterProcess() : pm.getDBAdapterProcessList());
    addL(typeof pm.getAllMfpProcess === "function" ? pm.getAllMfpProcess() : (typeof pm.getMfpProcessList === "function" ? pm.getMfpProcessList() : null));

    // 1. 流程节点遍历
    for (var i = 0; i < allProcs.length; i++) {
      var p = allProcs[i];
      var pID = String(p.getID());
      var nt = String(p.getClass().getSimpleName().replace("My", ""));
      if (nt === "IntegratedAuthorizationProcess") nt = "IapProcess";
      if (nt === "Countersign") nt = "SignProcess";
      if (nt === "CreateProcess") nt = "CallProcess";
      
      var tbl = getTable(nt);
      function safeGet(obj, methodName) {
        try {
          if (typeof obj[methodName] === "function") {
            var val = obj[methodName]();
            if (val === null || val === undefined) return undefined;
            // String-Bridge: 强制先转字符串，再根据内容还原 JS 原生类型
            var s = String(val);
            if (s === "true") return true;
            if (s === "false") return false;
            if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
            return s;
          }
        } catch(e) {}
        return undefined;
      }

      var props = {};
      var checkMethods = [
        ["auto_exec", "getAutoExec"],
        ["pro_sign", "isProSign"],
        ["multi_signer", "isGroupSign"],
        ["allow_add_sign", "isAllowAddSign"],
        ["assign_policy", "getRoleAssignPolicy"]
      ];
      
      for (var mIdx = 0; mIdx < checkMethods.length; mIdx++) {
        var m = checkMethods[mIdx];
        var val = safeGet(p, m[1]);
        if (val !== undefined && val !== "" && val !== false) {
          props[m[0]] = val;
        }
      }

      var rules = [];
      if (typeof p.getRules === "function") {
        var rVec = p.getRules();
        if (rVec) {
          for (var rIdx = 0; rIdx < rVec.size(); rIdx++) {
            rules.push(String(rVec.get(rIdx).toString()));
          }
        }
      }

      // 提取关卡负责人 (Roles)
      var roles = [];
      if (typeof p.getRoleIDList === "function") {
        var rVec = p.getRoleIDList();
        if (rVec) {
          for (var rIdx = 0; rIdx < rVec.size(); rIdx++) {
            var r = rVec.get(rIdx);
            if (r) {
              roles.push({
                name: String(r.toString() || ""),
                function: String(r.getFunction() || ""),
                param1: String(r.getParam1() || ""),
                param2: String(r.getParam2() || "")
              });
            }
          }
        }
      }

      // 提取退回功能设定 (GoBackTo)
      var allowGoBackTo = false;
      if (typeof p.isAllowGoBackTo === "function") {
        allowGoBackTo = !!p.isAllowGoBackTo();
      }
      var goBackToProList = [];
      if (typeof p.getGoBackToProList === "function") {
        var gbVec = p.getGoBackToProList();
        if (gbVec) {
          for (var gIdx = 0; gIdx < gbVec.size(); gIdx++) {
            goBackToProList.push(String(gbVec.get(gIdx) || ""));
          }
        }
      }
      var goBackToLocaleInfo = {};
      if (typeof p.getGoBackToLocaleInfo === "function") {
        var gbLoc = p.getGoBackToLocaleInfo();
        if (gbLoc) {
          var itGb = gbLoc.entrySet().iterator();
          while (itGb.hasNext()) {
            var entry = itGb.next();
            var key = String(entry.getKey());
            var val = entry.getValue();
            var valObj = {};
            if (val instanceof java.util.Properties || val instanceof java.util.Map || val instanceof java.util.HashMap) {
              var pIt = val.entrySet().iterator();
              while (pIt.hasNext()) {
                var pEntry = pIt.next();
                valObj[String(pEntry.getKey())] = String(pEntry.getValue());
              }
            } else {
              valObj = String(val || "");
            }
            goBackToLocaleInfo[key] = valObj;
          }
        }
      }

      // 提取一般签核关卡设定 (ProSign)
      var isProSign = false;
      if (typeof p.isProSign === "function") {
        isProSign = !!p.isProSign();
      }
      var proSignStateList = [];
      if (typeof p.getProSignStateList === "function") {
        var psVec = p.getProSignStateList();
        if (psVec) {
          for (var psIdx = 0; psIdx < psVec.size(); psIdx++) {
            proSignStateList.push(String(psVec.get(psIdx) || ""));
          }
        }
      }
      var proSignStateLocaleInfo = {};
      if (typeof p.getProSignStateLocaleInfo === "function") {
        var psLoc = p.getProSignStateLocaleInfo();
        if (psLoc) {
          var itPs = psLoc.entrySet().iterator();
          while (itPs.hasNext()) {
            var entry = itPs.next();
            var key = String(entry.getKey());
            var val = entry.getValue();
            var valObj = {};
            if (val instanceof java.util.Properties || val instanceof java.util.Map || val instanceof java.util.HashMap) {
              var pIt = val.entrySet().iterator();
              while (pIt.hasNext()) {
                var pEntry = pIt.next();
                valObj[String(pEntry.getKey())] = String(pEntry.getValue());
              }
            } else {
              valObj = String(val || "");
            }
            proSignStateLocaleInfo[key] = valObj;
          }
        }
      }

      res.nodes.push({
        id: pID, name: String(p.getName()),
        parentID: (typeof p.getParentID === "function") ? String(p.getParentID() || "ROOT") : "ROOT",
        type: nt, table: tbl,
        properties: props,
        rules: rules.length ? rules : undefined,
        roles: roles.length ? roles : undefined,
        goback_settings: allowGoBackTo ? {
          allow: allowGoBackTo,
          targets: goBackToProList,
          locales: goBackToLocaleInfo
        } : undefined,
        prosign_settings: isProSign ? {
          allow: isProSign,
          states: proSignStateList,
          locales: proSignStateLocaleInfo
        } : undefined
      });
      
      res.processes[pID] = {
        preAction:          (typeof p.getPreAction === "function")          ? String(p.getPreAction() || "")          : "",
        postAction:         (typeof p.getPostAction === "function")         ? String(p.getPostAction() || "")         : "",
        autoAction:         (typeof p.getAction === "function")             ? String(p.getAction() || "")             : "",
        timeoutAction:      (typeof p.getTimeoutAction === "function")      ? String(p.getTimeoutAction() || "")      : "",
        dispatchAction:     (typeof p.getDispatchAction === "function")     ? String(p.getDispatchAction() || "")     : "",
        endConditionScript: (typeof p.getEndConditionScript === "function") ? String(p.getEndConditionScript() || "") : "",
        is_auto: !!props.auto_exec
      };
      if (tbl === "Iap_GenInf") {
          if (typeof p.getStartAction === "function") res.processes[pID].startAction = String(p.getStartAction() || "");
          if (typeof p.getEndAction === "function") res.processes[pID].endAction = String(p.getEndAction() || "");
      }
    }

    // 2. 表单/应用程式遍历
    var GHOST_ITEMS = { "FormLayerPane": true, "Form": true, "FormPanel": true };
    var it = pm.getArtifactMap().values().iterator();
    while (it.hasNext()) {
      var a = it.next();
      var aID = String(a.getID());
      res.nodes.push({
        id: aID, name: String(a.getName()),
        parentID: (typeof a.getParentID === "function") ? String(a.getParentID() || PE.getID()) : String(PE.getID()),
        type: "Art", table: "Art_GenInf"
      });

      var aData = { 
        postJavaScript: (typeof a.getPostJavaScript === "function") ? String(a.getPostJavaScript() || "") : "", 
        items: [], states: [], events: {}
      };

      // Artifact 层级钩子 (从 FormLayerPane 和 FormCommon 提取)
      var flp = a.getArtFormItemByName("FormLayerPane");
      if (flp) {
        var p = flp.getProperties();
        // 1. Browser 钩子
        var bHooks = ["onLoad", "onUnload", "postJavaScript"];
        for (var bh = 0; bh < bHooks.length; bh++) {
          var val = String(p.getProperty(bHooks[bh]) || "");
          if (val.trim()) aData.events[bHooks[bh]] = val;
        }
        // 2. Rhino 钩子 (XML 解析)
        var xml = String(p.getProperty("flowScript") || "");
        if (xml.indexOf("<Method") !== -1) {
          var esBlocks = xml.split("<EventSet");
          var VALID_FORM_HOOKS = { 
            "preAction":1, "postAction":1, "okAction":1, "closeFormAction":1, "openFormUIAction":1, 
            "openFormAction":1, "printAction":1, "saveAction":1, "dispatchAction":1, "action": 1
          };
          for (var k = 1; k < esBlocks.length; k++) {
            var block = esBlocks[k].split("</EventSet>")[0];
            var evMatch = block.match(/name="([^"]+)"/);
            if (!evMatch) continue;
            var evName = evMatch[1];
            
            // 如果不是标准钩子，检查是否为某个 FScriptLibrary 的名称 (在下方的组件遍历中会补全逻辑，此处先放行已知标准钩子)
            // 为了简化逻辑，我们放行所有非 FormLayerPane 的 EventSet
            if (evName === "FormLayerPane") continue; 

            var mBlocks = block.split("<Method");
            for (var m = 1; m < mBlocks.length; m++) {
              var mBlock = mBlocks[m].split("</Method>")[0];
              var mNameMatch = mBlock.match(/name="([^"]+)"/);
              var mName = mNameMatch ? mNameMatch[1] : evName;
              var contentIdx = mBlock.indexOf(">");
              if (contentIdx !== -1) {
                var content = mBlock.substring(contentIdx + 1);
                try {
                  var decoded = new java.lang.String(java.util.Base64.getMimeDecoder().decode(content), "UTF-8");
                  var hookKey = (evName === "action" || evName === "dispatchAction") ? mName : evName;
                  if (VALID_FORM_HOOKS[hookKey]) {
                    aData.events[hookKey] = String(decoded);
                  }
                } catch(e) {}
              }
            }
          }
        }
      }
      // 3. 表单层 Rhino 库处理 (移至下方组件循环统一处理)

      // 组件遍历
      var itms = a.getArtFormItemList();
      for (var j = 0; j < itms.size(); j++) {
        var itm = itms.get(j);
        var props = itm.getProperties();
        var itemName = String(props.getProperty("name") || itm.getName() || "");
        if (GHOST_ITEMS[itemName]) continue;

        var bounds = String(props.getProperty("bounds") || "0,0,0,0").split(",");
        var text = String(props.getProperty("UTF-8text") || props.getProperty("text") || "");
        var dbType = String(props.getProperty("dbtype") || "");
        var dbSize = String(props.getProperty("dbsize") || "");
        var realType = String(props.getProperty("type") || String(itm.getClass().getSimpleName()).replace("My", ""));
        if (realType.indexOf("fcomponent.") === 0) realType = realType.substring(11);

        var itemData = {
          id: String(itm.getID()), 
          name: itemName,
          text: text,
          type: realType,
          db_info: dbType + (dbSize ? "(" + dbSize + ")" : ""),
          x: parseInt(bounds[0] || "0"), y: parseInt(bounds[1] || "0"), 
          width: parseInt(bounds[2] || "0"), height: parseInt(bounds[3] || "0"),
          row: Number(props.getProperty("row") || 0),
          col: Number(props.getProperty("col") || 0),
          taborder: Number(props.getProperty("taborder") || -1),
          parent: String(props.getProperty("parent") || "FormLayerPane"),
          component: (typeof itm.getComponent === "function") ? String(itm.getComponent() || "") : String(props.getProperty("component") || ""),
          events: {}
        };

        // 组件事件遍历
        // 1. Browser 事件 (on*)
        var keys = props.propertyNames();
        while (keys.hasMoreElements()) {
          var k = String(keys.nextElement());
          if (k.indexOf("on") === 0 && !/Order$/.test(k)) {
            var val = String(props.getProperty(k) || "");
            if (val.trim()) {
              itemData.events[itemName + "$" + k] = val;
            }
          }
        }
        
        // 2. Rhino 事件 (XML)
        var xml = String(props.getProperty("flowScript") || "");
        if (xml.indexOf("<Method") !== -1) {
          var esBlocks = xml.split("<EventSet");
          for (var k = 1; k < esBlocks.length; k++) {
            var block = esBlocks[k].split("</EventSet>")[0];
            var evMatch = block.match(/name="([^"]+)"/);
            if (!evMatch) continue;
            var evName = evMatch[1];
            var mBlocks = block.split("<Method");
            for (var m = 1; m < mBlocks.length; m++) {
              var mBlock = mBlocks[m].split("</Method>")[0];
              var mNameMatch = mBlock.match(/name="([^"]+)"/);
              var mName = mNameMatch ? mNameMatch[1] : evName;
              var contentIdx = mBlock.indexOf(">");
              if (contentIdx !== -1) {
                var content = mBlock.substring(contentIdx + 1);
                try {
                  var decoded = new java.lang.String(java.util.Base64.getMimeDecoder().decode(content), "UTF-8");
                  var finalEventName = (evName === "action" || evName === "dispatchAction") ? mName : evName;
                  itemData.events[itemName + "$" + finalEventName] = String(decoded);
                } catch(e) {}
              }
            }
          }
        }
        
        // 3. FScriptLibrary 特殊处理 (提取为表单层库，增加前缀以便识别)
        if (realType === "FScriptLibrary") {
          var libScript = String(props.getProperty("UTF-8action") || props.getProperty("action") || "");
          if (libScript.trim()) {
            // 使用 FScriptLibrary$ 前缀，方便本地识别与 PUSH 路由
            aData.events["FScriptLibrary$" + itemName] = libScript; 
          }
        }

        // 4. Table Column Extraction
        if (realType.indexOf("Table") !== -1 || realType.indexOf("Grid") !== -1) {
            var colStr = String(props.getProperty("UTF-8column") || props.getProperty("column") || "");
            var dbStr = String(props.getProperty("columnDB") || "");
            if (colStr) {
                var cols = colStr.split(";");
                var dbs = dbStr.split(";");
                itemData.columns = [];
                for (var k = 0; k < cols.length; k++) {
                    var cParts = cols[k].split(",");
                    if (cParts.length >= 2) {
                        var dbParts = (dbs[k] || "").split(",");
                        itemData.columns.push({
                            id: cParts[0],
                            name: cParts[1],
                            type: cParts[5] || "String",
                            db_info: dbParts.join("(") + (dbParts.length > 1 ? ")" : "")
                        });
                    }
                }
            }
        }
        aData.items.push(itemData);
      }
      res.forms[aID] = aData;
    }

    // 3. 拓扑遍历 (利用节点层反射，提取所有 ProcessLink)
    var getField = function(obj, name) {
      var cls = obj.getClass();
      while (cls !== null) {
        try {
          var f = cls.getDeclaredField(name);
          if (f) {
            f.setAccessible(true);
            return f.get(obj);
          }
        } catch(ex) {}
        cls = cls.getSuperclass();
      }
      return null;
    };

    var resolveCondInfo = function(condID) {
      var info = {
        condID: condID ? String(condID) : "",
        label: "AUTO",
        states: []
      };
      if (!condID) return info;
      var cond = pm.getCondTerm(condID);
      if (!cond) return info;
      if (typeof cond.getName === "function") {
         var n = cond.getName();
         if (n && n !== "null") info.label = String(n);
      }
      var states = cond.getArtStateIDList();
      if (states && states.size() > 0) {
        for (var sIdx = 0; sIdx < states.size(); sIdx++) {
          var sID = String(states.get(sIdx));
          var stateObj = { id: sID, name: "", isReject: false, condition: "" };
          
          var state = null;
          if (typeof pm.getArtState === "function") {
             state = pm.getArtState(sID);
          } else if (typeof pm.getArtifactState === "function") {
             state = pm.getArtifactState(sID);
          }
          
          if (state) {
             stateObj.name = String(state.getName() || "");
             stateObj.isReject = typeof state.isReject === "function" ? !!state.isReject() : false;
             stateObj.condition = typeof state.getCondition === "function" ? String(state.getCondition() || "") : "";
          } else {
             if (typeof pm.getArtStateName === "function") {
                stateObj.name = String(pm.getArtStateName(sID) || "");
             }
          }
          info.states.push(stateObj);
        }
        if (info.states.length > 0 && info.states[0].name) {
          info.label = info.states[0].name;
        }
      }
      return info;
    };

    var links = [];
    var seenLinks = {};
    for (var i = 0; i < allProcs.length; i++) {
      var p = allProcs[i];
      var lists = [
        getField(p, "m_fromStartLinkList"),
        getField(p, "m_toLinkList")
      ];
      for (var listIdx = 0; listIdx < lists.length; listIdx++) {
        var list = lists[listIdx];
        if (list) {
          for (var j = 0; j < list.size(); j++) {
            var l = list.get(j);
            if (l) {
              var fromID = String(l.getFromProcessID() || "");
              var toID = String(l.getToProcessID() || "");
              var condID = String(l.getCondTermID() || "");
              if (fromID && toID) {
                var linkKey = fromID + "->" + toID;
                if (!seenLinks[linkKey]) {
                  seenLinks[linkKey] = true;
                  var condInfo = resolveCondInfo(condID);
                  links.push({
                    from: fromID,
                    to: toID,
                    label: condInfo.label,
                    coj: condID,
                    condInfo: condInfo
                  });
                }
              }
            }
          }
        }
      }
    }
    res.topology = links;

    return JSON.stringify(res);
  } catch (e) {
    return JSON.stringify({ error: String(e.message), stack: String(e.stack || "") });
  }
})("{{PROJECT_QUERY}}");
