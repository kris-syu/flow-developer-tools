// src/core/rhino-babel.ts
import * as babel from "@babel/core";
import memberExpr from "@babel/plugin-transform-member-expression-literals";
import propertyLiterals from "@babel/plugin-transform-property-literals";
import commonjs from "@babel/plugin-transform-modules-commonjs";
import presetEnv from "@babel/preset-env";

/**
 * 将 ES6+ 代码转译为符合 Rhino 1.7 (ES3) 规范的代码
 */
export function rhinoTranspile(code: string): string {
  // 1. Pre-process: Handle non-standard directives (#include, loadLibrary as directive)
  // These would crash Babel's parser.
  const directives: string[] = [];
  let processedCode = code.replace(/^[ \t]*(#include|loadLibrary)[ \t]+([^;\n]+);?/gm, (match, type, lib) => {
    const id = `__AF_DIRECTIVE_${directives.length}__`;
    directives.push(match.trim());
    return `//${id}`;
  });

  const result = babel.transformSync(processedCode, {
    presets: [
      [presetEnv, {
        targets: { ie: "6" },
        modules: false,
        loose: true
      }]
    ],
    plugins: [
      memberExpr,
      propertyLiterals,
      [commonjs, { strict: false }]
    ],
    generatorOpts: {
      comments: true,
      minified: false
    },
    sourceType: "script",
    sourceMaps: false,
    parserOpts: {
      allowReturnOutsideFunction: true
    }
  });

  if (!result || !result.code) {
    throw new Error("Babel transpile failed: Empty result");
  }

  let finalCode = result.code.replace(/['"]use strict['"];?\s*/g, "");

  // 2. Post-process: Restore directives
  directives.forEach((d, i) => {
    finalCode = finalCode.replace(`//__AF_DIRECTIVE_${i}__`, d);
  });

  return finalCode;
}