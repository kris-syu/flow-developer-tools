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
  const result = babel.transformSync(code, {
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

  return result.code.replace(/['"]use strict['"];?\s*/g, "");
}