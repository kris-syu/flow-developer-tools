(function(fullName, code) {
  try {
    var F = pde, M = F.getModel();
    var SLM = M.getScriptLibraryModel();
    if (!SLM) return "ERROR: ScriptLibraryModel not found";
    
    var map = SLM.getScriptLibraryMap();
    var targetLib = null;
    var it = map.values().iterator();
    while (it.hasNext()) {
      var sl = it.next();
      if (String(sl.getFullName()).equals(fullName)) {
        targetLib = sl;
        break;
      }
    }
    
    if (!targetLib) return "ERROR: Script Library not found: " + fullName;

    targetLib.setScriptSource(code);
    SLM.updateScriptLibrary(targetLib);
    
    var saveOk = M.saveDataToDB();
    // 强制转换为字符串，防止桥接层对 boolean/null 的解析歧义
    return saveOk ? "SUCCESS" : "ERROR: Save failed (return=" + saveOk + ")";
  } catch(e) { return "ERROR: " + String(e); }
})("{{ART_NAME}}", "{{CODE}}");
