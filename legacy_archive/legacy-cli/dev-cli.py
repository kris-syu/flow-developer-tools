import base64
import re
import hashlib
import json
import socket
import sys
import argparse
import os
import subprocess
import xml.etree.ElementTree as ET

# Import local spy templates
sys.path.append(os.path.join(os.getcwd(), "research", "pde", "pde-spy"))
try:
    import spy_templates
except ImportError:
    print("WARNING: spy_templates.py not found in research/pde/pde-spy/. Some features may fail.")

class AF_PDE_Client:
    def __init__(self, host="localhost", port=10001):
        self.host = host
        self.port = port
        self.verbose = True
        self.projects_dir = "projects"

    def log(self, msg):
        if self.verbose:
            sys.stdout.write(f"[*] {msg}\n")
            sys.stdout.flush()

    def _dump_yaml(self, data, stream, indent=0):
        prefix = "  " * indent
        if isinstance(data, dict):
            for k, v in data.items():
                if v is None: stream.write(f"{prefix}{k}: null\n")
                elif isinstance(v, (dict, list)):
                    stream.write(f"{prefix}{k}:\n")
                    self._dump_yaml(v, stream, indent + 1)
                else:
                    val = str(v).replace('"', '\\"')
                    stream.write(f"{prefix}{k}: \"{val}\"\n")
        elif isinstance(data, list):
            for itm in data:
                if itm is None: stream.write(f"{prefix}- null\n")
                elif isinstance(itm, (dict, list)):
                    stream.write(f"{prefix}- ")
                    if isinstance(itm, dict) and itm:
                        first_key = list(itm.keys())[0]
                        first_val = itm[first_key]
                        stream.write(f"{first_key}: ")
                        if isinstance(first_val, (dict, list)):
                            stream.write("\n")
                            self._dump_yaml(first_val, stream, indent + 2)
                        else:
                            val = str(first_val).replace('"', '\\"')
                            stream.write(f"\"{val}\"\n")
                        rem = {k: itm[k] for k in list(itm.keys())[1:]}
                        self._dump_yaml(rem, stream, indent + 1)
                    else:
                        stream.write("\n")
                        self._dump_yaml(itm, stream, indent + 1)
                else:
                    val = str(itm).replace('"', '\\"')
                    stream.write(f"{prefix}- \"{val}\"\n")

    def _get_prj_from_path(self, file_path):
        parts = os.path.normpath(file_path).split(os.sep)
        if self.projects_dir in parts:
            idx = parts.index(self.projects_dir)
            if idx + 1 < len(parts):
                return parts[idx + 1]
        return ""

    def send_command(self, cmd):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.settimeout(30.0) 
                s.connect((self.host, self.port))
                s.sendall((cmd + "\n").encode('utf-8'))
                full_data = b""
                while True:
                    data = s.recv(1024 * 1024)
                    if not data: break
                    full_data += data
                    if full_data.endswith(b"\n"): break
                return full_data.decode('utf-8').strip()
        except Exception as e:
            return f"CONNECTION ERROR: {str(e)}"

    def ping(self):
        return self.send_command("status")

    def sql_query(self, sql):
        js = spy_templates.SQL_QUERY_TEMPLATE.format(sql_cmd=sql.replace('"', '\\"')).strip()
        cmd = " ".join(line.strip() for line in js.splitlines() if line.strip())
        res = self.send_command(f"js {cmd}")
        if res.startswith("ERROR"): return res
        try: return json.loads(res)
        except: return res

    def push(self, file_path):
        file_path = os.path.abspath(file_path)
        if not os.path.exists(file_path): return f"ERROR: File {file_path} not found."
        
        prj_root = os.path.dirname(file_path)
        last_found = None
        while prj_root != '/':
            if os.path.exists(os.path.join(prj_root, '.sync_state.json')):
                last_found = prj_root
            prj_root = os.path.dirname(prj_root)
        if not last_found: return "ERROR: Project root (.sync_state.json) not found. Try pulling first."
        prj_root = last_found
        
        with open(os.path.join(prj_root, 'meta.yaml'), 'r') as f:
            meta = {l.split(':', 1)[0].strip(): l.split(':', 1)[1].strip().strip('"') for l in f if ':' in l}
        prj_name = meta.get('name')
        
        rel_path = os.path.relpath(file_path, prj_root)
        parts = rel_path.split(os.sep)
        filename = os.path.basename(file_path)
        with open(file_path, 'r', encoding='utf-8') as f: code = f.read()

        state_file = os.path.join(prj_root, '.sync_state.json')
        sync_state = json.load(open(state_file)) if os.path.exists(state_file) else {}
        mappings = sync_state.get('mappings', {})
        tasks = mappings.get(rel_path, [])
        
        if '流程關卡' in parts:
            node_name_dirty = parts[parts.index('流程關卡') + 1]
            node_name = node_name_dirty.split(']', 1)[1] if ']' in node_name_dirty else node_name_dirty
            prop_setter = f"set{filename.split('.')[0]}"
            node_id = ""
            node_meta_dir = os.path.join(prj_root, *parts[:parts.index('流程關卡')+2])
            node_meta = os.path.join(node_meta_dir, 'meta.yaml')
            if os.path.exists(node_meta):
                with open(node_meta, 'r') as mf:
                    for line in mf:
                        if line.startswith('id:'): node_id = line.split('id:')[1].strip()
            
            js_payload = spy_templates.PUSH_PROCESS_PROPERTY_TEMPLATE.format(
                node_id=node_id, prop_setter=prop_setter, js_code_literal=json.dumps(code), prj_name=prj_name
            ).strip()
            res = self.send_command(f"js {js_payload}")
            return f"\n✅ SUCCESS: Pushed Process Logic to {node_name}." if res == "SUCCESS" else f"\n❌ FAILED: {res}"

        if '表單' in parts or '應用程式' in parts:
            folder_key = '表單' if '表單' in parts else '應用程式'
            art_name = parts[parts.index(folder_key) + 1]
            env_dir = parts[-2]
            
            if not tasks:
                self.log(f"New file detected, applying Pattern Fallback...")
                name_base = filename.split('.')[0]
                if env_dir == 'browser':
                    if '_' in name_base:
                        itm, hook = name_base.split('_', 1)
                        if itm == 'Form': itm = 'Form'
                        tasks = [{"item": itm, "hook": hook, "type": "property"}]
                    elif name_base == "Form_Shared":
                        tasks = [{"item": "Form", "hook": "postJavaScript", "type": "property"}]
                elif env_dir == 'rhino':
                    if '_' in name_base:
                        pfx, hook = name_base.split('_', 1)
                        if pfx == 'Form': tasks = [{"item": "Form", "hook": hook, "type": "method"}]
                        else: tasks = [{"item": pfx, "hook": hook, "type": "method"}]
                    else:
                        is_comp = False
                        fields_p = os.path.join(prj_root, *parts[:parts.index(folder_key)+2], 'fields.yaml')
                        if os.path.exists(fields_p):
                            with open(fields_p, 'r') as ff:
                                if f'name: "{name_base}"' in ff.read(): is_comp = True
                        if is_comp:
                            tasks = [{"item": name_base, "hook": "actionPerformed", "type": "method"}, {"item": name_base, "hook": "action", "type": "property"}]
                        else:
                            tasks = [{"item": name_base, "hook": name_base, "type": "library"}]

            if not tasks: return f"ERROR: Could not resolve mapping for {rel_path}"
            for t in tasks: t['content'] = code
            js_payload = spy_templates.PUSH_SMART_ARTIFACT_SCRIPT_TEMPLATE.format(
                art_name=art_name, prj_name=prj_name, tasks_json=json.dumps(tasks)
            ).strip()
            res = self.send_command(f"js {js_payload.replace(os.linesep, ' ')}")
            if res == "SUCCESS":
                subprocess.run(["osascript", "-e", f'display notification "Pushed {filename} (Semantic)" with title "PDE Sync"'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return f"\n✅ SUCCESS: Semantic Push for '{filename}' ({len(tasks)} targets updated)."
            else:
                return f"\n❌ FAILED: {res}"
        return "ERROR: Unrecognized path structure for Semantic Push."

    def pull(self, prj_id_or_name):
        self.log(f"Resolving and fetching project '{prj_id_or_name}' (Semantic All-in-One)...")
        js_cmd = spy_templates.PULL_PROJECT_ALL_IN_ONE_TEMPLATE.format(prj_query=prj_id_or_name).strip()
        cmd_str = " ".join(line.strip() for line in js_cmd.splitlines() if line.strip())
        res_raw = self.send_command(f"js {cmd_str}")
        
        if res_raw.startswith("ERROR"): return res_raw
        try:
            all_data = json.loads(res_raw)
            if "error" in all_data: return f"ERROR: {all_data['error']}"
        except Exception as e:
            return f"ERROR: Failed to parse project data: {str(e)}\nResponse: {res_raw[:200]}"

        prj_info = all_data.get("info", {})
        prj_id = prj_info.get("id")
        prj_name = self._safe_path(prj_info.get("name"))
        prj_path = os.path.join(self.projects_dir, prj_name)
        os.makedirs(prj_path, exist_ok=True)

        self.log(f"Reconstructing '{prj_name}' (Semantic Unified Hierarchy)...")
        YAML_HEADER = "# [SYSTEM GENERATED] DO NOT EDIT THIS FILE DIRECTLY.\n"
        with open(os.path.join(prj_path, 'meta.yaml'), 'w', encoding='utf-8') as f:
            f.write(f"id: {prj_id}\nname: \"{prj_info.get('name')}\"\n")

        state_file = os.path.join(prj_path, '.sync_state.json')
        sync_state = {}

        node_map = {}
        for n in all_data.get("nodes", []):
            parent_id = n.get('parentID') or 'ROOT'
            if parent_id not in node_map: node_map[parent_id] = []
            node_map[parent_id].append(n)

        fap_art_ids = {f['artID']: f for f in all_data.get('faps', [])}

        def build_tree(parent_id, current_dir):
            if parent_id not in node_map: return
            for node in node_map[parent_id]:
                n_id, n_name, type_label, tbl = node['id'], node['name'], node['type'], node['table']
                # Multi-Root Semantic Routing
                if parent_id in [prj_id, 'FreqAp', 'ROOT']:
                    if tbl == 'Art_GenInf' or parent_id == 'FreqAp':
                        base, folder = os.path.join(prj_path, '表單' if n_id not in fap_art_ids else '應用程式'), self._safe_path(n_name)
                    else:
                        base, folder = os.path.join(prj_path, '流程關卡'), f"[{type_label}]{self._safe_path(n_name)}"
                    os.makedirs(base, exist_ok=True)
                else:
                    base, folder = current_dir, f"[{type_label}]{self._safe_path(n_name)}"
                
                node_dir = os.path.join(base, folder)
                os.makedirs(node_dir, exist_ok=True)
                with open(os.path.join(node_dir, 'meta.yaml'), 'w', encoding='utf-8') as f:
                    f.write(YAML_HEADER)
                    f.write(f"id: {n_id}\nname: \"{n_name}\"\ntype: {type_label}\n")
                    if n_id in fap_art_ids: f.write(f"fap_id: {fap_art_ids[n_id]['id']}\n")

                legacy_node = {"ProID": n_id, "ArtID": n_id, "_table": tbl}
                self._extract_scripts_v3(legacy_node, node_dir, prj_path, sync_state, all_data)
                build_tree(n_id, node_dir)

        build_tree(prj_id, prj_path)
        build_tree('FreqAp', prj_path)
        with open(state_file, 'w', encoding='utf-8') as f:
            json.dump(sync_state, f, indent=2, ensure_ascii=False)
            
        return f"✅ SUCCESS: Project '{prj_name}' pulled successfully (V4.1 Semantic All-in-One)."

    def _extract_scripts_v3(self, node, node_dir, prj_root, sync_state, scripts_res):
        n_id = node.get('ProID') or node.get('ArtID')
        type_l = node['_table']
        YAML_HEADER = "# [SYSTEM GENERATED] DO NOT EDIT THIS FILE DIRECTLY.\n"
        
        if type_l in ['Pro_GenInf', 'Iap_GenInf', 'Mfp_GenInf', 'Sign_GenInf', 'CreatePro_GenInf']:
            rhino_dir = os.path.join(node_dir, 'rhino')
            p_data = scripts_res['processes'].get(n_id, {})
            topology = {"node_id": n_id, "routes_outgoing": [], "routes_incoming": []}
            for link in scripts_res.get('topology', []):
                label = link.get('label') or "AUTO"
                if link['from'] == n_id: topology['routes_outgoing'].append({"to_node": link['to'], "trigger_state": label, "coj_id": link['coj']})
                if link['to'] == n_id: topology['routes_incoming'].append({"from_node": link['from'], "trigger_state": label})
            
            for k, v in p_data.items():
                if k not in ['name', 'artIDs']:
                    os.makedirs(rhino_dir, exist_ok=True)
                    self._write_js(rhino_dir, f"{k}.js", v, prj_root, sync_state)
            if topology['routes_incoming'] or topology['routes_outgoing']:
                with open(os.path.join(node_dir, 'topology.yaml'), 'w', encoding='utf-8') as f:
                    f.write(YAML_HEADER); self._dump_yaml(topology, f)
                    
        elif type_l == 'Art_GenInf':
            rhino_dir, browser_dir = os.path.join(node_dir, 'rhino'), os.path.join(node_dir, 'browser')
            a_data = scripts_res['forms'].get(n_id, {})
            if not a_data: return
            fields = [{"id": itm['id'], "name": itm['name'], "type": itm['type'], "component": itm['component']} for itm in a_data.get('items', [])]
            with open(os.path.join(node_dir, 'fields.yaml'), 'w', encoding='utf-8') as f:
                f.write(YAML_HEADER); self._dump_yaml(fields, f)
            if n_id not in {f['artID']: f for f in scripts_res.get('faps', [])}:
                states = a_data.get('states', [])
                if states:
                    with open(os.path.join(node_dir, 'states.yaml'), 'w', encoding='utf-8') as f:
                        f.write(YAML_HEADER); self._dump_yaml(states, f)
            if os.path.exists(os.path.join(node_dir, 'topology.yaml')): os.remove(os.path.join(node_dir, 'topology.yaml'))
            pjs = a_data.get('postJavaScript')
            if pjs:
                os.makedirs(browser_dir, exist_ok=True)
                self._write_js(browser_dir, "Form_Shared.js", pjs, prj_root, sync_state)
                
            BROWSER_EVENTS = ('onchange', 'onclick', 'onfocus', 'onkeypress', 'onmouseout', 'onmouseover', 'onload')
            if 'mappings' not in sync_state: sync_state['mappings'] = {}
            def add_mapping(rel_p, itm_n, hook_n, type_n, sub_hook=None):
                if rel_p not in sync_state['mappings']: sync_state['mappings'][rel_p] = []
                entry = {"item": itm_n, "hook": hook_n, "type": type_n}
                if sub_hook: entry["method"] = sub_hook
                if entry not in sync_state['mappings'][rel_p]: sync_state['mappings'][rel_p].append(entry)

            for itm in a_data.get('items', []):
                pfx = 'Form' if itm['name'] == 'FormLayerPane' else itm['name']
                def get_clean(n): return re.sub(r'^(FormLayerPane|Form)_', '', n)
                def destutter(v):
                    v = v.replace("FormLayerPane", "Form")
                    pts = v.split('_'); u = []
                    for p in pts:
                        if not u or u[-1] != p: u.append(p)
                    return "_".join(u)

                for ev, code in itm['events'].items():
                    low_ev = ev.lower()
                    is_browser = low_ev.startswith(BROWSER_EVENTS)
                    target_dir = browser_dir if is_browser else rhino_dir
                    f_name = f"{itm['name']}.js" if not is_browser else destutter(f"{pfx}_{get_clean(ev)}.js")
                    rel_p = os.path.relpath(os.path.join(target_dir, f_name), prj_root)
                    add_mapping(rel_p, itm['name'], ev, "property")
                    os.makedirs(target_dir, exist_ok=True); self._write_js(target_dir, f_name, code, prj_root, sync_state)

                if itm['flowScript']:
                    methods = re.findall(r'<Method[^>]*name="([^"]*)"[^>]*>(.*?)</Method>', itm['flowScript'], re.DOTALL)
                    for m_name, m_code in methods:
                        try: decoded = base64.b64decode(m_code.strip()).decode('utf-8')
                        except: decoded = m_code.strip()
                        is_browser = m_name.lower().startswith(BROWSER_EVENTS)
                        target = browser_dir if is_browser else rhino_dir
                        f_name = f"{itm['name']}.js" if not is_browser and m_name.lower() in ['action', 'actionperformed', 'performed'] else destutter(f"{pfx}_{get_clean(m_name)}.js")
                        rel_p = os.path.relpath(os.path.join(target, f_name), prj_root)
                        add_mapping(rel_p, itm['name'], m_name, "method")
                        os.makedirs(target, exist_ok=True); self._write_js(target, f_name, decoded, prj_root, sync_state)

                    event_sets = re.findall(r'<EventSet[^>]*name="([^"]*)"[^>]*>(.*?)</EventSet>', itm['flowScript'], re.DOTALL)
                    for ev_name, ev_content in event_sets:
                        is_br_ev = ev_name.lower().startswith(BROWSER_EVENTS)
                        m_matches = re.findall(r'<Method[^>]*name="([^"]*)"[^>]*>(.*?)</Method>', ev_content, re.DOTALL)
                        if m_matches:
                            for in_name, in_code in m_matches:
                                is_br_in = in_name.lower().startswith(BROWSER_EVENTS)
                                sub_target = browser_dir if (is_br_ev or is_br_in) else rhino_dir
                                try: decoded = base64.b64decode(in_code.strip()).decode('utf-8')
                                except: decoded = in_code.strip()
                                if not (is_br_ev or is_br_in) and (in_name.lower() in ['action', 'performed'] or ev_name.lower() in ['action', 'actionperformed']): f_name = f"{itm['name']}.js"
                                else:
                                    c_ev = get_clean(ev_name)
                                    c_in = get_clean(in_name).replace(c_ev, "").strip("_")
                                    f_name = destutter(f"{pfx}_{c_ev}_{c_in}.js" if c_in and c_in != c_ev else f"{pfx}_{c_ev}.js")
                                rel_p = os.path.relpath(os.path.join(sub_target, f_name), prj_root)
                                add_mapping(rel_p, itm['name'], ev_name, "eventset_method", in_name)
                                os.makedirs(sub_target, exist_ok=True); self._write_js(sub_target, f_name, decoded, prj_root, sync_state)
                        else:
                            target = browser_dir if is_br_ev else rhino_dir
                            f_name = destutter(f"{pfx}_{get_clean(ev_name)}.js")
                            rel_p = os.path.relpath(os.path.join(target, f_name), prj_root)
                            add_mapping(rel_p, itm['name'], ev_name, "method")
                            os.makedirs(target, exist_ok=True); self._write_js(target, f_name, ev_content.strip(), prj_root, sync_state)

    def _write_js(self, dir_path, filename, content, prj_root, sync_state):
        path = os.path.join(dir_path, filename); rel_path = os.path.relpath(path, prj_root)
        new_hash = hashlib.md5(content.encode('utf-8')).hexdigest()
        if os.path.exists(path):
            with open(path, 'r', encoding='utf-8') as f:
                if hashlib.md5(f.read().encode('utf-8')).hexdigest() != sync_state.get(rel_path):
                    self.log(f"Conflict at {rel_path}, skipping."); return
        with open(path, 'w', encoding='utf-8') as f: f.write(content)
        sync_state[rel_path] = new_hash

    def _safe_path(self, name): return re.sub(r'[\\/:\*\?"<>|]', '_', name)

    def print_table(self, rows):
        if not rows or not isinstance(rows, list): return
        keys = rows[0].keys(); widths = {k: len(k) for k in keys}
        for r in rows:
            for k in keys: widths[k] = max(widths[k], len(str(r[k] or "")))
        header = " | ".join(k.ljust(widths[k]) for k in keys); sys.stdout.write(header + "\n" + "-" * len(header) + "\n")
        for r in rows: sys.stdout.write(" | ".join(str(r[k] or "").ljust(widths[k]) for k in keys) + "\n")

    def export(self, prj_name, out_path):
        raw_js = spy_templates.EXPORT_TEMPLATE.format(prj_name=prj_name, out_path=out_path).strip()
        minified_js = " ".join(line.strip() for line in raw_js.splitlines() if line.strip())
        return self.send_command(f"js {minified_js}")

def main():
    parser = argparse.ArgumentParser(description="Agentflow PDE Developer CLI (v41.0)")
    subparsers = parser.add_subparsers(dest="command", help="Commands")
    p_ping = subparsers.add_parser("ping", help="Check PDE bridge connection")
    p_ping.set_defaults(func=lambda args: print(AF_PDE_Client().ping()))
    p_push = subparsers.add_parser("push", help="Sync local file to PDE artifact (Semantic)")
    p_push.add_argument("file", help="Local JS file path")
    p_push.set_defaults(func=lambda args: print(AF_PDE_Client().push(args.file)))
    p_pull = subparsers.add_parser("pull", help="Pull project from DB to local (Semantic)")
    p_pull.add_argument("--prj", required=True, help="Project name or ID")
    p_pull.set_defaults(func=lambda args: print(AF_PDE_Client().pull(args.prj)))
    p_export = subparsers.add_parser("export", help="Export project to .prj file")
    p_export.add_argument("--prj", required=True, help="Project name")
    p_export.add_argument("--out", required=True, help="Output path")
    p_export.set_defaults(func=lambda args: print(AF_PDE_Client().export(args.prj, args.out)))
    p_db = subparsers.add_parser("db", help="Inspect database state via RMI Bridge")
    db_subs = p_db.add_subparsers(dest="db_command")
    p_query = db_subs.add_parser("query", help="Run SQL via RMI Bridge")
    p_query.add_argument("sql", help="SQL command")
    p_query.add_argument("--format", choices=['table', 'json'], default='table')
    def handle_db(args):
        client = AF_PDE_Client()
        if args.db_command == "query":
            res = client.sql_query(args.sql)
            if isinstance(res, list):
                if args.format == 'table': client.print_table(res)
                else: print(json.dumps(res, indent=2))
            else: print(res)
        else: p_db.print_help()
    p_db.set_defaults(func=handle_db)
    p_raw = subparsers.add_parser("raw", help="Send raw command to PDE bridge")
    p_raw.add_argument("cmd", help="Raw command string")
    p_raw.set_defaults(func=lambda args: print(AF_PDE_Client().send_command(args.cmd)))
    args = parser.parse_args()
    if hasattr(args, "func"): args.func(args)
    else: parser.print_help()

if __name__ == "__main__":
    main()
