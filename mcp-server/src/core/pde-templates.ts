// src/core/pde-templates.ts
// PDE JS 注入模板库 — 完全独立重建，不引用 spy_templates.py
//
// 这些函数返回的字符串是在 PDE Java JVM 内 Rhino 引擎中执行的 JavaScript。
// 全局变量 `pde` 由 PDE 客户端自动注入，是 Java 对象。
//
// 重要：调用方在通过 TCP 发送前需将多行代码压缩为单行：
//   bridge.sendCommand(`js ${minify(buildAllInOneJS(prj))}`)
//   minify = (s) => s.split('\n').map(l => l.trim()).filter(Boolean).join(' ')

// ─── 参数类型 ────────────────────────────────────────────────────────────────

export interface PushArtifactParams {
  prjName: string;
  artName: string;
  itemName?: string;
  hook?: string;
  hookType?: "property" | "method" | "library";
  code?: string;
  tasksList?: any[];
}

export interface PushProcessParams {
  nodeId: string;    // 流程节点 ID（来自 meta.yaml 的 id 字段）
  prjName: string;
  hook: string;      // "preAction" | "postAction" | "action" | "dispatchAction" 等
  code: string;      // 已经 Babel 降级后的 ES3 代码
}

export interface AllInOneResult {
  info: { id: string; name: string; start_node_id?: string; entry_node_id?: string };
  nodes: NodeInfo[];
  processes: Record<string, ProcessScripts>;
  forms: Record<string, FormData>;
  topology: TopologyLink[];
  faps: FapInfo[];
}

export interface NodeInfo {
  id: string;
  name: string;
  parentID: string;
  type: string;
  table: string;
  auto_exec?: boolean;
  pro_sign?: boolean;
  assign_policy?: string;
}

export interface ProcessScripts {
  preAction: string;
  postAction: string;
  action: string;
  timeoutAction: string;
  dispatchAction: string;
  endConditionScript: string;
  startAction?: string;
  endAction?: string;
  entry_node_id?: string;
  exit_node_ids?: string[];
  is_auto?: boolean;
}

export interface FormData {
  postJavaScript: string;
  items: FormItem[];
  states: FormState[];
  events?: Record<string, string>;
}

export interface FormItem {
  id: string;
  name: string;
  text?: string;
  type: string;
  db_info?: string;
  component: string;
  events: Record<string, string>;
  flowScript: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  row?: number;
  col?: number;
  taborder?: number;
  columns?: Array<{
    id: string;
    name: string;
    type: string;
    db_info: string;
  }>;
}

export interface FormState {
  id: string;
  name: string;
}

export interface TopologyLink {
  from: string;
  to: string;
  label: string;
  coj: string;
}

export interface FapInfo {
  id: string;
  artID: string;
  name: string;
}

export interface InspectComponentParams {
  prjName: string;
  artName: string;
  itemID: string;
}

export interface UpdateComponentPropertyParams {
  prjName: string;
  artName: string;
  itemID: string;
  key: string;
  value: string;
}

// ─── 模板函数（核心） ─────────────────────────────────────────────────────────

/**
 * 生成"一站式拉取"脚本：单次 TCP 调用返回整个专案的所有数据
 * 返回 JSON 字符串，解析后为 AllInOneResult
 */
export function buildAllInOneJS(prjQuery: string): string {
  const q = prjQuery.replace(/"/g, '\\"');
  return `
(function(prjIDOrName) {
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
      nodes: [], processes: {}, forms: {}, topology: [], faps: []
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

    for (var i = 0; i < allProcs.length; i++) {
      var p = allProcs[i];
      var pID = String(p.getID());
      var nt = String(p.getClass().getSimpleName().replace("My", ""));
      if (nt === "IntegratedAuthorizationProcess") nt = "IapProcess";
      if (nt === "Countersign") nt = "SignProcess";
      if (nt === "CreateProcess") nt = "CallProcess";
      
      var tbl = getTable(nt);
      var isAuto = (typeof p.getAutoExec === "function") ? (String(p.getAutoExec()) === "true") : false;
      var isSign = (typeof p.isProSign === "function") ? p.isProSign() : false;
      var policy = (typeof p.getRoleAssignPolicy === "function") ? String(p.getRoleAssignPolicy() || "") : "";
      
      res.nodes.push({
        id: pID, name: String(p.getName()),
        parentID: (typeof p.getParentID === "function") ? String(p.getParentID() || "ROOT") : "ROOT",
        type: nt, table: tbl,
        auto_exec: isAuto, pro_sign: isSign, assign_policy: policy
      });
      
      res.processes[pID] = {
        preAction:          (typeof p.getPreAction === "function")          ? String(p.getPreAction() || "")          : "",
        postAction:         (typeof p.getPostAction === "function")         ? String(p.getPostAction() || "")         : "",
        action:             (typeof p.getAction === "function")             ? String(p.getAction() || "")             : "",
        timeoutAction:      (typeof p.getTimeoutAction === "function")      ? String(p.getTimeoutAction() || "")      : "",
        dispatchAction:     (typeof p.getDispatchAction === "function")     ? String(p.getDispatchAction() || "")     : "",
        endConditionScript: (typeof p.getEndConditionScript === "function") ? String(p.getEndConditionScript() || "") : "",
        is_auto: isAuto
      };
      if (tbl === "Iap_GenInf") {
          if (typeof p.getStartAction === "function") res.processes[pID].startAction = String(p.getStartAction() || "");
          if (typeof p.getEndAction === "function") res.processes[pID].endAction = String(p.getEndAction() || "");
      }
    }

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
      
      // 提取 Artifact 级别的事件
      var aProps = (typeof a.getProperties === "function") ? a.getProperties() : null;
      if (aProps) {
        var aXml = String(aProps.getProperty("flowScript") || "");
        if (aXml.indexOf("<Method") !== -1) {
          var esBlocks = aXml.split("<EventSet");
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
                  var hookKey = (evName === "action" || evName === "dispatchAction") ? mName : evName;
                  aData.events[hookKey] = String(decoded);
                } catch(e) {}
              }
            }
          }
        }
      }
      var GHOST_ITEMS = {"FormLayerPane": true, "Form": true, "FormPanel": true};
      var itms = a.getArtFormItemList();
      for (var j = 0; j < itms.size(); j++) {
        var itm = itms.get(j);
        var props = itm.getProperties();
        
        var bounds = String(props.getProperty("bounds") || "0,0,0,0").split(",");
        var x = parseInt(bounds[0] || itm.getX() || "0");
        var y = parseInt(bounds[1] || itm.getY() || "0");
        var w = parseInt(bounds[2] || itm.getWidth() || "0");
        var h = parseInt(bounds[3] || itm.getHeight() || "0");
        var text = String(props.getProperty("UTF-8text") || props.getProperty("text") || "");
        var dbType = String(props.getProperty("dbtype") || "");
        var dbSize = String(props.getProperty("dbsize") || "");
        var realType = String(props.getProperty("type") || String(itm.getClass().getSimpleName()).replace("My", ""));
        if (realType.indexOf("fcomponent.") === 0) realType = realType.substring(11);

        var itemName = String(itm.getName());
        if (GHOST_ITEMS[itemName]) continue;
        var itemData = {
          id: String(itm.getID()), 
          name: itemName,
          text: text,
          type: realType,
          db_info: dbType + (dbSize ? "(" + dbSize + ")" : ""),
          x: x, y: y, width: w, height: h,
          row: Number(props.getProperty("row") || 0),
          col: Number(props.getProperty("col") || 0),
          taborder: Number(props.getProperty("taborder") || -1),
          component: (typeof itm.getComponent === "function") ? String(itm.getComponent() || "") : String(props.getProperty("component") || ""),
          events: {},
          libraryScript: String(props.getProperty("UTF-8action") || props.getProperty("action") || "")
        };

        // 1. Property Hooks (browser on* events): 命名规范 组件名$事件名
        var keys = props.propertyNames();
        while (keys.hasMoreElements()) {
          var k = String(keys.nextElement());
          if (k.indexOf("on") === 0 && !/Order$/.test(k)) {
            var val = String(props.getProperty(k) || "");
            if (val.trim().length > 0) {
              // browser 端 on* 事件使用 组件名$事件名 格式
              itemData.events[itemData.name + "$" + k] = val;
            }
          }
        }
        
        // 2. Method Hooks (XML) - Rhino 端事件: actionPerformed→组件名, 其他→组件名_方法名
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
                  var hookKey;
                  if (evName === "action" || evName === "dispatchAction") {
                    // Rhino 端按钮事件：actionPerformed → 组件名；其他方法 → 组件名_方法名
                    hookKey = (mName === "actionPerformed") ? itemData.name : (itemData.name + "_" + mName);
                  } else {
                    // 表单层事件 (listSelection, editingStopped 等) → 组件名_事件名
                    hookKey = itemData.name + "_" + evName;
                  }
                  itemData.events[hookKey] = String(decoded);
                } catch(e) {}
              }
            }
          }
        }
        
        if (itemData.libraryScript) itemData.events[itemData.name + "_library"] = itemData.libraryScript;

        // Table Column Extraction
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

    var resolveLabel = function(condID, isStart) {
      if (!condID) return isStart ? "Initialization" : "AUTO";
      var cond = pm.getCondTerm(condID);
      if (!cond) return isStart ? "Initialization" : "AUTO";
      var states = cond.getArtStateIDList();
      if (states && states.size() > 0) {
        var sID = states.get(0);
        if (typeof pm.getArtStateName === "function") {
           var name = pm.getArtStateName(sID);
           if (name) return String(name);
        }
        var aID = "ART" + sID.substring(3);
        var art = pm.getArtifactMap().get(aID);
        if (art) {
          var state = art.getArtState(sID);
          if (state) return String(state.getName() || "AUTO");
        }
      }
      if (typeof cond.getName === "function") {
         var n = cond.getName();
         if (n && n !== "null") return String(n);
      }
      return isStart ? "Initialization" : "AUTO";
    };

    /* 3. Fetch Topology (Links) - Robust Logic */
    var links = [];
    if (typeof pm.getFlowLinkList === 'function' && pm.getFlowLinkList()) {
      var fl = pm.getFlowLinkList();
      for (var i = 0; i < fl.size(); i++) {
        var l = fl.get(i);
        var condID = (typeof l.getCojID === 'function') ? String(l.getCojID() || "") : "";
        links.push({ 
          from: String(l.getFromID()), to: String(l.getToID()), 
          label: resolveLabel(condID, false), 
          coj: condID
        });
      }
    } else {
      for (var i = 0; i < allProcs.length; i++) {
        var p = allProcs[i];
        
        // 扫描从开始节点进入的链接
        if (typeof p.getFromStartLinkList === "function") {
          var fsl = p.getFromStartLinkList();
          if (fsl) {
            for (var j = 0; j < fsl.size(); j++) {
              var l = fsl.get(j);
              var condID = (typeof l.getCondTermID === "function") ? String(l.getCondTermID() || "") : "";
              links.push({
                from: String(l.getFromProcessID()),
                to: String(l.getToProcessID()),
                label: resolveLabel(condID, true),
                coj: condID
              });
            }
          }
        }

        // 扫描输出链接 (含指向结束节点)
        var toLinks = (typeof p.getToLinkIDList === "function") ? p.getToLinkIDList() : null;
        if (toLinks) {
          for (var j = 0; j < toLinks.size(); j++) {
            var l = toLinks.get(j);
            var condID = (typeof l.getCondTermID === "function") ? String(l.getCondTermID() || "") : "";
            links.push({
              from: String(l.getFromProcessID()),
              to: String(l.getToProcessID()),
              label: resolveLabel(condID, false),
              coj: condID
            });
          }
        }
      }
    }
    res.topology = links;

    // 3.5 Discover Control Nodes (Start/End) from topology
    var discoveredIDs = {};
    for (var i=0; i<res.nodes.length; i++) discoveredIDs[res.nodes[i].id] = true;
    
    for (var i=0; i<links.length; i++) {
        var l = links[i];
        [l.from, l.to].forEach(function(id) {
            if (!discoveredIDs[id]) {
                var name = id;
                var parentID = res.info.id;
                if (id.indexOf("Start") === 0) {
                    name = "START";
                    var suffix = id.substring(5);
                    if (res.processes[suffix]) parentID = suffix;
                    else if (suffix.indexOf("PRO") === 0 && res.processes[suffix]) parentID = suffix;
                } else if (id.indexOf("End") === 0) {
                    name = "END";
                    var suffix = id.substring(3);
                    if (res.processes[suffix]) parentID = suffix;
                }
                
                res.nodes.push({
                    id: id,
                    name: name,
                    parentID: parentID,
                    type: "Control",
                    table: ""
                });
                discoveredIDs[id] = true;
            }
        });
    }

    // 3.6 Identify Entry/Exit Nodes for all processes
    for (var i=0; i<links.length; i++) {
        var l = links[i];
        if (l.from.indexOf("Start") === 0) {
            var suffix = l.from.substring(5);
            if (res.processes[suffix]) {
                res.processes[suffix].entry_node_id = l.to;
            } else {
                // Check if target node's parent is the root project
                for (var j=0; j<res.nodes.length; j++) {
                    if (res.nodes[j].id === l.to && res.nodes[j].parentID === res.info.id) {
                        res.info.start_node_id = l.from;
                        res.info.entry_node_id = l.to;
                        break;
                    }
                }
            }
        }
        if (l.to.indexOf("End") === 0) {
            var suffix = l.to.substring(3);
            if (res.processes[suffix]) {
                if (!res.processes[suffix].exit_node_ids) res.processes[suffix].exit_node_ids = [];
                res.processes[suffix].exit_node_ids.push(l.from);
            }
        }
    }

    var faps = (typeof pm.getAllFreqAp === "function") ? pm.getAllFreqAp() : (typeof pm.getFreqapList === "function" ? pm.getFreqapList() : null);
    if (faps) {
      for (var i = 0; i < faps.size(); i++) {
        var f = faps.get(i);
        res.faps.push({ id: String(f.getID()), artID: (typeof f.getArtifactID === "function" ? String(f.getArtifactID()) : String(f.getArtID())), name: String(f.getName()) });
      }
    }

    return JSON.stringify(res);
  } catch(e) {
    var errStr = (e && e.toString) ? String(e.toString()) : "Unknown Error";
    return JSON.stringify({ error: "ERROR in AllInOne: " + errStr });
  }
})("${q}");
`.trim();
}

/**
 * 生成推送表单脚本（Artifact），支持 property / method / library 三种写入类型
 */
export function buildPushArtifactJS(p: PushArtifactParams): string {
  const tasksJson = p.tasksList ? JSON.stringify(p.tasksList) : JSON.stringify([{
    item: p.itemName,
    hook: p.hook,
    type: p.hookType,
    content: p.code,
  }]);

  return `
(function(AN, prjName, tasksList) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    AN = String(AN).trim();
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (prjName && PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + prjName;
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).trim().equals(AN)) { TA = a; break; } }
    if (!TA) throw "Artifact not found: " + AN;

    var tasks = tasksList;
    var FL = TA.getArtFormItemList();
    var getItm = function(name) {
      if (name === "Form") {
        for (var i = 0; i < FL.size(); i++) if (FL.get(i).getCmpType() == "LayerPane") return FL.get(i);
      }
      for (var i = 0; i < FL.size(); i++) if (FL.get(i).getID() == name || FL.get(i).getName() == name) return FL.get(i);
      return null;
    };

    for (var t = 0; t < tasks.length; t++) {
      var task = tasks[t];
      var itm = getItm(task.item);
      if (!itm) continue;
      if (task.type === "property") {
        itm.getProperties().setProperty(task.hook, task.content);
        if (task.hook.indexOf("onLoad") === 0) itm.getProperties().setProperty("onLoadOrder", "1");
        if (task.hook.indexOf("onClick") === 0) itm.getProperties().setProperty("onClickOrder", "1");
        if (task.hook.indexOf("onChange") === 0) itm.getProperties().setProperty("onChangeOrder", "1");
      } else if (task.type === "method") {
        var xml = String(itm.getProperties().getProperty("flowScript") || "");
        if (!xml || xml.trim().length == 0) {
            xml = '<?xml version="1.0" encoding="UTF-8"?>\\r\\n<Script version="2.0" saveVersion="3.0">\\r\\n</Script>\\r\\n';
        }
        var encoded = java.util.Base64.getEncoder().encodeToString(new java.lang.String(task.content).getBytes("UTF-8"));
        // PDE only renders Method tags whose hash attribute is non-zero.
        // Compute Java String.hashCode() of the raw script content so PDE
        // displays the Action in the designer without any special-casing.
        var evName = task.hook;
        var mName = task.hook;
        if (task.hook === "action") {
           mName = "actionPerformed";
        } else if (task.hook === "listSelection") {
           mName = "valueChanged";
        }
        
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

        // Check if EventSet exists
        var esKey = 'name="' + evName + '"';
        if (xml.indexOf('<EventSet') > -1 && xml.indexOf(esKey) > -1) {
             var esRegex = new RegExp('(<EventSet[^>]*name="' + evName + '"[^>]*>)([\\\\s\\\\S]*?)(<\\\\/EventSet>)');
             xml = xml.replace(esRegex, function(match, p1, p2, p3) {
                 if (p2.indexOf('name="' + mName + '"') > -1) {
                     return p1 + p2.replace(new RegExp('<Method[^>]*name="' + mName + '"[^>]*>[\\\\s\\\\S]*?<\\\\/Method>'), 
                                           '<Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>') + p3;
                 } else {
                     return p1 + p2 + '\\r\\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\\r\\n    ' + p3;
                 }
             });
        } else {
             // Append new EventSet
             var newEs = '    <EventSet name="' + evName + '">\\r\\n        <Method hash="' + hashVal + '" name="' + mName + '">' + encoded + '</Method>\\r\\n    </EventSet>\\r\\n';
             xml = xml.replace("</Script>", newEs + "</Script>");
        }
        itm.getProperties().setProperty("flowScript", xml);
      } else if (task.type === "library") {
        itm.getProperties().setProperty("UTF-8action", task.content);
      }
    }

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    var ok = M.saveDataToDB();
    if (ok) {
      CI.refresh();
      // Force the PDE ScriptManager to reload from the updated flowScript.
      // FormModel.loadScript() only runs on artifact open, so after a Rhino-based
      // property write we must explicitly trigger a script viewer reload and
      // re-set the open object so the designer rebuilds its in-memory state.
      try { CI.loadScriptViewerContent(); } catch(ignored) {}
      try { CI.setOpenObject(TA); } catch(ignored) {}
      return "SUCCESS";
    }
    return "FAIL_SAVE";
  } catch(e) { return "ERROR: " + e.toString(); }
})(${JSON.stringify(p.artName)}, ${JSON.stringify(p.prjName)}, ${tasksJson});
`.trim();
}

/**
 * 生成推送流程节点脚本（Process Node hooks: preAction / postAction 等）
 */
export function buildPushProcessJS(p: PushProcessParams): string {
  // 将 hook 名映射到对应的 Java setter 方法名
  // 参考 spy_templates.py PUSH_PROCESS_PROPERTY_TEMPLATE 中的 propSetter 逻辑
  const setterMap: Record<string, string> = {
    preAction:          "setPreAction",
    postAction:         "setPostAction",
    action:             "setAction",
    timeoutAction:      "setTimeoutAction",
    dispatchAction:     "setDispatchAction",
    endConditionScript: "setEndConditionScript",
  };
  const setter = setterMap[p.hook] ?? `set${p.hook.charAt(0).toUpperCase()}${p.hook.slice(1)}`;

  return `
(function(nodeID, propSetter, jsCode, prjName) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface();
    var node = null;
    var PL = M.getProjectElmList();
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
        if (String(allProcs[j].getID()).equals(nodeID)) { node = allProcs[j]; break; }
      }
      if (node) break;
    }
    if (!node) return "NODE_NOT_FOUND: " + nodeID;
    if (typeof node[propSetter] === "function") {
      node[propSetter](jsCode);
      M.saveDataToDB();
      CI.refresh();
      return "SUCCESS";
    }
    return "SETTER_NOT_FOUND: " + propSetter;
  } catch(e) { return "ERROR: " + e.toString(); }
})(${JSON.stringify(p.nodeId)}, ${JSON.stringify(setter)}, ${JSON.stringify(p.code)}, ${JSON.stringify(p.prjName)});
`.trim();
}

/**
 * 生成缓存清理脚本（通过 TCP Bridge 触发 PASE Server 缓存清理）
 * target: "pase" — 清理 PASE Server 端缓存（流程定义、节点脚本）
 */
export function buildClearCacheJS(target: "pase" = "pase"): string {
  // 通过 PASE WFCI 接口触发服务器端缓存清理
  // 参考 debug-cli.py clear_pase_cache() 的实现逻辑
  return `
(function() {
  try {
    if (typeof wfci !== "undefined" && typeof wfci.clearCache === "function") {
      wfci.clearCache();
      return "SUCCESS";
    }
    if (typeof Packages !== "undefined") {
      var cls = Packages.pe.pase.ClientAPI;
      if (cls) { cls.clearCache(); return "SUCCESS"; }
    }
    return "CACHE_CLEAR_NOT_SUPPORTED";
  } catch(e) { return "ERROR: " + e.toString(); }
})();
`.trim();
}

/** 生成项目列表查询脚本，返回 JSON Array of { id, name } */
export function buildListProjectsJS(): string {
  return `
(function() {
  try {
    var PL = pde.getModel().getProjectElmList();
    var res = [];
    for (var i = 0; i < PL.size(); i++) {
      var p = PL.get(i);
      res.push({ id: String(p.getID()), name: String(p.getName()) });
    }
    return JSON.stringify(res);
  } catch(e) { return JSON.stringify({ error: e.toString() }); }
})();
`.trim();
}

/**
 * 生成导出专案脚本 (Binary .prj)
 */
export function buildExportProjectJS(prjName: string, outPath: string): string {
  const p = prjName.replace(/"/g, '\\"');
  const o = outPath.replace(/"/g, '\\"');
  return `
(function(prjName, outPath) {
  try {
    var CI = pde.getControlInterface();
    var PL = pde.getModel().getProjectElmList();
    var prjID = null;
    for (var i = 0; i < PL.size(); i++) {
        if (PL.get(i).getName().equals(prjName)) { prjID = PL.get(i).getID(); break; }
    }
    if (!prjID) return "PROJECT_NOT_FOUND";
    CI.exportProject(prjID, outPath);
    return "SUCCESS";
  } catch(e) { return "ERROR: " + e.toString(); }
})("${p}", "${o}");
  `.trim();
}

/**
 * 生成组件全量属性查询脚本
 */
export function buildInspectComponentJS(p: InspectComponentParams): string {
  const q = JSON.stringify(p);
  return `
(function(params) {
  try {
    var F = pde, M = F.getModel(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(params.prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + params.prjName;
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).trim().equals(params.artName)) { TA = a; break; } }
    if (!TA) throw "Artifact not found: " + params.artName;

    var itms = TA.getArtFormItemList();
    var itm = null;
    for (var j = 0; j < itms.size(); j++) {
      if (itms.get(j).getID().equals(params.itemID) || itms.get(j).getName().equals(params.itemID)) {
        itm = itms.get(j); break;
      }
    }
    if (!itm) throw "Item not found: " + params.itemID;

    var res = { id: String(itm.getID()), name: String(itm.getName()), class: String(itm.getClass().getName()), properties: {} };
    var props = itm.getProperties();
    var keys = props.propertyNames();
    while (keys.hasMoreElements()) {
      var k = keys.nextElement();
      res.properties[String(k)] = String(props.getProperty(k) || "");
    }
    return JSON.stringify(res);
  } catch(e) { return JSON.stringify({ error: e.toString() }); }
})(${q});
  `.trim();
}

/**
 * 生成原子化属性更新脚本
 */
export function buildUpdateComponentPropertyJS(p: UpdateComponentPropertyParams): string {
  const q = JSON.stringify(p);
  return `
(function(params) {
  try {
    var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(params.prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + params.prjName;
    var AM = PM.getArtifactMap(), TA = null, it = AM.values().iterator();
    while (it.hasNext()) { var a = it.next(); if (String(a.getName()).trim().equals(params.artName)) { TA = a; break; } }
    if (!TA) throw "Artifact not found: " + params.artName;

    var itms = TA.getArtFormItemList();
    var itm = null;
    for (var j = 0; j < itms.size(); j++) {
      if (itms.get(j).getID().equals(params.itemID) || itms.get(j).getName().equals(params.itemID)) {
        itm = itms.get(j); break;
      }
    }
    if (!itm) throw "Item not found: " + params.itemID;

    itm.getProperties().setProperty(params.key, params.value);
    
    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    var ok = M.saveDataToDB();
    if (ok) { CI.refresh(); return "SUCCESS"; }
    return "FAIL_SAVE";
  } catch(e) { return "ERROR: " + e.toString(); }
})(${q});
  `.trim();
}

/** 压缩 JS 为单行（发送前调用，避免 TCP 换行符冲突） */
export function minifyForTcp(js: string): string {
  return js.split("\n").map(l => l.trim()).filter(Boolean).join(" ");
}

export function buildPushLibraryJS(pkg: string, name: string, code: string): string {
  const p = JSON.stringify(pkg);
  const n = JSON.stringify(name);
  const b64Code = Buffer.from(code).toString("base64");
  
  return `
(function(pkg, name, b64) {
  try {
    var M = pde.getModel(), SLM = M.getScriptLibraryModel();
    var fullName = pkg + "." + name;
    var jsCode = new java.lang.String(java.util.Base64.getDecoder().decode(b64), "UTF-8");

    var lib = null;
    var map = SLM.getScriptLibraryMap();
    var it = map.values().iterator();
    while (it.hasNext()) {
      var item = it.next();
      if (String(item.getFullName()) === fullName) { lib = item; break; }
    }
    
    if (lib) {
      lib.setScriptSource(jsCode);
      SLM.updateScriptLibrary(lib);
      M.saveDataToDB();
      return "SUCCESS: UPDATED " + fullName;
    } else {
      var current = SLM.getRoot();
      var newLib = SLM.newScriptLibrary(current);
      newLib.setId(SLM.getNewID(2));
      newLib.setName(name);
      newLib.setScriptSource(jsCode);
      SLM.insertScriptLibrary(current, newLib);
      M.saveDataToDB();
      return "SUCCESS: CREATED " + fullName;
    }
  } catch (e) { return "ERROR: " + e.toString(); }
})(${p}, ${n}, "${b64Code}");
  `;
}
