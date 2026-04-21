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
  prjName: string;   // 专案名称，用于在 PDE 内定位 Project
  artName: string;   // 表单名称（Artifact 名），用于定位 Artifact
  itemName: string;  // 表单控件名（"Form" 表示 LayerPane/整张表单）
  hook: string;      // 属性名或方法名（如 "postJavaScript", "preAction", "onclick"）
  hookType: "property" | "method" | "library";  // 对应 PDE 内的写入方式
  code: string;      // 已经 Babel 降级后的 ES3 代码
}

export interface PushProcessParams {
  nodeId: string;    // 流程节点 ID（来自 meta.yaml 的 id 字段）
  prjName: string;
  hook: string;      // "preAction" | "postAction" | "action" | "dispatchAction" 等
  code: string;      // 已经 Babel 降级后的 ES3 代码
}

export interface AllInOneResult {
  info: { id: string; name: string };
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
  type: string;   // "Process" | "SignProcess" | "Art" 等
  table: string;  // "Pro_GenInf" | "Sign_GenInf" | "Art_GenInf" 等
}

export interface ProcessScripts {
  preAction: string;
  postAction: string;
  action: string;
  timeoutAction: string;
  dispatchAction: string;
  endConditionScript: string;
}

export interface FormData {
  postJavaScript: string;
  items: FormItem[];
  states: FormState[];
}

export interface FormItem {
  id: string;
  name: string;
  type: string;
  component: string;
  events: Record<string, string>;
  flowScript: string;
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
      if (t == "Process") return "Pro_GenInf";
      if (t == "IntegratedAuthorizationProcess") return "Iap_GenInf";
      if (t == "SignProcess") return "Sign_GenInf";
      if (t == "MultiFunction") return "Mfp_GenInf";
      return t + "_GenInf";
    };

    var pList = (typeof pm.getAllProcess === "function") ? pm.getAllProcess() : pm.getProElmList();
    for (var i = 0; i < pList.size(); i++) {
      var p = pList.get(i);
      var pID = String(p.getID());
      var nt = String(p.getClass().getSimpleName().replace("My", ""));
      var tbl = getTable(nt);
      res.nodes.push({
        id: pID, name: String(p.getName()),
        parentID: (typeof p.getParentID === "function") ? String(p.getParentID() || "ROOT") : "ROOT",
        type: nt, table: tbl
      });
      res.processes[pID] = {
        preAction:          (typeof p.getPreAction === "function")          ? String(p.getPreAction() || "")          : "",
        postAction:         (typeof p.getPostAction === "function")         ? String(p.getPostAction() || "")         : "",
        action:             (typeof p.getAction === "function")             ? String(p.getAction() || "")             : "",
        timeoutAction:      (typeof p.getTimeoutAction === "function")      ? String(p.getTimeoutAction() || "")      : "",
        dispatchAction:     (typeof p.getDispatchAction === "function")     ? String(p.getDispatchAction() || "")     : "",
        endConditionScript: (typeof p.getEndConditionScript === "function") ? String(p.getEndConditionScript() || "") : ""
      };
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
      var aData = { postJavaScript: (typeof a.getPostJavaScript === "function") ? String(a.getPostJavaScript() || "") : "", items: [], states: [] };
      var itms = a.getArtFormItemList();
      for (var j = 0; j < itms.size(); j++) {
        var itm = itms.get(j);
        var evs = {};
        var props = itm.getProperties();
        var keys = props.propertyNames();
        while (keys.hasMoreElements()) {
          var k = keys.nextElement();
          var kStr = String(k);
          if (kStr.indexOf("on") === 0 && !/Order$/.test(kStr)) evs[kStr] = String(props.getProperty(k) || "");
        }
        aData.items.push({
          id: String(itm.getID()), name: String(itm.getName()),
          type: String(itm.getCmpType()),
          component: (typeof itm.getComponent === "function") ? String(itm.getComponent() || "") : String(props.getProperty("component") || ""),
          events: evs,
          flowScript: String(props.getProperty("flowScript") || "")
        });
      }
      res.forms[aID] = aData;
    }

    var links = (typeof pm.getFlowLinkList === "function") ? pm.getFlowLinkList() : null;
    if (links) {
      for (var i = 0; i < links.size(); i++) {
        var l = links.get(i);
        res.topology.push({ from: String(l.getFromID()), to: String(l.getToID()), label: String(l.getTriggerState() || ""), coj: (typeof l.getCojID === "function") ? String(l.getCojID() || "") : "" });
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
  // JSON.stringify 确保代码字符串被正确转义（含换行、引号等）
  const codeJson = JSON.stringify(p.code);
  const tasksJson = JSON.stringify([{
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
        if (!xml || xml.trim().length == 0) xml = '<?xml version="1.0" encoding="UTF-8"?><FormScript></FormScript>';
        var encoded = java.util.Base64.getEncoder().encodeToString(new java.lang.String(task.content).getBytes("UTF-8"));
        var mKey = 'name="' + task.hook + '"';
        if (xml.indexOf(mKey) > -1) {
          xml = xml.replace(new RegExp('<Method[^>]*name="' + task.hook + '"[^>]*>[\\s\\S]*?<\\/Method>'), '<Method name="' + task.hook + '" hash="0">' + encoded + '</Method>');
        } else {
          xml = xml.replace("</FormScript>", '<Method name="' + task.hook + '" hash="0">' + encoded + '</Method></FormScript>');
        }
        itm.getProperties().setProperty("flowScript", xml);
      } else if (task.type === "library") {
        itm.getProperties().setProperty("UTF-8action", task.content);
      }
    }

    PM.updateArtifact(TA);
    PM.setProjectModify(true);
    var ok = M.saveDataToDB();
    if (ok) { CI.refresh(); return "SUCCESS"; }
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
      var pList = (typeof pm.getAllProcess === "function") ? pm.getAllProcess() : pm.getProElmList();
      for (var j = 0; j < pList.size(); j++) {
        if (pList.get(j).getID().equals(nodeID)) { node = pList.get(j); break; }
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

/** 压缩 JS 为单行（发送前调用，避免 TCP 换行符冲突） */
export function minifyForTcp(js: string): string {
  return js.split("\n").map(l => l.trim()).filter(Boolean).join(" ");
}
