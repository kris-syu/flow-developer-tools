
(function(prjIDOrName) {
    try {
        var F = pde, M = F.getModel(), CI = F.getControlInterface(), PL = M.getProjectElmList();
        var pm = null, PE = null;
        for (var i=0; i<PL.size(); i++) {
            var p = PL.get(i);
            if (p.getID().equals(prjIDOrName) || p.getName().equals(prjIDOrName)) {
                PE = p;
                pm = M.getProjectModel(p.getID(), true);
                break;
            }
        }
        if (!pm) return JSON.stringify({error: "Project not found: " + prjIDOrName});
        
        var res = { 
            info: { id: String(PE.getID()), name: String(PE.getName()) },
            nodes: [],
            processes: {}, forms: {}, topology: [], faps: [] 
        };
        
        // 1. Fetch Processes (getAllProcess is reliable on ProjectModel)
        var pList = (typeof pm.getAllProcess === 'function') ? pm.getAllProcess() : pm.getProElmList();
        for (var i=0; i<pList.size(); i++) {
            var p = pList.get(i);
            var nodeType = p.getClass().getSimpleName().replace("My", "");
            res.nodes.push({
                id: String(p.getID()),
                name: String(p.getName()),
                parentID: (typeof p.getParentID === 'function') ? String(p.getParentID() || "ROOT") : "ROOT",
                type: nodeType,
                table: nodeType + "_GenInf"
            });
            res.processes[p.getID()] = {
                preAction: (typeof p.getPreAction === 'function') ? String(p.getPreAction() || "") : "",
                postAction: (typeof p.getPostAction === 'function') ? String(p.getPostAction() || "") : "",
                action: (typeof p.getAction === 'function') ? String(p.getAction() || "") : "",
                timeoutAction: (typeof p.getTimeoutAction === 'function') ? String(p.getTimeoutAction() || "") : "",
                dispatchAction: (typeof p.getDispatchAction === 'function') ? String(p.getDispatchAction() || "") : ""
            };
        }

        // 2. Fetch Artifacts (getArtifactMap is standard)
        var it = pm.getArtifactMap().values().iterator();
        while (it.hasNext()) {
            var a = it.next();
            res.nodes.push({
                id: String(a.getID()),
                name: String(a.getName()),
                parentID: (typeof a.getParentID === 'function') ? String(a.getParentID() || PE.getID()) : PE.getID(),
                type: "Art",
                table: "Art_GenInf"
            });
            var aData = { 
                postJavaScript: (typeof a.getPostJavaScript === 'function') ? String(a.getPostJavaScript() || "") : "", 
                items: [], states: [] 
            };
            var itms = a.getArtFormItemList();
            for (var j=0; j<itms.size(); j++) {
                var itm = itms.get(j);
                var evs = {};
                var props = itm.getProperties();
                var keys = props.propertyNames();
                while(keys.hasMoreElements()) {
                    var k = keys.nextElement();
                    if (k.startsWith("on") && !k.endsWith("Order")) evs[k] = String(props.getProperty(k) || "");
                }
                aData.items.push({
                    id: String(itm.getID()),
                    name: String(itm.getName()),
                    type: String(itm.getCmpType()),
                    component: (typeof itm.getComponent === 'function') ? String(itm.getComponent() || "") : String(props.getProperty("component") || ""),
                    events: evs,
                    flowScript: String(props.getProperty("flowScript") || ""),
                    UTF8action: String(props.getProperty("UTF-8action") || "")
                });
            }
            res.forms[a.getID()] = aData;
        }

        // 3. Fetch Topology (Links) - Defensive iteration
        var links = (typeof pm.getFlowLinkList === 'function') ? pm.getFlowLinkList() : null;
        if (links) {
            for (var i=0; i<links.size(); i++) {
                var l = links.get(i);
                res.topology.push({ from: String(l.getFromID()), to: String(l.getToID()), label: String(l.getTriggerState() || ""), coj: (typeof l.getCojID === 'function') ? String(l.getCojID() || "") : "" });
            }
        }

        // 4. Fetch Frequency Apps (FAPs)
        var faps = (typeof pm.getAllFreqAp === 'function') ? pm.getAllFreqAp() : (typeof pm.getFreqapList === 'function' ? pm.getFreqapList() : null);
        if (faps) {
            for (var i=0; i<faps.size(); i++) {
                var f = faps.get(i);
                res.faps.push({ id: String(f.getID()), artID: String(f.getArtID()), name: String(f.getName()) });
            }
        }
        
        return JSON.stringify(res);
    } catch(e) { 
        return JSON.stringify({error: "ERROR in Template: " + e.toString()}); 
    }
})("TEST");

