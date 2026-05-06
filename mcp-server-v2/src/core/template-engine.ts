// src/core/template-engine.ts
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class TemplateEngine {
  private cache = new Map<string, string>();
  private templatesDir: string;

  constructor(templatesDir?: string) {
    this.templatesDir = templatesDir || path.resolve(__dirname, "../templates");
  }

  render(templateName: string, vars: Record<string, string>): string {
    const source = this.loadTemplate(templateName);
    let rendered = source;
    for (const [key, value] of Object.entries(vars)) {
      const escaped = this.escapeForTemplate(value);
      rendered = rendered.replaceAll(`{{${key}}}`, escaped);
    }

    const remaining = rendered.match(/\{\{[A-Z_]+\}\}/g);
    if (remaining) {
      throw new Error(`Template "${templateName}" has unreplaced placeholders: ${remaining.join(", ")}`);
    }

    return rendered;
  }

  getRaw(templateName: string): string {
    return this.loadTemplate(templateName);
  }

  private loadTemplate(templateName: string): string {
    if (this.cache.has(templateName)) return this.cache.get(templateName)!;

    const filePath = path.join(this.templatesDir, templateName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Template file not found: ${filePath}`);
    }

    const content = fs.readFileSync(filePath, "utf-8");
    this.cache.set(templateName, content);
    return content;
  }

  private escapeForTemplate(value: string): string {
    return value
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n");
  }
}

// Keep renderTemplate as a functional wrapper for compatibility if needed
export function renderTemplate(templateName: string, vars: Record<string, string>): string {
  const engine = new TemplateEngine();
  return engine.render(templateName, vars);
}
