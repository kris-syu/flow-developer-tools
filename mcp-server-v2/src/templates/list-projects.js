// src/templates/list-projects.js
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
