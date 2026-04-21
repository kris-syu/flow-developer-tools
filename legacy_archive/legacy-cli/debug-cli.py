#!/usr/bin/env python3
import os
import sys
import argparse
import subprocess
import json
import socket
import urllib.request
import urllib.parse
import http.cookiejar
import time

# Agentflow Runtime & Debug CLI (macOS Only)
# Version: 26.0 (Direct SQL & Deep Org Tracing)

class SQLManager:
    """Manages direct SQL Server connections via pymssql with dual-mode capability."""
    def __init__(self):
        self.host = "127.0.0.1:1433"
        self.user = "sa"
        self.password = "Passw0rd!"
        self.database = "Agentflow40"
        self._conn = None

    def get_conn(self):
        if self._conn: return self._conn
        try:
            import pymssql
            self._conn = pymssql.connect(
                server=self.host,
                user=self.user,
                password=self.password,
                database=self.database,
                timeout=5,
                login_timeout=5,
                autocommit=True
            )
            return self._conn
        except ImportError:
            print("❌ [DRIVER MISSING] 'pymssql' is required for direct SQL. Please wait for the build to finish or run via 'uv run'.")
            return None
        except Exception as e:
            print(f"❌ [DB ERROR] Connection failed: {str(e)}")
            return None

    def query(self, sql, as_dict=True):
        """Executes SQL with automatic fallback to WFCI bridge if native driver is missing."""
        conn = self.get_conn()
        if conn:
            try:
                cursor = conn.cursor(as_dict=as_dict)
                cursor.execute(sql)
                return cursor.fetchall()
            except Exception as e:
                print(f"❌ [DB ERROR] {str(e)}")
        
        # --- Fallback: Ultra-Stable Pure Java Bridge ---
        # v26.2: Routing via sql_bridge.jsp (Bypasses Rhino)
        print(f"☁️  [Bridge] Native driver unavailable. Routing via Java SQL Bridge...")
        base_url = "http://localhost:8080/WebAgenda/sql_bridge.jsp"
        proxy_handler = urllib.request.ProxyHandler({})
        opener = urllib.request.build_opener(proxy_handler)
        
        try:
            data = urllib.parse.urlencode({"sql": sql}).encode('utf-8')
            req = urllib.request.Request(base_url, data=data, method='POST')
            resp = opener.open(req)
            res_data = json.loads(resp.read().decode('utf-8'))
            
            if res_data.get("status") == "success":
                raw_res = res_data.get("result", "")
                if not raw_res or raw_res == "null": return []
                return [{"result": raw_res}]
            else:
                print(f"❌ [BRIDGE ERROR] {res_data.get('message')}")
        except Exception as e:
            print(f"❌ [COMMUNICATION ERROR] Bridge failed: {str(e)}")
        return None

def format_yaml(data):
    """Simple YAML-like output for CLI readability."""
    if not data: return "   (Empty Result)"
    if isinstance(data, list):
        res = ""
        for item in data:
            res += " - " + format_yaml(item).lstrip() + "\n"
        return res
    elif isinstance(data, dict):
        return "\n".join([f"   {k}: {v}" for k, v in data.items()])
    return str(data)

class RMIClient:
    def __init__(self, host="localhost", port=10001):
        self.host = host
        self.port = port

    def send_command(self, cmd):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
                s.settimeout(5)
                s.connect((self.host, self.port))
                s.sendall((cmd + "\n").encode('utf-8'))
                data = s.recv(65536)
                return data.decode('utf-8')
        except Exception as e:
            return f"CONNECTION ERROR: {str(e)}"

def clear_pde_cache():
    print("🚀 [PDE] Clearing memory cache via RMI Bridge...")
    client = RMIClient()
    res = client.send_command("status")
    print(f"   - Status: {res}")

def clear_pase_cache():
    """Signals the PASE Server to clear its internal cache."""
    print("🚀 [PASE Server] Signaling Server-side cache clear via Spy Bridge...")
    base_url = "http://localhost:8080/WebAgenda/spy.jsp"
    proxy_handler = urllib.request.ProxyHandler({})
    opener = urllib.request.build_opener(proxy_handler)
    try:
        url = f"{base_url}?action=clear-server"
        resp = opener.open(url)
        data = json.loads(resp.read().decode('utf-8'))
        if data.get("status") == "success":
            print(f"   - SUCCESS: {data.get('message')}")
        else:
            print(f"   - ERROR: {data.get('message')}")
    except Exception as e:
        print(f"   - FAILED: PASE server clear error: {str(e)}")

def clear_tomcat_cache(target="all"):
    """
    Clears Web-side (Tomcat) caches via the Spy Bridge.
    target can be 'org', 'form', or 'all'.
    """
    print(f"🚀 [Web-side] Triggering local WebAgenda cache clear...")
    base_url = "http://localhost:8080/WebAgenda/spy.jsp"
    
    proxy_handler = urllib.request.ProxyHandler({})
    opener = urllib.request.build_opener(proxy_handler)
    
    target_map = {
        "org": "clear-web-org",
        "form": "clear-web-form"
    }
    
    actions = []
    if target == "all":
        actions = list(target_map.values())
    elif target in target_map:
        actions = [target_map[target]]
        
    for action in actions:
        try:
            url = f"{base_url}?action={action}"
            print(f"   - Requesting: {action}...")
            resp = opener.open(url)
            data = json.loads(resp.read().decode('utf-8'))
            if data.get("status") == "success":
                print(f"   - SUCCESS: {data.get('message')}")
            else:
                print(f"   - ERROR: {data.get('message')}")
        except Exception as e:
            print(f"   - FAILED: {action} error: {str(e)}")

DEBUG_SESSION_JSP = """<%@ page contentType="text/html;charset=UTF-8" language="java" %>
<%@ page import="java.util.*" %>
<html>
<head><title>Agentflow Session Inspector</title></head>
<body>
    <h2>Live Session Attributes</h2>
    <table border="1">
        <tr><th>Key</th><th>Class</th><th>Value (String Representation)</th></tr>
        <%
            Enumeration<String> names = session.getAttributeNames();
            while (names.hasMoreElements()) {
                String name = names.nextElement();
                Object value = session.getAttribute(name);
                String className = (value != null) ? value.getClass().getName() : "null";
                String valStr = (value != null) ? value.toString() : "null";
        %>
        <tr>
            <td><%= name %></td>
            <td><%= className %></td>
            <td><div style="max-height:100px; overflow:auto;"><%= valStr %></div></td>
        </tr>
        <% } %>
    </table>
</body>
</html>
"""

def deploy_debug_session():
    """Deploy the session inspector to Tomcat."""
    target_path = "/Users/kristian/Sites/tomcat-9.0.100/webapps/WebAgenda/debug_session.jsp"
    print(f"🚀 Deploying Session Inspector to {target_path}...")
    try:
        with open(target_path, "w", encoding="utf-8") as f:
            f.write(DEBUG_SESSION_JSP)
        print("✅ Ready at http://localhost:8080/WebAgenda/debug_session.jsp")
    except Exception as e:
        print(f"⚠️ Failed to deploy inspector: {e}")



def generate_encrypted_sso_key(login_name, action):
    """Generates an encrypted SSO key using the native SecurityURL.encode method (v16.0)."""
    # v16.0: Critical Fix for 500 Error
    # Adding LOGIN_FROM_MAIL=true tells the system this is a mail-style landing, 
    # ensuring eformAction initializes the session context correctly.
    params = f"loginName={login_name}&checkpass=false&LOGIN_FROM_MAIL=true&action={action}"
    
    js_script = f"""
    (function() {{
        try {{
            return Packages.com.flowring.util.common.SecurityURL.encode('{params}');
        }} catch(e) {{
            return 'ERROR: ' + e.toString();
        }}
    }})();
    """
    res = run_eval(js_script)
    if res.get("status") == "success":
        result = res.get("result", "")
        if "ERROR" in result:
            print(f"⚠️ Encryption failed: {result}")
            return None
        return result
    return None

def launch_browser_with_sso(url, user_id=None, role_id=None, task_id=None, login_name=None):
    """Opens a URL using the official Encrypted SingleSignon.do entry point (v14.1)."""
    if login_name:
        # v14.1: The Absolute Golden Path - Encrypted Official SSO
        # Extract relative path from absolute URL for the SSO action parameter
        # v14.2: User identified action needs a leading slash
        action_path = "/" + (url.split("/WebAgenda/")[1] if "/WebAgenda/" in url else url)
        
        print(f"🚀 Generating encrypted SSO token for {login_name}...")
        key = generate_encrypted_sso_key(login_name, action_path)
        if key:
            # Native Encrypted SSO: SingleSignon.do?key=...
            sso_url = f"http://localhost:8080/WebAgenda/SingleSignon.do?key={key}"
            print(f"🔗 Launching via Official Encrypted SSO (Key: {key[:10]}...)...")
            sys.stdout.flush()
            subprocess.run(["open", sso_url])
            return

    # Fallback/Generic opening
    print(f"🔗 Opening directly: {url}")
    sys.stdout.flush()
    subprocess.run(["open", url])

def run_eval(script):
    """Sends a script to Spy Bridge and returns the raw response object.
    v0.5.0: Minimalist version for maximum compatibility.
    """
    base_url = "http://localhost:8080/WebAgenda/spy.jsp"
    proxy_handler = urllib.request.ProxyHandler({})
    opener = urllib.request.build_opener(proxy_handler)
    
    data = urllib.parse.urlencode({"action": "eval", "script": script}).encode('utf-8')
    req = urllib.request.Request(base_url, data=data, method='POST')
    try:
        resp = opener.open(req)
        return json.loads(resp.read().decode('utf-8'))
    except Exception as e:
        return {"status": "error", "message": str(e)}

def resolve_and_validate(user, role, target_id=None, target_type=None):
    """Performs validation and handles automated Identity Discovery if user is missing."""
    print(f"🔍 [Pre-flight] Validating identity...")
    
    # v8: Final Robust Zero-Config Discovery logic
    raw_script = r"""
    var userID = "__USER__";
    var roleID = "__ROLE__";
    var targetID = "__TARGET__";
    var targetType = "__TYPE__";
    var mem = null;
    
    var res_valid = true;
    var res_error = "";
    var res_user = userID;
    var res_role = roleID;
    var res_login_name = "";
    var res_resolved = false;
    var res_target_id = targetID;
    var res_art_id = "";
    var res_handler = "";

    // Default handlers (v11.3 correction)
    if (res_handler == "") {
        if (targetType == "task") res_handler = "eform.do";
        else if (targetType == "process") res_handler = "APEform.do";
        else res_handler = "eform.do";
    }

    if (userID == "" && targetType == "task" && targetID != "") {
        var rootTask = wfci.getTask(targetID);
        if (rootTask) {
            var subTasks = wfci.getTaskOfRootTask(targetID);
            var latestTask = null;
            for (var i=0; i<subTasks.size(); i++) {
                var t = subTasks.get(i);
                var state = ("" + t.getTaskState()).toLowerCase();
                if (state == "running" || state == "initial") {
                    if (!latestTask || t.getStartTime() > latestTask.getStartTime()) {
                        latestTask = t;
                    }
                }
            }
            if (latestTask) {
                res_user = latestTask.getMemberID();
                res_role = latestTask.getRoleID();
                res_target_id = latestTask.getID();
                res_resolved = true;
                userID = res_user;
                roleID = res_role;
            } else {
                res_valid = false;
                res_error = "Identity Discovery: No active tasks found for RootTask '" + targetID + "'.";
            }
        } else {
            res_valid = false;
            res_error = "Identity Discovery: RootTask '" + targetID + "' not found.";
        }
    }

    if (res_valid) {
        mem = wfci.getMember(userID);
        if (!mem && userID != "") {
            res_valid = false;
            res_error = "User '" + userID + "' not found in Agentflow.";
        } else if (userID == "") {
            res_valid = false;
            res_error = "User identity context is missing and could not be discovered.";
        } else {
            res_login_name = mem.getLoginID();
        }
    }

    if (res_valid) {
        var targetNode = (targetID != "") ? wfci.getPASEFreqAp(targetID) : null;
        if (targetNode) res_art_id = targetNode.getArtID();

        if (res_role == "") {
             var res_best_role = "";
             if (targetNode) {
                var permitted = wfci.getMfpAndArtOfMember(userID);
                for (var i=0; i<permitted.size(); i++) {
                    if (permitted.get(i).getID() == targetID) { res_best_role = permitted.get(i).getRoleID(); break; }
                }
             }
             if (res_best_role != "") { res_role = res_best_role; res_resolved = true; }
             else if (targetNode && targetNode.getRoleID() != "") { res_role = targetNode.getRoleID(); res_resolved = true; }
             else { res_role = mem.getMainRoleID(); res_resolved = true; }
        }

        if (("" + res_art_id).indexOf("ART") == 0) { res_handler = "apeform.do"; }

        var rolesStr = wfci.getPrjRolIDMapWithMemID(userID).toString();
        var mainRole = mem.getMainRoleID();
        // Relaxed check: if discovered from task, we trust the task assignment
        if (!res_resolved && rolesStr.indexOf(res_role) == -1 && mainRole != res_role) {
            res_valid = false;
            res_error = "Role '" + res_role + "' does not belong to user '" + userID + "'.";
        }
    }

    var final_str = '{ "valid": ' + (res_valid ? 'true' : 'false') + 
    ', "error": "' + String(res_error).replace(/"/g, '\\"') + '"' +
    ', "user": "' + (""+res_user) + '"' +
    ', "role": "' + (""+res_role) + '"' +
    ', "login_name": "' + (""+res_login_name) + '"' +
    ', "resolved": ' + (res_resolved ? 'true' : 'false') + 
    ', "target_id": "' + (""+res_target_id) + '"' +
    ', "art_id": "' + (""+res_art_id) + '"' +
    ', "handler": "' + (""+res_handler) + '" }';

    java.util.Base64.getEncoder().encodeToString(new java.lang.String(final_str).getBytes("UTF-8"));
    """
    script = raw_script.replace("__USER__", user or "").replace("__ROLE__", role or "").replace("__TARGET__", target_id or "").replace("__TYPE__", target_type or "")
    
    res = run_eval(script)
    if res.get("status") == "success":
        import base64
        try:
            raw_b64 = res.get("result")
            raw_result = base64.b64decode(raw_b64).decode('utf-8')
            # print(f"DEBUG RAW DISCOVERY: {raw_result}")
            data = json.loads(raw_result)
        except Exception as err:
            print(f"❌ [COMMUNICATION ERROR] Failed to decode discovery payload: {str(err)}")
            print(f"Raw data from bridge: {res.get('result')}")
            sys.exit(1)
            
        if not data["valid"]:
            # Check for error in payload if we re-add it, or just generic error
            print(f"❌ [VALIDATION FAILED] Access denied or identity not found.")
            sys.exit(1)
        if data["resolved"]:
            print(f"💡 [Discovery] Identified context for '{data['target_id']}': User={data['user']}, Role={data['role']}")
        return data
    else:
        print(f"⚠️ [Warning] Discovery unavailable: {res.get('message')}. Proceeding with raw values...")
        # v11.3: Pivot to eform.do as the standard portal task handler
        return {"user": user, "role": role, "target_id": target_id, "handler": "eform.do"}

def open_web_url(target_type, action, target_id, user=None, role=None):
    web_base = "http://localhost:8080/WebAgenda"
    
    # v8: Support automated Identity Discovery
    data = resolve_and_validate(user, role, target_id, target_type)
    final_user = data["user"]
    final_role = data["role"]
    final_target = data["target_id"]
    handler = data["handler"]
    art_id = data["art_id"]

    url = f"{web_base}/{handler}"
    params = []

    if target_type == "config":
        url = f"{web_base}/config.do"
    elif handler == "apeform.do" or handler == "APEform.do":
        params.append(f"freqAPID={final_target}")
        params.append(f"artID={art_id}")
    elif handler == "eform.do":
        # v14.1: User corrected: it's taskID, not tskID
        params.append(f"taskID={final_target}")
    else:
        # Generic/Legacy handler logic
        if target_type == "process" and action == "new":
            params.append("action=create")
            params.append(f"freqapid={final_target}")
        elif target_type == "task":
            params.append("action=open")
            params.append(f"taskid={final_target}")
        elif action == "open":
            params.append("action=open")
            if target_type == "form": params.append(f"artid={final_target}")
            elif target_type == "process": params.append(f"caseid={final_target}")

    params.append(f"userID={final_user}")
    params.append(f"roleID={final_role}")
    
    full_url = f"{url}?{'&'.join(params)}"
    
    print(f"🔗 Generated URL: {full_url}")
    # Launch browser with SSO (v13.0: Official Bypass)
    launch_browser_with_sso(full_url, user_id=final_user, role_id=final_role, task_id=final_target, login_name=data.get("login_name"))

def handle_org(args):
    """Phase 3: Deep Organizational Inspection (Direct SQL Integrated)"""
    db = SQLManager()
    
    if args.sub == "sql":
        print(f"🚀 [Direct SQL] Executing query on '{db.database}'...")
        rows = db.query(args.query)
        if rows:
            print(f"✅ Found {len(rows)} matching rows:")
            print(format_yaml(rows))
        return

    if args.sub == "up":
        print(f"🚀 [Org Tracing] Recursive Manager Chain for '{args.query}':")
        current_id = args.query
        chain = []
        visited = set()
        
        while current_id and current_id not in visited:
            visited.add(current_id)
            # v26.4: Calibrated to verified physical schema: Mem_GenInf (MemID, UserName)
            sql = f"SELECT MemID, UserName as MemberName, JobLevel, Synopsis FROM Mem_GenInf WHERE MemID = '{current_id}'"
            details = db.query(sql)
            if not details: break
            
            member = details[0]
            # 2. Get Next Manager via WFCI Bridge (Business Logic)
            # v26.5: Explicit string conversion to avoid NativeJavaObject
            script = f"(wfci.getNextManagerByID('{current_id}') || '') + ''"
            res = run_eval(script)
            manager_id = res.get("result") if res.get("status") == "success" else None
            
            # Filter out empty or self-referential IDs
            if not manager_id or manager_id == "null" or manager_id == "":
                manager_id = None
            
            member["ManagerID"] = manager_id if manager_id else "(TOP/ROOT)"
            chain.append(member)
            
            if not manager_id or manager_id == current_id: break
            current_id = manager_id
            
        print(format_yaml(chain))
        return

    # User/Dept/Role Lookup with Fuzzy Matching
    # (Updated with calibrated physical names)
    table_map = {"user": "Mem_GenInf", "dept": "PASEDept", "role": "AP_ROLE"}
    id_col_map = {"user": "MemID", "dept": "DepID", "role": "RoleID"}
    name_col_map = {"user": "UserName", "dept": "DepName", "role": "RoleName"}
    
    table = table_map[args.sub]
    id_col = id_col_map[args.sub]
    name_col = name_col_map[args.sub]
    
    print(f"🔍 [Org Lookup] Searching {args.sub} for '{args.query}'...")
    sql = f"SELECT {id_col}, {name_col} FROM {table} WHERE {id_col} = '{args.query}' OR {name_col} LIKE '%{args.query}%'"
    results = db.query(sql)
    if results:
        print(format_yaml(results))
    else:
        print(f"   - No direct results for '{args.query}'.")

def handle_inspect(args):
    """Phase 4: Kernel Logic Extraction & Node Inspection"""
    if not args.query:
        print("❌ Usage: debug-cli.py inspect <FlowName> [NodeName]")
        return

    query = args.query
    node_query = args.node if hasattr(args, 'node') else None
    
    print(f"🔍 Searching for logic in process: '{query}'...")
    
    # Fuzzy match process directory
    matches = []
    for root, dirs, files in os.walk("projects"):
        for d in dirs:
            if query in d and "[Flow]" in d:
                matches.append(os.path.join(root, d))
    
    if not matches:
        print(f"❌ No matching process found for '{query}'")
        return

    if len(matches) > 1:
        print(f"⚠️  Found multiple matches, using the first one: {matches[0]}")
    
    flow_path = matches[0]
    
    if not node_query:
        # Just list nodes if no specific node requested
        print(f"📂 Available nodes in '{os.path.basename(flow_path)}':")
        nodes = [d for d in os.listdir(flow_path) if os.path.isdir(os.path.join(flow_path, d))]
        for n in sorted(nodes):
            print(f"  - {n}")
        return

    # Inspect specific node
    print(f"🎯 Inspecting node: '{node_query}' in '{os.path.basename(flow_path)}'...")
    node_path = None
    for d in os.listdir(flow_path):
        if node_query in d:
            node_path = os.path.join(flow_path, d)
            break
            
    if not node_path:
        print(f"❌ Node '{node_query}' not found in process directory.")
        return

    # List and display scripts
    scripts = [f for f in os.listdir(node_path) if f.endswith(".js")]
    if not scripts:
        print("📭 No scripts found for this node.")
        return

    for s in sorted(scripts):
        full_path = os.path.join(node_path, s)
        print(f"\n--- 📄 {s} ({full_path}) ---")
        try:
            with open(full_path, 'r', encoding='utf-8') as f:
                content = f.read()
                print(content)
        except Exception as e:
            print(f"❌ Error reading script: {str(e)}")

def handle_test(args):
    """Phase 4: Atomic Verification & Unit Testing with Mock Support"""
    if not os.path.exists(args.file):
        print(f"❌ Script file not found: {args.file}")
        return

    print(f"🧪 Preparing test bench for: {os.path.basename(args.file)}...")
    try:
        with open(args.file, 'r', encoding='utf-8') as f:
            source_code = f.read()
    except Exception as e:
        print(f"❌ Error reading file: {str(e)}")
        return

    # Prepare Mock Arguments
    mock_data = args.args if args.args else "{}"
    target_func = args.func if args.func else "null"

    # Prepare Source Code (v27.7: Use Base64 to ensure absolute safety)
    import base64
    b64_source = base64.b64encode(source_code.encode('utf-8')).decode('utf-8')
    
    # --- High-Fidelity Mock Wrapper (Ultra-Stable v28.0) ---
    # v28.0: NO SINGLE-LINE COMMENTS and NO NEWLINES to ensure flattening safety
    wrapper_template = """
    (function() {{
        var dataMap = new java.util.HashMap();
        var rawArgs = {mock_data};
        for (var key in rawArgs) {{ dataMap.put(key, rawArgs[key]); }}

        var CONTEXT = {{
            addInfoLog: function(s) {{ java.lang.System.out.println("[TEST-INFO] " + s); }},
            addErrLog: function(s) {{ java.lang.System.err.println("[TEST-ERR] " + s); }},
            addWarningLog: function(s) {{ java.lang.System.out.println("[TEST-WARN] " + s); }}
        }};
        
        var Server = {{
            addInfoLog: function(s) {{ CONTEXT.addInfoLog(s); }},
            addErrLog: function(s) {{ CONTEXT.addErrLog(s); }},
            addDebugLog: function(s) {{ java.lang.System.out.println("[TEST-DEBUG] " + s); }},
            addWarningLog: function(s) {{ CONTEXT.addWarningLog(s); }},
            getMember: function(id) {{ return {{ isResign: function() {{ return false; }}, isDeniedLogin: function() {{ return false; }} }}; }}
        }};

        var getLogPrefix = function() {{ return "[MOCK-LOG] "; }};
        var MyTask = {{ getInstanceID: function() {{ return "TASK-MOCK-001"; }} }};

        /* 3. Decode and Eval Base64 Source */
        var b64Str = "{b64_source}";
        var decoded = "";
        try {{
            decoded = new java.lang.String(java.util.Base64.getDecoder().decode(b64Str), "UTF-8");
        }} catch (e) {{
            try {{
                decoded = new java.lang.String(new Packages.sun.misc.BASE64Decoder().decodeBuffer(b64Str), "UTF-8");
            }} catch (e2) {{
                throw new Error("Base64 decoding failed: " + e2.toString());
            }}
        }}
        eval(decoded);

        /* 4. Execution Logic */
        try {{
            if ("{target_func}" !== "null" && typeof this["{target_func}"] === "function") {{
                return "STATUS: SUCCESS\\nRESULT: " + this["{target_func}"](dataMap) + "\\nDATAMAP: " + dataMap.toString();
            }} else {{
                 return "STATUS: SUCCESS\\nRESULT: Script executed successfully (global).\\nDATAMAP: " + dataMap.toString();
            }}
        }} catch (e) {{
            return "STATUS: FAILED\\nERROR: " + e.toString();
        }}
    }})();
    """
    # Compact the wrapper: Flatten to avoid newline issues in some RMI/Bridge transports
    wrapper = wrapper_template.format(
        mock_data=mock_data, 
        b64_source=b64_source, 
        target_func=target_func
    ).replace('\n', ' ')

    print(f"🚀 Running atomic test on Tomcat via Spy Bridge...")
    res = run_eval(wrapper)
    if res.get("status") == "success":
        print("\n--- 🏁 TEST RESULTS ---")
        print(res.get("result"))
    else:
        print(f"❌ [TEST FAILED] {res.get('message')}")

def handle_launch(args):
    """Headless instance creation via WFCI Bridge with optional browser open."""
    # v15.0: Integrated Launch & Open
    data = resolve_and_validate(args.user or "administrator", None, args.id, "process")
    user = data["user"]
    login_name = data["login_name"]
    target_id = data["target_id"]
    
    print(f"🚀 [Launch] Requesting instance creation for '{target_id}' as '{user}'...")
    
    # Rhino Script using WFCI for external process/form launch
    # Includes integrated task discovery for v15.0 '--open' support
    script = f"""
    (function() {{
        var target = "{target_id}";
        var user = "{user}";
        var args = new java.util.HashMap();
        if (target.indexOf("FAP") == 0) {{
            var fap = wfci.getPASEFreqAp(target);
            if (fap) target = fap.getArtID();
        }}
        
        var case_id = "";
        if (target.indexOf("ART") == 0) {{
            // Launch as Artifact (Form)
            var artIns = wfci.createFreqArtInstance(target);
            case_id = artIns ? artIns.getID() : "";
        }} else {{
            // Launch as Process (PRO)
            case_id = wfci.createProcess(user, target, args, false);
        }}
        
        // v25.0 (ROOT CAUSE FIX):
        // Root cause confirmed via reflection:
        // 1. getTaskOfRootTask returns [rootTask, childTask]. rootTask.getArtInstance()=NULL, childTask has ArtInstance.
        // 2. getTaskOfMember requires MEMC_prefixed ID, not raw ID.
        // Solution: walk getTaskOfRootTask, skip the root, use the first child.
        // Use Java .equals() NOT JS == for string comparison.
        var task_id = "";
        var final_root_id = case_id;
        
        if (final_root_id) {{
            for (var retry=0; retry<10; retry++) {{
                var rootTasks = wfci.getTaskOfRootTask(final_root_id);
                if (rootTasks && rootTasks.size() > 0) {{
                    for (var i=0; i<rootTasks.size(); i++) {{
                        var t = rootTasks.get(i);
                        var tid = t.getID();
                        // Skip the root task itself using Java .equals()
                        if (!tid.equals(final_root_id)) {{
                            // Verify this task actually has an ArtInstance
                            var afTask = wfci.getAFTask(tid);
                            if (afTask && afTask.getArtInstance() != null) {{
                                task_id = tid;
                                break;
                            }}
                        }}
                    }}
                    if (task_id) break;
                }}
                java.lang.Thread.sleep(500);
            }}
            
            if (!task_id) task_id = final_root_id; // Absolute fallback
        }}

        return case_id + "|" + task_id;
    }})();
    """
    
    try:
        res_data = run_eval(script)
        if res_data.get("status") == "success":
            result = res_data.get("result", "")
            if not result or "|" not in result:
                print(f"   - FAILED: Unexpected result format: {result}")
                return

            case_id, task_id = result.split("|")
            print(f"   - SUCCESS: Created Instance ID: {case_id}")
            
            if args.open:
                if task_id:
                    # Leverage v14.x SSO logic to open the browser
                    target_url = f"http://localhost:8080/WebAgenda/eform.do?taskID={task_id}"
                    print(f"💡 [Integrated] Automated TakeTask and Opening Form: {task_id}")
                    launch_browser_with_sso(target_url, user_id=user, login_name=login_name)
                else:
                    print("⚠️ Could not discover initial task for redirection.")
            return case_id
        else:
            print(f"   - ERROR: {res_data.get('message')}")
    except Exception as e:
        print(f"   - FAILED: Launch error: {str(e)}")

def handle_eval(script):
    print("🚀 [Tomcat] Evaluating remote script via Spy Bridge...")
    base_url = "http://localhost:8080/WebAgenda/spy.jsp"
    
    proxy_handler = urllib.request.ProxyHandler({})
    opener = urllib.request.build_opener(proxy_handler)
    
    try:
        res_data = run_eval(script)
        if res_data.get("status") == "success":
            print(f"   - RESULT: {res_data.get('result')}")
        else:
            print(f"   - ERROR: {res_data.get('message')}")
    except Exception as e:
        print(f"   - FAILED: Eval error: {str(e)}")

def main():
    parser = argparse.ArgumentParser(description="Agentflow Runtime & Debug CLI")
    subparsers = parser.add_subparsers(dest="command", help="Commands")

    # eval
    eval_parser = subparsers.add_parser("eval", help="Execute Rhino script")
    eval_parser.add_argument("script")

    # cache
    cache_parser = subparsers.add_parser("cache", help="Manage caches")
    cache_subparsers = cache_parser.add_subparsers(dest="cache_command")
    cache_clear_parser = cache_subparsers.add_parser("clear")
    cache_clear_parser.add_argument("target")

    # url
    url_parser = subparsers.add_parser("url", help="Generate/Open URLs")
    url_subparsers = url_parser.add_subparsers(dest="url_command")
    new_parser = url_subparsers.add_parser("new")
    new_parser.add_argument("type", choices=["form", "process"])
    new_parser.add_argument("id")
    new_parser.add_argument("--user"); new_parser.add_argument("--role")
    
    open_parser = url_subparsers.add_parser("open")
    open_parser.add_argument("type", choices=["form", "process", "task", "config"])
    open_parser.add_argument("id", nargs='?'); open_parser.add_argument("--user"); open_parser.add_argument("--role")

    # launch
    launch_parser = subparsers.add_parser("launch", help="Headless creation")
    launch_parser.add_argument("id"); launch_parser.add_argument("--user"); launch_parser.add_argument("--open", action="store_true")

    # org
    org_parser = subparsers.add_parser("org", help="Deep Organizational Inspection")
    org_parser.add_argument("sub", choices=["user", "dept", "role", "up", "sql"], help="Sub-category (up=Manager Tracing)")
    org_parser.add_argument("query", help="Query string or MemberID")

    # inspect
    p_inspect = subparsers.add_parser("inspect", help="Inspect process logic or scripts")
    p_inspect.add_argument("query", help="Process/Flow name to search")
    p_inspect.add_argument("node", nargs="?", help="Optional node name to inspect script")
    p_inspect.set_defaults(func=handle_inspect)

    # test
    p_test = subparsers.add_parser("test", help="Atomic script verification (Phase 4)")
    p_test.add_argument("file", help="Local JS file to test")
    p_test.add_argument("--func", help="Specific function to run")
    p_test.add_argument("--args", help="JSON string for dataMap mocks")
    p_test.set_defaults(func=handle_test)

    # debug-session
    subparsers.add_parser("debug-session")

    args = parser.parse_args()

    # Dispatching
    if hasattr(args, "func"):
        args.func(args)
    elif args.command == "debug-session":
        deploy_debug_session()
    elif args.command == "url":
        if args.url_command == "new": open_web_url(args.type, "new", args.id, user=args.user, role=args.role)
        elif args.url_command == "open": open_web_url(args.type, "open", args.id, user=args.user, role=args.role)
    elif args.command == "launch": handle_launch(args)
    elif args.command == "eval":
        res = run_eval(args.script)
        print(f"🚀 [Tomcat] Evaluating remote script via Spy Bridge...")
        if res.get("status") == "success":
            print(f"   - RESULT: {res.get('result')}")
        else:
            print(f"   - ERROR: {res.get('message')}")
    elif args.command == "cache":
        if args.cache_command == "clear":
            if args.target in ["pde", "all"]: clear_pde_cache()
            if args.target in ["pase", "all"]: clear_pase_cache()
            if args.target in ["tomcat", "all"]: clear_tomcat_cache("all")
            if args.target == "tomcat-org": clear_tomcat_cache("org")
            if args.target == "tomcat-form": clear_tomcat_cache("form")
    else:
        parser.print_help()

if __name__ == "__main__":
    main()
