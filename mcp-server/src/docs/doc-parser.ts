import fs from "node:fs/promises";
import path from "node:path";

export interface ClassMetadata {
    name: string;
    fullName: string;
    package: string;
    path: string;
    type: "Class" | "Interface";
}

export interface MethodSummary {
    name: string;
    signature: string;
    returnType: string;
    shortDescription: string;
}

export interface ClassDetail {
    fullName: string;
    package: string;
    inheritance?: string[];
    interfaces?: string[];
    description: string;
    methods: MethodSummary[];
}

export interface MethodDetail {
    className: string;
    methodName: string;
    signature: string;
    description: string;
    parameters: { name: string; description: string }[];
    returns: string;
}

export class DocParser {
    private classes: ClassMetadata[] = [];
    private initialized = false;

    constructor(private root: string) {}

    async init() {
        if (this.initialized) return;
        const allBtnFile = path.join(this.root, "allclasses-frame.html");
        try {
            const content = await fs.readFile(allBtnFile, "utf-8");
            const pattern = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>(?:<span[^>]*>)?(<i>|<I>)?([^<]+)(?:<\/i>|<\/I>)?(?:<\/span>)?<\/a>/gi;
            let match;
            while ((match = pattern.exec(content)) !== null) {
                const [_, relPath, isItalic, name] = match;
                const pkgParts = relPath.split("/").slice(0, -1);
                const pkg = pkgParts.join(".");
                this.classes.push({
                    name: name.trim(),
                    fullName: pkg ? `${pkg}.${name.trim()}` : name.trim(),
                    package: pkg || "(default)",
                    path: relPath,
                    type: isItalic ? "Interface" : "Class"
                });
            }
            this.initialized = true;
        } catch (e) {
            console.error(`[DocParser] Failed to init from ${this.root}:`, e);
        }
    }

    async searchClasses(query: string): Promise<ClassMetadata[]> {
        await this.init();
        const q = query.trim();
        if (!q) return [];

        // 尝试作为正则处理
        let regex: RegExp | null = null;
        try {
            if (/[*?+^$|\\()[\]{}]/.test(q)) {
                regex = new RegExp(q, "i");
            }
        } catch (e) {
            // 正则解析失败则退回到普通搜索
        }

        const tokens = q.toLowerCase().split(/\s+/);

        return this.classes.filter(c => {
            const name = c.name.toLowerCase();
            const fullName = c.fullName.toLowerCase();

            if (regex) {
                return regex.test(c.name) || regex.test(c.fullName);
            }

            // 多词匹配：必须包含所有 token
            return tokens.every(token => name.includes(token) || fullName.includes(token));
        }).slice(0, 50);
    }

    async getClassDetail(className: string): Promise<ClassDetail | null> {
        await this.init();
        const meta = this.classes.find(c => 
            c.name.toLowerCase() === className.toLowerCase() || 
            c.fullName.toLowerCase() === className.toLowerCase()
        );
        if (!meta) return null;

        const filePath = path.join(this.root, meta.path);
        const content = await fs.readFile(filePath, "utf-8");

        const description = this.extractClassDescription(content);
        const methods = this.extractMethodSummary(content);
        const interfaces = this.extractHeaderList(content, /Implemented Interfaces:<\/dt>\s*<dd>([\s\S]+?)<\/dd>/i);
        const inheritance = this.extractInheritance(content);

        return {
            fullName: meta.fullName,
            package: meta.package,
            inheritance,
            interfaces,
            description,
            methods
        };
    }

    async getMethodDetail(className: string, methodName: string): Promise<MethodDetail | null> {
        await this.init();
        const meta = this.classes.find(c => 
            c.name.toLowerCase() === className.toLowerCase() || 
            c.fullName.toLowerCase() === className.toLowerCase()
        );
        if (!meta) return null;

        const filePath = path.join(this.root, meta.path);
        const content = await fs.readFile(filePath, "utf-8");

        // Find anchor for method
        const anchorPattern = new RegExp(`<a\\s+[^>]*name=["']?${methodName}(?:[-(]|\\s|["']|>)`, "i");
        const anchorMatch = anchorPattern.exec(content);
        if (!anchorMatch) return null;

        const startIdx = anchorMatch.index;
        let endIdx = content.indexOf("<hr>", startIdx);
        if (endIdx === -1) endIdx = content.indexOf("<ul class=\"blockListLast\">", startIdx);
        if (endIdx === -1) endIdx = content.indexOf("<!-- ========= END OF CLASS DATA ========= -->", startIdx);
        if (endIdx === -1) endIdx = content.length;

        const detailHtml = content.substring(startIdx, endIdx);

        const signatureMatch = /<pre>(.*?)<\/pre>/is.exec(detailHtml);
        const signature = this.cleanHtml(signatureMatch ? signatureMatch[1] : "");

        const descMatch = /<div class="block">([\s\S]+?)<\/div>/i.exec(detailHtml);
        const description = this.cleanHtml(descMatch ? descMatch[1] : "");

        const parameters: { name: string; description: string }[] = [];
        const paramSection = /(?:Parameters:<\/span><\/dt>|<B>Parameters:<\/B>)(.*?)(?:<\/dl>|<\/DL>|$)/is.exec(detailHtml);
        if (paramSection) {
            const pMatches = paramSection[1].matchAll(/(?:<dd>|DD>)(?:<code>|<CODE>)([^<]+)(?:<\/code>|<\/CODE>)\s*-\s*([^<]+)/gi);
            for (const pm of pMatches) {
                parameters.push({ name: pm[1], description: this.cleanHtml(pm[2]) });
            }
        }

        const retMatch = /Returns:<\/span><\/dt><dd>([\s\S]+?)<\/dd>/i.exec(detailHtml) 
                       || /<DT><B>Returns:<\/B><DD>(.*?)(?:<DT>|<DL>|<\/DL>|$)/is.exec(detailHtml);
        const returns = this.cleanHtml(retMatch ? retMatch[1] : "");

        return {
            className: meta.fullName,
            methodName,
            signature,
            description,
            parameters,
            returns
        };
    }

    private extractClassDescription(content: string): string {
        const match = /<div class="block">([\s\S]+?)<\/div>/i.exec(content)
                   || /<P>(.*?)(?:<P>|<!-- ======== INNER CLASS SUMMARY ======== -->)/is.exec(content);
        return this.cleanHtml(match ? match[1] : "");
    }

    private extractHeaderList(content: string, regex: RegExp): string[] | undefined {
        const match = regex.exec(content);
        if (!match) return undefined;
        const links = match[1].matchAll(/<a [^>]+>([^<]+)<\/a>/gi);
        return Array.from(links, m => m[1]);
    }

    private extractInheritance(content: string): string[] | undefined {
        const inheritanceBlocks = content.match(/<ul class="inheritance">([\s\S]+?)<\/ul>/gi);
        if (inheritanceBlocks) {
            const allLi = inheritanceBlocks.join("").match(/<li>([\s\S]+?)<\/li>/gi);
            if (allLi) {
                return allLi.map(li => this.cleanHtml(li)).filter(n => !n.includes("ul class"));
            }
        }
        return undefined;
    }

    private extractMethodSummary(content: string): MethodSummary[] {
        const summaryMatch = /Method Summary<\/h3>\s*<table[^>]*>(.*?)<\/table>/is.exec(content)
                         || /<!-- ========== METHOD SUMMARY =========== -->.*?<TABLE.*?>(.*?)<\/TABLE>/is.exec(content);
        if (!summaryMatch) return [];

        const rows = summaryMatch[1].match(/<tr[^>]*>(.*?)<\/tr>/gis);
        if (!rows) return [];

        const methods: MethodSummary[] = [];
        for (const row of rows) {
            const tds = row.match(/<td[^>]*>(.*?)<\/td>/gis);
            if (tds && tds.length >= 2) {
                const retType = this.cleanHtml(tds[0]);
                const sigHtml = tds[1];
                
                let name = "";
                let params = "";
                const webSig = /memberNameLink["']?><a\s+[^>]*>([^<]+)<\/a><\/span>\((.*?)\)/is.exec(sigHtml);
                if (webSig) {
                    [name, params] = [webSig[1], webSig[2]];
                } else {
                    const pdeSig = /<CODE><B><A [^>]+>([^<]+)<\/A><\/B>\((.*?)\)<\/CODE>/is.exec(sigHtml);
                    if (pdeSig) [name, params] = [pdeSig[1], pdeSig[2]];
                }

                if (name) {
                    const descPart = sigHtml.split(/<\/span>|<\/code>/i).pop() || "";
                    methods.push({
                        name: name.trim(),
                        signature: `${name.trim()}(${this.cleanHtml(params)})`,
                        returnType: retType,
                        shortDescription: this.cleanHtml(descPart)
                    });
                }
            }
        }
        return methods;
    }

    private cleanHtml(html: string): string {
        if (!html) return "";
        let text = html.replace(/<(CODE|DFN|I|B)>(.*?)<\/\1>/gi, "`$2`")
                       .replace(/<[^>]+>/g, " ")
                       .replace(/&nbsp;/g, " ")
                       .replace(/&lt;/g, "<")
                       .replace(/&gt;/g, ">")
                       .replace(/&amp;/g, "&")
                       .replace(/\s+/g, " ");
        return text.trim();
    }
}
