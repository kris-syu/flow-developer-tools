#!/usr/bin/env python3
import os
import re
import sys
import argparse
import urllib.request
import concurrent.futures
from typing import List, Dict, Optional

# Constants
WORKSPACE_DOC = os.path.expanduser("~/Developer/workspace/javadoc/PASE/")
PDE_DOC = os.path.expanduser("~/Developer/pde/help/API/")

# Resolved DOC_ROOT
if os.path.exists(WORKSPACE_DOC):
    DOC_ROOT = WORKSPACE_DOC
else:
    DOC_ROOT = PDE_DOC

ALL_CLASSES_FILE = os.path.join(DOC_ROOT, "allclasses-frame.html")
BASE_URL = "https://api.flowring.com/PASE/"

# Agentflow Runtime Context
RUNTIME_GUIDE = """
Agentflow API Runtime Quick Guide for AI Agents:
----------------------------------------------
Code in Agentflow runs in one of two environments:

1. Server Runtime (PASE Server) - Used for Server Actions & Global Libraries.
   - Global Object: `Server` (pe.pase.ServerAPI)
   - Context Object: `MyTask` (pe.pase.Task) - Available in process nodes.

2. Client Runtime (Tomcat) - Used for Form Actions & Global Libraries.
   - Global Object: `Client` (pe.pase.ClientAPI)
   - Context Object: `Form` (pe.pase.FormAPI) - Available in Form Actions.

Use `af-api guide` to see the full reference.
"""

def get_all_classes() -> List[Dict[str, str]]:
    """Parse allclasses-frame.html to get class names and their paths."""
    if not os.path.exists(ALL_CLASSES_FILE):
        return []
    
    classes = []
    with open(ALL_CLASSES_FILE, "r", encoding="iso-8859-1") as f:
        content = f.read()
        
    # Matches <A HREF="path/to/Class.html" TARGET="classFrame">ClassName</A>
    # Note: Some names might be in italics (e.g. interfaces)
    pattern = re.compile(r'<A HREF="([^"]+)" TARGET="classFrame">(?:<I>)?([^<]+)(?:</I>)?</A>')
    for match in pattern.finditer(content):
        path, name = match.groups()
        classes.append({"name": name, "path": path})
    
    return sorted(classes, key=lambda x: x["name"])

def get_all_classes() -> List[Dict[str, str]]:
    """Parse allclasses-frame.html to get class names, paths, and packages."""
    if not os.path.exists(ALL_CLASSES_FILE):
        return []
    
    classes = []
    with open(ALL_CLASSES_FILE, "r", encoding="iso-8859-1") as f:
        content = f.read()
        
    # Flexible pattern for <A HREF="..." TARGET="classFrame">ClassName</A>
    # Support lowercase <a> and additional attributes like 'title'
    pattern = re.compile(r'<a\s+[^>]*href=["\']([^"\']+)["\'][^>]*>(?:<span[^>]*>)?(?:<I>)?([^<]+)(?:</I>)?(?:</span>)?</a>', re.IGNORECASE)
    for match in pattern.finditer(content):
        path, name = match.groups()
        # Derive package from path: pe/pase/Artifact.html -> pe.pase
        pkg_parts = path.split("/")[:-1]
        package = ".".join(pkg_parts) if pkg_parts else "(default)"
        
        classes.append({
            "name": name.strip(), 
            "path": path,
            "package": package,
            "full_name": f"{package}.{name}" if package != "(default)" else name
        })
    
    return sorted(classes, key=lambda x: x["name"])

def print_hint(hint: str):
    print(f"\n# Hint: {hint}")

def list_packages(args):
    classes = get_all_classes()
    packages = sorted(list(set(c["package"] for c in classes)))
    
    if args.query:
        query = args.query.lower()
        packages = [p for p in packages if query in p.lower()]
        
    print("packages:")
    for p in packages:
        print(f"  - name: {p}")
    
    print_hint("Use `pase-doc describe <classname>` to see inheritance and description.")

def list_classes(args):
    classes = get_all_classes()
    
    # Filter by package if provided
    if args.package:
        classes = [c for c in classes if c["package"].lower() == args.package.lower()]
        
    if args.query:
        query = args.query.lower()
        classes = [c for c in classes if query in c["name"].lower()]
    
    if not classes:
        print("No classes found.")
        return

    print("classes:")
    for c in classes:
        print(f"  - name: {c['name']}")
        print(f"    package: {c['package']}")

    print_hint("Use `pase-doc describe <classname>` to see inheritance and description.")

def clean_html(html: str) -> str:
    """Enhanced HTML tag removal and entity decoding for Javadoc."""
    if not html: return ""
    # Specifically handle <CODE>, <DFN>, <I>, <B> before stripping tags
    html = re.sub(r'<(CODE|DFN|I|B)>(.*?)</\1>', r'`\2`', html, flags=re.DOTALL | re.IGNORECASE)
    # Remove all other tags
    text = re.sub(r'<[^>]+>', '', html)
    # Basic entity decoding
    text = text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    # Clean up multiple spaces/newlines
    text = re.sub(r'\s+', ' ', text)
    return text.strip()

def get_class_file(class_name: str) -> Optional[str]:
    classes = get_all_classes()
    # Support simple name or full name
    for c in classes:
        if c["name"].lower() == class_name.lower() or c["full_name"].lower() == class_name.lower():
            return os.path.join(DOC_ROOT, c["path"])
    return None

def describe_class(args):
    file_path = get_class_file(args.classname)
    if not file_path:
        print(f"Error: Class '{args.classname}' not found.")
        return
    
    with open(file_path, "r", encoding="iso-8859-1") as f:
        content = f.read()
    
    # 1. Package (Old vs New style)
    pkg_match = re.search(r'<B>([^<]+)</B></FONT></TD>', content)
    if not pkg_match:
        pkg_match = re.search(r'<div class="subTitle">([^<]+)</div>', content, re.IGNORECASE)
    package = clean_html(pkg_match.group(1)) if pkg_match else "Unknown"
    
    # 2. Inheritance
    # Web version uses <ul class="inheritance">
    parents = []
    inheritance_blocks = re.findall(r'<ul class="inheritance">([\s\S]+?)</ul>', content, re.IGNORECASE)
    if inheritance_blocks:
        all_li = re.findall(r'<li>([\s\S]+?)</li>', "".join(inheritance_blocks), re.IGNORECASE)
        # The parent is the item immediately before the current class in the tree
        # Current class is usually the last <li> or in the last <ul>
        names = [clean_html(n) for n in all_li if "ul class" not in n.lower()]
        if len(names) >= 2:
            parents = [names[-2]]
    
    # Fallback to PDE header text parsing
    if not parents:
        header_end = content.find("</H2>")
        if header_end != -1:
            limit = content.find("<P>", header_end)
            if limit == -1: limit = len(content)
            header_text = content[header_end:limit]
            extends_match = re.search(r'extends (?:<A [^>]+>)?([^<]+)(?:</A>)?', header_text, re.IGNORECASE)
            parents = [clean_html(extends_match.group(1))] if extends_match else []

    # 3. Implements & Subclasses
    interfaces = []
    subclasses = []
    
    # Web version uses <dt> Headers
    int_match = re.search(r'<dt>(?:All Implemented Interfaces|Implemented Interfaces):</dt>\s*<dd>([\s\S]+?)</dd>', content, re.IGNORECASE)
    if int_match:
        interfaces = [clean_html(i) for i in re.findall(r'<A [^>]+>([^<]+)</A>', int_match.group(1), re.IGNORECASE)]
    
    sub_match = re.search(r'<dt>(?:Direct Known Subclasses|Direct Subclasses):</dt>\s*<dd>([\s\S]+?)</dd>', content, re.IGNORECASE)
    if sub_match:
        subclasses = [clean_html(i) for i in re.findall(r'<A [^>]+>([^<]+)</A>', sub_match.group(1), re.IGNORECASE)]

    # Fallback to PDE style if still empty
    if not interfaces or not subclasses:
        header_end = content.find("</H2>")
        if header_end != -1:
            limit = content.find("<P>", header_end)
            if limit == -1: limit = len(content)
            header_text = content[header_end:limit]
            if not interfaces:
                if "implements" in header_text.lower():
                    int_part = header_text.lower().split("implements")[-1].split("<DT>")[0].split("<P>")[0].split("</DL>")[0]
                    interfaces = [clean_html(i) for i in re.findall(r'<A [^>]+>([^<]+)</A>', int_part, re.IGNORECASE)]
                elif "all implemented interfaces:" in header_text.lower():
                    int_part = header_text.lower().split("all implemented interfaces:")[1].split("<DT>")[0].split("<P>")[0].split("</DL>")[0]
                    interfaces = [clean_html(i) for i in re.findall(r'<A [^>]+>([^<]+)</A>', int_part, re.IGNORECASE)]
            if not subclasses:
                if "direct known subclasses:" in header_text.lower():
                    sub_part = header_text.lower().split("direct known subclasses:")[1].split("<DT>")[0].split("<P>")[0].split("</DL>")[0]
                    subclasses = [clean_html(i) for i in re.findall(r'<A [^>]+>([^<]+)</A>', sub_part, re.IGNORECASE)]

    # 4. Description (First paragraph)
    # Web version uses <div class="block">
    desc_match = re.search(r'<div class="block">([\s\S]+?)</div>', content, re.IGNORECASE)
    if not desc_match:
        # PDE version uses <P>
        desc_match = re.search(r'<P>(.*?)(?:<P>|<!-- ======== INNER CLASS SUMMARY ======== -->)', content, re.DOTALL | re.IGNORECASE)
    description = clean_html(desc_match.group(1)) if desc_match else ""
    
    print(f"# Class: {args.classname}")
    print(f"package: {package}")
    if parents:
        print(f"extends: {', '.join(parents)}")
    if interfaces:
        print(f"implements: {', '.join(interfaces)}")
    if subclasses:
        print(f"subclasses: {', '.join(subclasses)}")
    
    print(f"\n## Description\n{description}")
    
    print_hint(f"Use `af-api methods {args.classname}` to see all available methods.")

def parse_methods(class_file: str) -> List[Dict]:
    if not os.path.exists(class_file):
        return []
    
    with open(class_file, "r", encoding="iso-8859-1") as f:
        content = f.read()
    
    methods = []
    # Find Method Summary section
    # Web version: Header then table. PDE version: Comments then table.
    # We look for the Method Summary header and then the next table following it.
    summary_header_match = re.search(r'Method Summary</h3>\s*<table[^>]*>(.*?)</table>', content, re.DOTALL | re.IGNORECASE)
    if summary_header_match:
        table_content = summary_header_match.group(1)
    else:
        # Fallback to PDE comments
        summary_match = re.search(r'<!-- ========== METHOD SUMMARY =========== -->.*?<TABLE.*?>(.*?)</TABLE>', content, re.DOTALL | re.IGNORECASE)
        if not summary_match:
            return []
        table_content = summary_match.group(1)
    # TR with BGCOLOR="white" (PDE) or class="i0", "i1" (Web)
    rows = re.findall(r'<TR[^>]*>(.*?)</TR>', table_content, re.DOTALL | re.IGNORECASE)
    
    for row in rows:
        tds = re.findall(r'<TD.*?>(.*?)</TD>', row, re.DOTALL | re.IGNORECASE)
        if len(tds) >= 2:
            ret_type = clean_html(tds[0])
            sig_html = tds[1]
            
            # Signature Extraction
            # Web: <span class="memberNameLink"><a href="...">name</a></span>(args)
            # PDE: <CODE><B><A HREF="...">name</A></B>(args)</CODE>
            name, params = None, ""
            
            web_sig = re.search(r'memberNameLink["\']?><a\s+[^>]*>([^<]+)</a></span>\((.*?)\)', sig_html, re.DOTALL | re.IGNORECASE)
            if web_sig:
                name, params = web_sig.groups()
            else:
                pde_sig = re.search(r'<CODE><B><A [^>]+>([^<]+)</A></B>\((.*?)\)</CODE>', sig_html, re.DOTALL | re.IGNORECASE)
                if pde_sig:
                    name, params = pde_sig.groups()
            
            if name:
                desc_html = tds[1]
                if '</span>' in desc_html:
                    # For Web version, description follows the </span> and the parameter list )
                    # We split on the last closing paren if possible
                    desc_part = desc_html.split('</span>')[-1]
                    description = clean_html(re.sub(r'^\s*\(.*?\)\s*', '', desc_part))
                else:
                    description = clean_html(desc_html.split('</CODE>')[-1])

                methods.append({
                    "name": name.strip(),
                    "signature": f"{name.strip()}({clean_html(params)})",
                    "return": ret_type,
                    "description": description
                })
    return methods

def list_methods(args):
    file_path = get_class_file(args.classname)
    if not file_path:
        print(f"Error: Class '{args.classname}' not found.")
        return
    
    methods = parse_methods(file_path)
    if args.query:
        query = args.query.lower()
        methods = [m for m in methods if query in m["name"].lower() or query in m["description"].lower()]
        
    if not methods:
        print("No methods found.")
        return
    
    # Pagination
    page_size = args.page_size
    start = (args.page - 1) * page_size
    end = start + page_size
    paged_methods = methods[start:end]
    
    print(f"class: {args.classname}")
    print(f"total_methods: {len(methods)}")
    print(f"page: {args.page}/{max(1, (len(methods) + page_size - 1) // page_size)}")
    print("methods:")
    for m in paged_methods:
        print(f"  - name: {m['name']}")
        print(f"    signature: {m['signature']}")
        print(f"    return: {m['return']}")
        print(f"    description: {m['description']}")
    
    print_hint(f"Use `af-api show {args.classname} <methodname>` for full details and examples.")

def show_method(args):
    file_path = get_class_file(args.classname)
    if not file_path:
        print(f"Error: Class '{args.classname}' not found.")
        return
    
    with open(file_path, "r", encoding="iso-8859-1") as f:
        content = f.read()
    
    # Javadoc method detail starts with <A NAME="method_name(args)"> (old) or <a name="method-args-"> (new)
    # We'll try to find an anchor that matches the method name.
    
    # Pattern to match the start of a method detail section
    # PDE: <A NAME="method(...)"><!-- --></A><H3>name</H3>
    # WEB: <a name="method-..."> <!--   --> </a> <h4>name</h4>
    
    # Find the start point using name anchor
    # We search for name="method" or name="method-" or name="method("
    name_pattern = re.compile(rf'<a\s+[^>]*name=["\']?{re.escape(args.method)}(?:[-(]|\s|["\']|>)', re.IGNORECASE)
    anchor_match = name_pattern.search(content)
    
    if not anchor_match:
        print(f"Error: Method '{args.method}' not found in class '{args.classname}'.")
        return
    
    start_pos = anchor_match.start()
    # Find the end of this detail block (usually next anchor or end of blockList)
    # Or just look for the next <HR> or <ul class="blockListLast">
    end_pos = content.find("<HR>", start_pos)
    if end_pos == -1: end_pos = content.find("<ul class=\"blockListLast\">", start_pos)
    if end_pos == -1: end_pos = content.find("<!-- ========= END OF CLASS DATA ========= -->", start_pos)
    if end_pos == -1: end_pos = len(content)
    
    detail_html = content[start_pos:end_pos]
    
    # Extract pieces: PRE/Header (signature), block (description), params/returns
    pre_match = re.search(r'<PRE>(.*?)</PRE>', detail_html, re.DOTALL | re.IGNORECASE)
    sig = clean_html(pre_match.group(1)) if pre_match else ""
    
    # Description
    # Web: <div class="block"> ... </div>
    # PDE: <DD> ... <DL> or <DD> ... <P>
    desc_match = re.search(r'<div class="block">([\s\S]+?)</div>', detail_html, re.IGNORECASE)
    if not desc_match:
        desc_match = re.search(r'<DD>(.*?)<P>', detail_html, re.DOTALL | re.IGNORECASE)
    if not desc_match:
        desc_match = re.search(r'<DD>(.*?)<DL>', detail_html, re.DOTALL | re.IGNORECASE)
    
    description = clean_html(desc_match.group(1)) if desc_match else ""
    
    # Examples
    examples = ""
    example_match = re.search(r'Examples:.*?<pre>(.*?)</pre>', detail_html, re.DOTALL | re.IGNORECASE)
    if example_match:
        examples = clean_html(example_match.group(1))
    
    # Params and Returns (Support both PDE <B> and Web <span class="...">)
    params = []
    # Web: <dt><span class="paramLabel">Parameters:</span></dt><dd><code>name</code> - desc</dd>
    # PDE: <DT><B>Parameters:</B><DD><CODE>name</CODE> - desc
    
    param_section_match = re.search(r'(?:Parameters:</span></dt>|<B>Parameters:</B>)(.*?)(?:</dl>|</DL>|$)', detail_html, re.DOTALL | re.IGNORECASE)
    if param_section_match:
        param_content = param_section_match.group(1)
        # Match both <code>name</code> and <CODE>name</CODE>
        p_matches = re.finditer(r'(?:<dd>|DD>)(?:<code>|<CODE>)([^<]+)(?:</code>|</CODE>)\s*-\s*([^<]+)', param_content, re.IGNORECASE)
        for pm in p_matches:
            params.append({"name": pm.group(1), "desc": clean_html(pm.group(2))})

    ret_val = ""
    # Web: <dt><span class="returnLabel">Returns:</span></dt><dd>desc</dd>
    # PDE: <DT><B>Returns:</B><DD>desc
    ret_match = re.search(r'Returns:</span></dt><dd>([\s\S]+?)</dd>', detail_html, re.IGNORECASE)
    if not ret_match:
        ret_match = re.search(r'<DT><B>Returns:</B><DD>(.*?)(?:<DT>|<DL>|</DL>|$)', detail_html, re.DOTALL | re.IGNORECASE)
    if ret_match:
        ret_val = clean_html(ret_match.group(1))

    print(f"# Method: {args.method}")
    print(f"\n## Signature\n`{sig}`")
    print(f"\n## Description\n{description}")
    
    if params:
        print("\n## Parameters")
        for p in params:
            print(f"- **{p['name']}**: {p['desc']}")
            
    if ret_val:
        print(f"\n## Returns\n{ret_val}")
        
    if examples:
        print("\n## Examples")
        print("```javascript")
        print(examples)
        print("```")
    
    print_hint(f"Use `af-api methods {args.classname}` to return to the method list.")

def global_search(args):
    index_file = os.path.join(DOC_ROOT, "index-all.html")
    if not os.path.exists(index_file):
        print("Error: index-all.html not found.")
        return
    
    query = args.query.lower()
    with open(index_file, "r", encoding="iso-8859-1") as f:
        content = f.read()
    
    # Matches <DT><A HREF="path/to/Class.html#method"><B>method</B></A> - Method/Field in class ... <DD>description
    # Note: Javadoc structure varies. We'll use a broader regex.
    results = []
    # Find all <DT> items
    items = re.findall(r'<DT>(.*?)<DD>(.*?)(?=<DT>|<HR>|$)', content, re.DOTALL | re.IGNORECASE)
    
    for dt, dd in items:
        if query in dt.lower() or query in dd.lower():
            # Extract info from DT
            # <A HREF="pe/pase/Artifact.html#addArtState(pe.pase.PASEartState)"><B>addArtState(PASEartState)</B></A> - Method in class pe.pase.<A HREF="pe/pase/Artifact.html">Artifact</A>
            name_match = re.search(r'<B>([^<]+)</B>', dt, re.IGNORECASE)
            # Improved class match: look for ANY text after "in class" or "in interface"
            class_match = re.search(r'in (?:class|interface) (?:[a-zA-Z0-9\.]+\.)?<A [^>]+>([^<]+)</A>', dt, re.IGNORECASE)
            if not class_match:
                # Fallback for simpler structures
                class_match = re.search(r'in (?:class|interface) ([a-zA-Z0-9\.]+)', dt, re.IGNORECASE)
            
            name = name_match.group(1) if name_match else "Unknown"
            class_name = class_match.group(1) if class_match else "Unknown"
            description = clean_html(dd)
            
            results.append({
                "name": name,
                "class": class_name,
                "description": description
            })
            
    if not results:
        print("No results found.")
        return
    
    print(f"search_results:")
    # Limit global search to top 20 results to avoid token bloat
    for r in results[:20]:
        print(f"  - name: {r['name']}")
        print(f"    class: {r['class']}")
        print(f"    description: {r['description']}")
    
    if len(results) > 20:
        print(f"\n# ... and {len(results) - 20} more results. Refine your search query.")

    print_hint("Use `pase-doc describe <classname>` or `pase-doc show <classname> <method>` to explore results.")

def sync_docs(args):
    """Download full documentation from the web."""
    print(f"Starting sync from {BASE_URL}...")
    os.makedirs(WORKSPACE_DOC, exist_ok=True)
    
    def download_file(url_path):
        target_path = os.path.join(WORKSPACE_DOC, url_path)
        os.makedirs(os.path.dirname(target_path), exist_ok=True)
        max_retries = 3
        for attempt in range(max_retries):
            try:
                full_url = BASE_URL + url_path
                with urllib.request.urlopen(full_url, timeout=10) as response:
                    with open(target_path, "wb") as f:
                        f.write(response.read())
                return True
            except Exception as e:
                if attempt == max_retries - 1:
                    print(f"Error downloading {url_path} after {max_retries} attempts: {e}")
                    return False
                # Simple exponential backoff
                import time
                time.sleep(1 * (attempt + 1))
        return False

    # 1. Download index files
    print("Fetching index files...")
    download_file("allclasses-frame.html")
    download_file("package-list")
    download_file("stylesheet.css")
    
    # 2. Parse allclasses-frame.html to find class links
    index_path = os.path.join(WORKSPACE_DOC, "allclasses-frame.html")
    with open(index_path, "r", encoding="iso-8859-1") as f:
        content = f.read()
    
    # Links in web version are usually - [Name](URL) or <A HREF="...">
    # Given the read_url_content output earlier, it's Markdown links if we fetched it as MD, 
    # but RAW HTML if we fetch it via urllib. Let's handle both or just use raw HTML if we download directly.
    # Note: If we download allclasses-frame.html via urllib, it's raw HTML.
    links = re.findall(r'HREF="([^"]+\.html)"', content, re.IGNORECASE)
    
    if not links:
        # Try fallback for differently formatted Javadoc indices
        links = re.findall(r'href=["\']([^"\']+\.html)["\']', content, re.IGNORECASE)

    print(f"Found {len(links)} class pages to download.")
    
    # 3. Download in parallel
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        future_to_url = {executor.submit(download_file, link): link for link in links}
        completed = 0
        for future in concurrent.futures.as_completed(future_to_url):
            completed += 1
            if completed % 50 == 0:
                print(f"Progress: {completed}/{len(links)} files downloaded...")
    
    print(f"\nSync complete! {len(links)} classes updated in {WORKSPACE_DOC}")
    print_hint("CLI will now use the updated documentation. Try `pase-doc packages` to see the changes.")

def show_guide(args):
    """Show the Agentflow API Quick Guide."""
    print(RUNTIME_GUIDE)
    print("Core Interface Reference:")
    print("  - pe.pase.ServerAPI: Entry point for server-side process/org operations.")
    print("  - pe.pase.ClientAPI: Entry point for client-side/form-side utilities.")
    print("  - pe.pase.FormAPI:   Operations on the current form instance (UI, components).")
    print("  - pe.pase.Task:      Access to current task state in process nodes.")
    print("\nPro Tip: When writing scripts, always check if your class belongs to the correct Runtime.")

def main():
    parser = argparse.ArgumentParser(
        description="Agentflow API CLI for AI Agents\n" + RUNTIME_GUIDE,
        formatter_class=argparse.RawDescriptionHelpFormatter
    )
    subparsers = parser.add_subparsers(dest="command", help="Commands")

    # packages
    pkg_parser = subparsers.add_parser("packages", help="List available packages")
    pkg_parser.add_argument("query", nargs="?", help="Search query for package names")

    # classes
    list_parser = subparsers.add_parser("classes", help="List available classes")
    list_parser.add_argument("package", nargs="?", help="Filter by package name")
    list_parser.add_argument("--query", help="Search query for class names")

    # describe
    desc_parser = subparsers.add_parser("describe", help="Show class metadata and description")
    desc_parser.add_argument("classname", help="Class name")

    # methods
    methods_parser = subparsers.add_parser("methods", help="List methods of a class")
    methods_parser.add_argument("classname", help="Full or simple class name")
    methods_parser.add_argument("query", nargs="?", help="Search query for method names/descriptions")
    methods_parser.add_argument("--page", type=int, default=1, help="Page number")
    methods_parser.add_argument("--page-size", type=int, default=20, help="Number of items per page")

    # show
    show_parser = subparsers.add_parser("show", help="Show method details")
    show_parser.add_argument("classname", help="Class name")
    show_parser.add_argument("method", help="Method name")

    # search
    search_parser = subparsers.add_parser("search", help="Global search across all docs")
    search_parser.add_argument("query", help="Search query")

    # sync
    sync_parser = subparsers.add_parser("sync", help="Sync documentation from the web")
    sync_parser.add_argument("--concurrency", type=int, default=5, help="Number of concurrent downloads (default: 5)")

    # guide
    subparsers.add_parser("guide", help="Show Agentflow Runtime Guide")

    args = parser.parse_args()

    if args.command == "packages":
        list_packages(args)
    elif args.command == "classes":
        list_classes(args)
    elif args.command == "describe":
        describe_class(args)
    elif args.command == "methods":
        list_methods(args)
    elif args.command == "show":
        show_method(args)
    elif args.command == "search":
        global_search(args)
    elif args.command == "sync":
        sync_docs(args)
    elif args.command == "guide":
        show_guide(args)
    else:
        parser.print_help()

if __name__ == "__main__":
    main()
