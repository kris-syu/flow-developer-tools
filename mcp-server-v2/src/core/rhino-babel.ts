// src/core/rhino-babel.ts
import * as babel from "@babel/core";

/**
 * 将 ES6+ 代码转译为符合 Rhino 1.7 (ES3) 规范的代码
 * 
 * 处理重点：
 * 1. 降级 ES6+ 语法 (const/let, arrow functions, destructuring, etc.)
 * 2. 转换保留字属性访问 (obj.delete() -> obj["delete"]())
 * 3. 移除 ES 模块语法 (import/export)
 */
export function rhinoTranspile(code: string): string {
  const result = babel.transformSync(code, {
    presets: [
      ["@babel/preset-env", {
        targets: { ie: "6" }, // ES3 目标
        modules: false,
        loose: true
      }]
    ],
    plugins: [
      // 转换保留字属性访问
      "@babel/plugin-transform-member-expression-literals",
      "@babel/plugin-transform-property-literals",
      // 转换 ES6 模块为简单函数包装 (或直接移除)
      ["@babel/plugin-transform-modules-commonjs", { strict: false }]
    ],
    generatorOpts: {
      comments: false,
      minified: false
    }
  });

  if (!result || !result.code) {
    throw new Error("Babel transpile failed: Empty result");
  }

  return result.code;
}
