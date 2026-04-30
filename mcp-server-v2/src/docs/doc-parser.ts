// src/docs/doc-parser.ts
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * DocParser — 负责解析 PASE/WFCI 的 API 文档 (HTML 格式)
 */
export class DocParser {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  private getNsDir(ns: "pase" | "wfci"): string {
    // 映射到具体的目录结构
    // PASE 文档在 docs/PASE
    // WFCI 文档在 docs/WFCI/pe/pase (大部分核心 API 在这里) 
    // 或者 docs/WFCI/si/wfcidata
    return path.join(this.baseDir, ns.toUpperCase());
  }

  async search(query: string, ns: "pase" | "wfci"): Promise<any[]> {
    const dir = this.getNsDir(ns);
    if (!fs.existsSync(dir)) return [];

    const files = this.walkSync(dir);
    const results = files
      .filter(f => f.endsWith(".html"))
      .map(f => {
        const name = path.basename(f, ".html");
        return { 
          name, 
          path: f,
          relPath: path.relative(dir, f)
        };
      })
      .filter(item => {
        // 过滤掉内部文件
        if (item.name.includes("-") || item.name === "index" || item.name === "package") return false;
        return item.name.toLowerCase().includes(query.toLowerCase());
      });

    return results.slice(0, 20).map(r => ({
      name: r.name,
      description: `Class found in ${ns}: ${r.relPath}`
    }));
  }

  async getDetails(className: string, ns: "pase" | "wfci"): Promise<string> {
    const dir = this.getNsDir(ns);
    const files = this.walkSync(dir);
    
    // 查找匹配的类名文件
    const target = files.find(f => path.basename(f, ".html") === className);
    if (!target) return `未找到类 ${className} 的文档。`;

    const content = fs.readFileSync(target, "utf-8");
    // 简单粗暴的处理：提取 <body> 内容或保留原文（由于是 HTML，AI 可以理解）
    return content;
  }

  private walkSync(dir: string): string[] {
    let results: string[] = [];
    const list = fs.readdirSync(dir);
    list.forEach(file => {
      file = path.join(dir, file);
      const stat = fs.statSync(file);
      if (stat && stat.isDirectory()) {
        results = results.concat(this.walkSync(file));
      } else {
        results.push(file);
      }
    });
    return results;
  }
}
