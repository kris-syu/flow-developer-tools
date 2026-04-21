#!/usr/bin/env python3
import os
import re
import sys
import argparse
import urllib.request
import concurrent.futures
import glob
from typing import List, Dict, Optional

# Constants
DOC_ROOT = os.path.expanduser("~/Developer/workspace/javadoc/WFCI/")
ALL_CLASSES_FILE = os.path.join(DOC_ROOT, "allclasses-frame.html")
# Legacy single-file index
INDEX_ALL_FILE = os.path.join(DOC_ROOT, "index-all.html")
# Modern split index
INDEX_FILES_DIR = os.path.join(DOC_ROOT, "index-files")
BASE_URL = "https://api.flowring.com/WFCI/doc/"

# WFCI Quick Guide
WFCI_GUIDE = """
# Agentflow WFCI/WCCI Quick Guide
-------------------------------------------------------------
WFCI (Workflow Configuration Interface) and WCCI (Web Client Component Interface) are RMI-based API hubs for external Java/C# applications.

## 1. Interaction Pattern (Hub-and-Spoke)
   The API is centralized. You connect to the server first, then retrieve specialized Managers.

   ```java
   // Step 1: Connect to Server
   WFCI wfci = WFCI.connectServer("localhost", 1099, "administrator", "adm");

   // Step 2: Get specialized Manager
   TaskManager tm = wfci.getTaskManager();   // Task management
   FileManager fm = wfci.getFileManager();   // Attachments/Files
   WFDI di = wfci.getWFDI();                 // Workflow Definitions
   AdminAPI admin = wfci.getAdminAPI();      // Admin operations
   WCCI wcci = wfci.getWCCI();               // Web-specific client interface
   ```

## 2. When to use what?
   - `TaskManager`: Submit, Reject, Query Task List, Task State transitions.
   - `FileManager`: Upload/Download artifacts, check file metadata.
   - `WFDI`: Query process nodes, version info, check flow topologies.
   - `WCCI`: Advanced web client operations, session-specific logic.
   - `Dashboard`: Fetch statistics and system monitor data.

## 3. Comparison with pase-doc (ServerAPI)
   - `pase-doc` (ServerAPI): Intended for scripts running INSIDE the Agentflow Rhino Engine. 
     Uses local API calls (pe.pase.ServerAPI).
   - `wfci-doc` (WFCI): Intended for EXTERNAL applications connecting via RMI.
     Uses remote-capable interfaces (si.wfinterface.WFCI).

## 4. Initialization Tip
   Always keep the `WFCI` instance in a long-lived connection pool if possible, as connecting 
   over RMI can be a blocking operation.
"""

def clean_html(html: str) -> str:
    if not html: return ""
    html = re.sub(r'<(CODE|DFN|I|B)>(.*?)</\1>', r'`\2`', html, flags=re.DOTALL | re.IGNORECASE)
    text = re.sub(r'<[^>]+>', '', html)
    text = text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    text = re.sub(r'\s+', ' ', text)
    return text.strip()

def get_all_classes() -> List[Dict[str, str]]:
    if not os.path.exists(ALL_CLASSES_FILE):
        return []
    
    classes = []
    with open(ALL_CLASSES_FILE, "r", encoding="iso-8859-1") as f:
        content = f.read()
        
    pattern = re.compile(r'<a\s+[^>]*href=["\']([^"\']+)["\'][^>]*>(?:<span[^>]*>)?(?:<I>)?([^<]+)(?:</I>)?(?:</span>)?</a>', re.IGNORECASE)
    for match in pattern.finditer(content):
        path, name = match.groups()
        pkg_parts = path.split("/")[:-1]
        package = ".".join(pkg_parts) if pkg_parts else "(default)"
        classes.append({
            "name": name.strip(), 
            "path": path,
            "package": package,
            "full_name": f"{package}.{name}" if package != "(default)" else name
        })
    return sorted(classes, key=lambda x: x["name"])

def list_packages(args):
    classes = get_all_classes()
    packages = sorted(list(set(c["package"] for c in classes)))
    if args.query:
        query = args.query.lower()
        packages = [p for p in packages if query in p.lower()]
    print("packages:")
    for p in packages: print(f"  - name: {p}")

def list_classes(args):
    classes = get_all_classes()
    if args.package:
        classes = [c for c in classes if c["package"].lower() == args.package.lower()]
    if args.query:
        query = args.query.lower()
        classes = [c for c in classes if query in c["name"].lower()]
    print("classes:")
    for c in classes: print(f"  - name: {c['name']}\n    full_name: {c['full_name']}")

def describe_class(args):
    classes = get_all_classes()
    c_info = next((c for c in classes if c["name"].lower() == args.classname.lower() or c["full_name"].lower() == args.classname.lower()), None)
    if not c_info:
        print(f"Error: Class '{args.classname}' not found.")
        return

    file_path = os.path.join(DOC_ROOT, c_info["path"])
    with open(file_path, "r", encoding="iso-8859-1") as f:
        content = f.read()

    desc_match = re.search(r'<div class="block">([\s\S]+?)</div>', content, re.IGNORECASE)
    description = clean_html(desc_match.group(1)) if desc_match else "No description available."
    
    print(f"# Class: {c_info['full_name']}")
    print(f"\n## Description\n{description}")

def methods(args):
    classes = get_all_classes()
    c_info = next((c for c in classes if c["name"].lower() == args.classname.lower() or c["full_name"].lower() == args.classname.lower()), None)
    if not c_info:
        print(f"Error: Class '{args.classname}' not found.")
        return

    file_path = os.path.join(DOC_ROOT, c_info["path"])
    with open(file_path, "r", encoding="iso-8859-1") as f:
        content = f.read()

    methods = []
    # Simplified parser for Javadoc tables
    matches = re.finditer(r'<td class="colFirst"><code>([^<]+)</code></td>\s*<td class="colLast"><code><span class="memberNameLink"><a href="[^"]+">([^<]+)</a></span>\((.*?)\)</code>([\s\S]*?)</td>', content, re.IGNORECASE)
    for m in matches:
        ret, name, params, desc_block = m.groups()
        desc = clean_html(desc_block)
        methods.append({"name": name, "sig": f"{name}({clean_html(params)})", "ret": ret, "desc": desc})

    if args.query:
        query = args.query.lower()
        methods = [m for m in methods if query in m["name"].lower() or query in m["desc"].lower()]

    print(f"class: {c_info['full_name']}")
    for m in methods:
        print(f"  - name: {m['name']}\n    signature: {m['sig']}\n    return: {m['ret']}\n    description: {m['desc']}")

def search_content(content, query):
    results = []
    # 1. Modern Javadoc 8+ Style
    matches = re.finditer(r'<dt><span class="memberNameLink"><a href="([^"]+)">([^<]+)</a></span> - ([\s\S]*?)</dt>', content, re.IGNORECASE)
    for m in matches:
        path, name, desc = m.groups()
        if query in name.lower() or query in desc.lower():
            results.append({"name": name, "desc": clean_html(desc)})
            
    # 2. Legacy Javadoc Style (1.5/1.6)
    # <DT><A HREF="path"><B>name</B></A> - Description or Context
    legacy_matches = re.finditer(r'<DT><A HREF="([^"]+)"><B>([^<]+)</B></A> - ([\s\S]*?)(?=<DT>|<HR>|<p>|$)', content, re.IGNORECASE)
    for m in legacy_matches:
        path, name, desc = m.groups()
        if query in name.lower() or query in desc.lower():
            results.append({"name": name, "desc": clean_html(desc)})
    
    return results

def search(args):
    query = args.query.lower()
    results = []
    
    # Check legacy single index
    if os.path.exists(INDEX_ALL_FILE):
        with open(INDEX_ALL_FILE, "r", encoding="iso-8859-1") as f:
            results.extend(search_content(f.read(), query))
    
    # Check split index files
    elif os.path.exists(INDEX_FILES_DIR):
        index_files = sorted(glob.glob(os.path.join(INDEX_FILES_DIR, "index-*.html")))
        for fpath in index_files:
            with open(fpath, "r", encoding="iso-8859-1") as f:
                results.extend(search_content(f.read(), query))
                if len(results) >= 20: break
    else:
        print("Error: Search index not found. Run 'wfci-doc sync' first.")
        return

    print(f"Search results for '{query}':")
    for r in results[:20]:
        print(f"  - name: {r['name']}\n    summary: {r['desc']}")
    
    if len(results) > 20:
        print(f"\n# ... and {len(results) - 20} more results. Refine your query.")

def sync(args):
    print(f"Syncing WFCI documentation from {BASE_URL}...")
    os.makedirs(DOC_ROOT, exist_ok=True)
    
    def download_file(path):
        target = os.path.join(DOC_ROOT, path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        try:
            with urllib.request.urlopen(BASE_URL + path, timeout=15) as r:
                with open(target, "wb") as f: f.write(r.read())
            return True
        except Exception as e:
            return False

    # Standard files
    download_file("allclasses-frame.html")
    download_file("stylesheet.css")
    
    # Try index-all.html
    if not download_file("index-all.html"):
        print("index-all.html not found, trying split index...")
        os.makedirs(INDEX_FILES_DIR, exist_ok=True)
        # Crawl index-1, index-2, ... until 404
        for i in range(1, 40):
            fname = f"index-files/index-{i}.html"
            if not download_file(fname):
                break
            if i % 5 == 0: print(f"Fetched {i} index files...")

    with open(ALL_CLASSES_FILE, "r", encoding="iso-8859-1") as f:
        content = f.read()
    links = re.findall(r'href=["\']([^"\']+\.html)["\']', content, re.IGNORECASE)
    
    print(f"Found {len(links)} class pages. Starting parallel download...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
        list(executor.map(download_file, links))
    print("Sync complete.")

def main():
    parser = argparse.ArgumentParser(description="Agentflow WFCI Doc Explorer")
    subparsers = parser.add_subparsers(dest="command")

    subparsers.add_parser("guide", help="Show WFCI Quick Guide")
    subparsers.add_parser("packages", help="List packages").add_argument("query", nargs="?")
    
    classes_parser = subparsers.add_parser("classes", help="List classes")
    classes_parser.add_argument("package", nargs="?")
    classes_parser.add_argument("--query")
    
    subparsers.add_parser("describe", help="Show class info").add_argument("classname")
    
    methods_parser = subparsers.add_parser("methods", help="List methods")
    methods_parser.add_argument("classname")
    methods_parser.add_argument("query", nargs="?")
    
    subparsers.add_parser("search", help="Global search").add_argument("query")
    subparsers.add_parser("sync", help="Fetch remote Javadoc")

    args = parser.parse_args()
    if args.command == "guide": print(WFCI_GUIDE)
    elif args.command == "packages": list_packages(args)
    elif args.command == "classes": list_classes(args)
    elif args.command == "describe": describe_class(args)
    elif args.command == "methods": methods(args)
    elif args.command == "search": search(args)
    elif args.command == "sync": sync(args)
    else: parser.print_help()

if __name__ == "__main__":
    main()
