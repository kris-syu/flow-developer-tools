(function(fullName, code) {
  try {
    var F = pde, M = F.getModel();
    var SLM = M.getScriptLibraryModel();
    if (!SLM) return "ERROR: ScriptLibraryModel not found";
    
    var segments = fullName.split('.');
    var libName = segments.pop();
    var currentFolder = SLM.getRoot();
    
    // 1. 递归进入/创建文件夹
    for (var i = 0; i < segments.length; i++) {
        var segName = segments[i];
        var foundFolder = null;
        var folderIds = currentFolder.getScriptFolderIdList();
        if (folderIds) {
          for (var j = 0; j < folderIds.size(); j++) {
              var f = SLM.getScriptForderById(folderIds.get(j));
              if (f && String(f.getName()).equals(segName)) {
                  foundFolder = f;
                  break;
              }
          }
        }
        
        if (!foundFolder) {
            foundFolder = new Packages.pe.pde.ScriptForder();
            foundFolder.setName(segName);
            foundFolder.setId(M.getNewID(18)); // 18 is SCF
            foundFolder.setParentId(currentFolder.getId());
            SLM.insertScriptForder(foundFolder);
        }
        currentFolder = foundFolder;
    }
    
    // 2. 查找或创建 Library
    var targetLib = null;
    var libIds = currentFolder.getScriptLibraryIdList();
    if (libIds) {
      for (var k = 0; k < libIds.size(); k++) {
          var sl = SLM.getScriptLibraryById(libIds.get(k));
          if (sl && String(sl.getName()).equals(libName)) {
              targetLib = sl;
              break;
          }
      }
    }
    
    if (!targetLib) {
        targetLib = new Packages.pe.pde.ScriptLibrary();
        targetLib.setName(libName);
        targetLib.setId(M.getNewID(17)); // 17 is SCL
        targetLib.setParentId(currentFolder.getId());
        SLM.insertScriptLibrary(targetLib);
    }

    // 3. 更新代码并保存
    targetLib.setScriptSource(code);
    SLM.updateScriptLibrary(targetLib);
    
    var saveOk = M.saveDataToDB();
    return saveOk ? "SUCCESS" : "ERROR: Save failed";
  } catch(e) { return "ERROR: " + String(e); }
})("{{ART_NAME}}", {{CODE}});
