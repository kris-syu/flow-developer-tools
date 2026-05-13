/**
 * inspect-node.js — 探测流程节点属性 (v4.6 - Complex Objects Support)
 *
 * 占位符：
 *   {{PROJECT_NAME}}
 *   {{NODE_NAME}}
 */
(function(prjName, nodeName) {
  try {
    var F = pde, M = F.getModel(), PL = M.getProjectElmList(), PM = null;
    for (var i = 0; i < PL.size(); i++) {
      var PE = PL.get(i);
      if (PE.getName().equals(prjName)) { PM = M.getProjectModel(PE.getID(), true); break; }
    }
    if (!PM) throw "Project not found: " + prjName;
    
    var node = null;
    var allProcs = [];
    var addL = function(l) { if (l) { for (var k=0; k<l.size(); k++) allProcs.push(l.get(k)); } };
    
    addL(typeof PM.getAllProcess === "function" ? PM.getAllProcess() : (typeof PM.getProElmList === "function" ? PM.getProElmList() : null));
    addL(typeof PM.getAllCountersign === "function" ? PM.getAllCountersign() : (typeof PM.getCountersignList === "function" ? PM.getCountersignList() : null));
    addL(typeof PM.getAllIntegratedAuthorizationProcess === "function" ? PM.getAllIntegratedAuthorizationProcess() : (typeof PM.getIntegratedAuthorizationProcessList === "function" ? PM.getIntegratedAuthorizationProcessList() : null));
    addL(typeof PM.getAllCreateProcess === "function" ? PM.getAllCreateProcess() : (typeof PM.getCreateProcessList === "function" ? PM.getCreateProcessList() : null));
    addL(typeof PM.getAllCallProcess === "function" ? PM.getAllCallProcess() : null);

    for (var j = 0; j < allProcs.length; j++) {
      var p = allProcs[j];
      if (String(p.getName()).equals(nodeName) || String(p.getID()).equals(nodeName)) {
        node = p; break;
      }
    }
    if (!node) throw "Node not found: " + nodeName;

    var result = {};
    
    // 1. 尝试 getProperties()
    if (typeof node.getProperties === "function") {
      var props = node.getProperties();
      if (props) {
        var keys = props.propertyNames();
        while (keys.hasMoreElements()) {
          var k = String(keys.nextElement());
          result[k] = String(props.getProperty(k) || "");
        }
      }
    }

    // 2. 通过反射补充所有 getXxx 方法
    var methods = node.getClass().getMethods();
    for (var mIdx = 0; mIdx < methods.length; mIdx++) {
      var m = methods[mIdx];
      var name = String(m.getName());
      if (name.indexOf("get") === 0 && m.getParameterTypes().length === 0) {
        var key = name.substring(3);
        key = key.charAt(0).toLowerCase() + key.slice(1);
        
        // 避免重复
        if (result[key] && result[key] !== "" && result[key] !== "null") continue;
        
        try {
          var val = m.invoke(node);
          if (val === null) {
            result[key] = "null";
          } else if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
            result[key] = String(val);
          } else if (val instanceof java.lang.String || val instanceof java.lang.Number || val instanceof java.lang.Boolean) {
            result[key] = String(val);
          } else if (val instanceof java.util.Collection || val instanceof java.util.Map || val instanceof java.util.Vector) {
            // 对集合类进行序列化输出
            result[key] = String(val.toString());
          }
        } catch(e) {}
      }
    }

    // 3. 核心基础属性
    result["id"] = String(node.getID());
    result["name"] = String(node.getName());
    result["type"] = String(node.getClass().getSimpleName());
    
    return JSON.stringify(result);
  } catch(e) { return JSON.stringify({ error: String(e) }); }
})("{{PROJECT_NAME}}", "{{NODE_NAME}}");
