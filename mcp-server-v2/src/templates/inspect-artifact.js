/**
 * inspect-artifact.js — 探测表单/应用程式属性 (v4.5 - Reflection Fallback)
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

    var result = {};
    
    // 优先尝试 getProperties()
    if (typeof TA.getProperties === "function") {
      var props = TA.getProperties();
      if (props) {
        var keys = props.propertyNames();
        while (keys.hasMoreElements()) {
          var k = String(keys.nextElement());
          result[k] = String(props.getProperty(k) || "");
        }
      }
    }

    // 无论有没有 getProperties，都通过反射补充 getXxx 方法
    var methods = TA.getClass().getMethods();
    for (var j = 0; j < methods.length; j++) {
      var m = methods[j];
      var name = String(m.getName());
      if (name.indexOf("get") === 0 && m.getParameterTypes().length === 0) {
        // 转换键名: getFooBar -> fooBar
        var key = name.substring(3);
        key = key.charAt(0).toLowerCase() + key.slice(1);
        
        // 避免覆盖已有属性 (除非已有属性是空的)
        if (result[key] && result[key] !== "") continue;
        
        try {
          var val = m.invoke(TA);
          if (val === null) {
            result[key] = "null";
          } else if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") {
            result[key] = String(val);
          } else if (val instanceof java.lang.String || val instanceof java.lang.Number || val instanceof java.lang.Boolean) {
            result[key] = String(val);
          }
        } catch(e) {}
      }
    }

    // 确保核心 ID/Name/Type 存在
    result["id"] = String(TA.getID());
    result["name"] = String(TA.getName());
    result["type"] = String(TA.getType());

    return JSON.stringify(result);
  } catch(e) { return JSON.stringify({ error: String(e) }); }
})("{{PROJECT_NAME}}", "{{ART_NAME}}");
