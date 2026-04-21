import re

with open("dev-cli.py", "r") as f:
    code = f.read()

# We want to replace everything from "def push(self," down to "def _safe_path(self, name):"
# The regex looks for def push... and ends right before def _safe_path

new_methods = """
    def push(self, file_path):
        if not os.path.exists(file_path):
            return f"FILE ERROR: {file_path} not found"
        
        with open(file_path, 'r', encoding='utf-8') as f: code = f.read()
        code_literal = json.dumps(code)
        
        parts = os.path.normpath(file_path).split(os.sep)
        idx = parts.index(self.projects_dir)
        prj_name = parts[idx + 1]
        
        self.log(f"Phase 1: Smart Routing & Injecting into PDE memory...")
        
        # Determine Routing
        if '流程關卡' in parts:
            node_name_dirty = parts[parts.index('流程關卡') + 1]
            # e.g. [Pro_GenInf]Permission Application
            if node_name_dirty.startswith('['):
                node_name = node_name_dirty.split(']', 1)[1]
            else:
                node_name = node_name_dirty
                
            filename = parts[-1]
            prop_setter = f"set{filename.split('.')[0]}" # setPreAction, setPostAction etc
            
            # Need node_id to use PROCESS_TEMPLATE. Python side resolve ID.
            # We can get it from meta.yaml
            meta_path = os.path.join(*parts[:parts.index('流程關卡')+2], 'meta.yaml')
            node_id = ""
            with open(meta_path, 'r') as mf:
                for line in mf:
                    if line.startswith('id:'): node_id = line.split('id:')[1].strip()
            
            js_persist = spy_templates.PUSH_PROCESS_PROPERTY_TEMPLATE.format(
                node_id=node_id, prop_setter=prop_setter, js_code_literal=code_literal, prj_name=prj_name
            ).strip()
            
        elif '表單' in parts:
            art_name = parts[parts.index('表單') + 1]
            env_dir = parts[-2]
            filename = parts[-1]
            
            if env_dir == 'browser':
                if filename == 'Form_Shared.js':
                    js_persist = spy_templates.PUSH_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name="Form", prop_name="postJavaScript", 
                        js_code_literal=code_literal, prj_name=prj_name
                    ).strip()
                elif filename == 'Form_onLoad.js':
                    js_persist = spy_templates.PUSH_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name="Form", prop_name="onLoad", 
                        js_code_literal=code_literal, prj_name=prj_name
                    ).strip()
                else:
                    item_name = filename.split('_')[0]
                    prop_name = filename.split('_')[1].split('.')[0]
                    js_persist = spy_templates.PUSH_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name=item_name, prop_name=prop_name, 
                        js_code_literal=code_literal, prj_name=prj_name
                    ).strip()
                    
            elif env_dir == 'rhino':
                if filename.endswith('_Action.js') or filename.endswith('_action.js'):
                    # It's an Action, needs XML flowScript patching
                    # Read current flowScript using GET_FORM_PROPERTY_TEMPLATE
                    item_name = filename.split('_')[0]
                    if item_name == 'Form': item_name = 'Form'
                    js_get = spy_templates.GET_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name=item_name, prop_name="flowScript", prj_name=prj_name
                    ).strip()
                    cur_xml = self.send_command(f"js " + " ".join(line.strip() for line in js_get.splitlines() if line.strip()))
                    if cur_xml.startswith('ERROR:'): return cur_xml
                    
                    if not cur_xml or len(cur_xml.strip()) == 0:
                        cur_xml = '<?xml version="1.0" encoding="UTF-8"?><FormScript></FormScript>'
                        
                    root = ET.fromstring(cur_xml)
                    m_name = filename.split('_')[1].split('.')[0]
                    if m_name == 'openFormUIAction': m_name = 'openFormUiAction'
                    
                    ev_set = root.find(f".//EventSet[@name='{item_name}']")
                    if ev_set is None:
                        ev_set = ET.SubElement(root, 'EventSet', {{'name': item_name}})
                        
                    meth = ev_set.find(f".//Method[@name='{m_name}']")
                    if meth is None:
                        meth = ET.SubElement(ev_set, 'Method', {{'name': m_name, 'hash': '0'}})
                        
                    meth.text = base64.b64encode(code.encode('utf-8')).decode('utf-8')
                    new_xml = ET.tostring(root, encoding='utf-8').decode('utf-8')
                    if "<?xml" not in new_xml: new_xml = '<?xml version="1.0" encoding="UTF-8"?>' + new_xml
                    
                    js_persist = spy_templates.PUSH_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name=item_name, prop_name="flowScript", 
                        js_code_literal=json.dumps(new_xml), prj_name=prj_name
                    ).strip()
                else:
                    # It is an FScriptLibrary node, filename is the node name FormCommon.js
                    item_name = filename.split('.')[0]
                    js_persist = spy_templates.PUSH_FORM_PROPERTY_TEMPLATE.format(
                        art_name=art_name, item_name=item_name, prop_name="UTF-8action", 
                        js_code_literal=code_literal, prj_name=prj_name
                    ).strip()
        else:
            return "ERROR: Unrecognized path structure for Smart Routing."

        cmd_persist = " ".join(line.strip() for line in js_persist.splitlines() if line.strip())
        res1 = self.send_command(f"js {cmd_persist}")
        if res1 != "SUCCESS": return f"\\n❌ PHASE 1 FAILED:\\n{res1}"
            
        subprocess.run(["osascript", "-e", f'display notification "Pushed {os.path.basename(file_path)}" with title "PDE Sync"'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return f"\\n✅ SUCCESS: Pushed '{filename}' to PDE memory and DB."

    def pull(self, prj_id_or_name):
        self.log(f"Resolving project '{prj_id_or_name}'...")
        res = self.sql_query(f"SELECT PrjID, Name FROM Project WHERE PrjID='{prj_id_or_name}' OR Name='{prj_id_or_name}'")
        if not res or isinstance(res, str): return f"ERROR: Project not found or DB error: {res}"
        
        prj_id = res[0]['PrjID']
        prj_name = self._safe_path(res[0]['Name'])
        prj_path = os.path.join(self.projects_dir, prj_name)
        os.makedirs(prj_path, exist_ok=True)

        with open(os.path.join(prj_path, 'meta.yaml'), 'w', encoding='utf-8') as f:
            f.write(f"id: {prj_id}\\nname: \\"{res[0]['Name']}\\"\\n")

        self.log(f"Fetching project definitions (Chunked RMI Bridge)...")
        YAML_HEADER = "# [SYSTEM GENERATED] DO NOT EDIT THIS FILE DIRECTLY.\\n"
        
        # GET ALL SCRIPTS IN ONE GO
        js_cmd = spy_templates.GET_ALL_PROJECT_SCRIPTS_TEMPLATE.format(prj_id=prj_id)
        cmd_str = " ".join(l.strip() for l in js_cmd.splitlines() if l.strip())
        res_scripts_raw = self.send_command(f"js {cmd_str}")
        if res_scripts_raw.startswith("ERROR"): return res_scripts_raw
        scripts_res = json.loads(res_scripts_raw)

        tables = ['Pro_GenInf', 'Iap_GenInf', 'Art_GenInf']
        struct = {{}}
        for t in tables:
            res = self.sql_query(f"SELECT * FROM {t} WHERE PrjID='{prj_id}'")
            struct[t] = res if not isinstance(res, str) else []
            
        all_nodes = []
        for table, rows in struct.items():
            for row in rows:
                row['_type'] = table.replace('_GenInf', '')
                row['_table'] = table
                all_nodes.append(row)

        node_map = {{}}
        for n in all_nodes:
            pid = n.get('ParentID') or 'ROOT'
            if pid not in node_map: node_map[pid] = []
            node_map[pid].append(n)

        state_file = os.path.join(prj_path, '.sync_state.json')
        sync_state = json.load(open(state_file)) if os.path.exists(state_file) else {{}}

        def build_tree(parent_id, current_dir):
            if parent_id not in node_map: return
            for node in node_map[parent_id]:
                n_id = node.get('ProID') or node.get('ArtID') or 'Unknown'
                n_name = node.get('Name') or node.get('ProName') or 'Unnamed'
                type_label = node['_type']
                
                if parent_id == prj_id:
                    if node['_table'] == 'Art_GenInf': base, folder = os.path.join(prj_path, '表單'), self._safe_path(n_name)
                    else: base, folder = os.path.join(prj_path, '流程關卡'), f"[{type_label}]{self._safe_path(n_name)}"
                    os.makedirs(base, exist_ok=True)
                else:
                    base, folder = current_dir, f"[{type_label}]{self._safe_path(n_name)}"
                
                node_dir = os.path.join(base, folder)
                os.makedirs(node_dir, exist_ok=True)

                with open(os.path.join(node_dir, 'meta.yaml'), 'w', encoding='utf-8') as f:
                    f.write(YAML_HEADER)
                    f.write(f"id: {n_id}\\nname: \\"{n_name}\\"\\ntype: {type_label}\\n")

                self._extract_scripts_v3(node, node_dir, prj_path, sync_state, scripts_res)
                build_tree(n_id, node_dir)

        self.log("Writing structural files to disk...")
        build_tree(prj_id, prj_path)
        with open(state_file, 'w', encoding='utf-8') as f: json.dump(sync_state, f, indent=2)
        return f"✅ SUCCESS: Project '{prj_name}' pulled successfully."

    def _extract_scripts_v3(self, node, node_dir, prj_root, sync_state, scripts_res):
        n_id = node.get('ProID') or node.get('ArtID')
        type_l = node['_table']
        
        if type_l == 'Pro_GenInf':
            rhino_dir = os.path.join(node_dir, 'rhino')
            p_data = scripts_res['processes'].get(n_id, {{}})
            for k, v in p_data.items():
                if k != 'name':
                    os.makedirs(rhino_dir, exist_ok=True)
                    self._write_js(rhino_dir, f"{k}.js", v, prj_root, sync_state)
                    
        elif type_l == 'Art_GenInf':
            rhino_dir = os.path.join(node_dir, 'rhino')
            browser_dir = os.path.join(node_dir, 'browser')
            a_data = scripts_res['forms'].get(n_id, {{}})
            
            pjs = a_data.get('postJavaScript')
            if pjs:
                os.makedirs(browser_dir, exist_ok=True)
                self._write_js(browser_dir, "Form_Shared.js", pjs, prj_root, sync_state)
                
            for itm in a_data.get('items', []):
                # 1. Properties 
                for ev, code in itm['events'].items():
                    target_dir = rhino_dir if ev == 'action' or ev == 'UTF-8action' else browser_dir
                    os.makedirs(target_dir, exist_ok=True)
                    ev_name = 'action' if 'action' in ev.lower() else ev
                    self._write_js(target_dir, f"{itm['name']}_{ev_name}.js", code, prj_root, sync_state)
                
                # 2. FScriptLibrary
                if 'FScriptLibrary' in itm['type']:
                    os.makedirs(rhino_dir, exist_ok=True)
                    code = itm['events'].get('UTF-8action') or itm['events'].get('action') or ""
                    if code: self._write_js(rhino_dir, f"{itm['name']}.js", code, prj_root, sync_state)
                    
                # 3. flowScript
                if itm['flowScript']:
                    try:
                        root = ET.fromstring(itm['flowScript'])
                        for ev in root.findall(".//EventSet"):
                            ev_name = ev.get('name')
                            for meth in ev.findall(".//Method"):
                                m_name = meth.get('name')
                                decoded = base64.b64decode(meth.text).decode('utf-8')
                                os.makedirs(rhino_dir, exist_ok=True)
                                self._write_js(rhino_dir, f"{ev_name}_{m_name}.js", decoded, prj_root, sync_state)
                    except: pass
"""

pattern = re.compile(r'def push\(self.*?def _safe_path', re.DOTALL | re.MULTILINE)
new_code = pattern.sub(new_methods + "\\n    def _safe_path", code)

with open("dev-cli.py", "w") as f:
    f.write(new_code)
print("Updated dev-cli.py successfully.")
