// verify-es6-mapping.js
import { transpileForRhino } from './src/transpiler/rhino-babel.js';
import { parseRhinoError } from './src/error-parser/java-error.js';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

async function testSourceMapMapping() {
  console.log('🧪 启动 ES6 行号反溯验证...');

  // 1. 构造具有物理行号差的 ES6 代码
  const es6Code = `/**
 * 多行注释占用
 * 增加行号偏移
 */
const a = 1;         // Line 5
const b = 2;         // Line 6
throw new Error("BOOM"); // Line 7
`;

  const uri = 'mcp://pde-scripts/Test/Form/TestNode/onSave.js';
  const transpiled = await transpileForRhino(es6Code, {
    sourceMap: true,
    sourceUri: uri
  });

  // 2. 模拟存储 Source Map
  const tempMapDir = path.join(process.cwd(), '.mcp_metadata/sourcemaps');
  await fs.mkdir(tempMapDir, { recursive: true });
  const tempMapPath = path.join(tempMapDir, 'test-mapping.js.map');
  await fs.writeFile(tempMapPath, JSON.stringify(transpiled.sourceMap));

  // 3. 构造模拟的 Rhino 报错字符串
  // Babel 转译后通常会在头部插入 "use strict"; 并对 throw 进行处理
  // 让我们找出转译后 throw 所在的行号
  const es3Lines = transpiled.transpiledCode.split('\n');
  const es3FaultLine = es3Lines.findIndex(l => l.includes('throw new Error("BOOM")')) + 1;

  const mockRhinoOutput = `org.mozilla.javascript.JavaScriptException: Error: BOOM (script#1)#${es3FaultLine}`;

  console.log(`\n🚀 模拟报错信息: ${mockRhinoOutput}`);
  console.log(`📍 报错落在 ES3 第 ${es3FaultLine} 行: "${es3Lines[es3FaultLine - 1].trim()}"`);

  // 4. 执行解析
  const result = await parseRhinoError(
    mockRhinoOutput,
    es6Code,
    transpiled.transpiledCode,
    tempMapPath
  );

  console.log('\n--- 解析反溯结果 ---');
  if (result && result.sourceMapResolved) {
    console.log(`✅ 反溯成功！`);
    console.log(`   ES6 源代码行号: ${result.es6FaultLine}`);
    console.log(`   ES6 上下文详情:\n${result.es6FaultContext}`);
    
    // 验证逻辑
    if (result.es6FaultLine === 7) {
      console.log('\n🎉 [SUCCESS] 成功映射回 ES6 第 7 行（throw 语句位置）。');
    } else {
      console.log(`\n❌ [FAILED] 行号映射错误，期望 7，实际得到 ${result.es6FaultLine}`);
    }
  } else {
    console.log('❌ 反溯失败');
  }

  // 清理
  await fs.unlink(tempMapPath);
}

testSourceMapMapping().catch(console.error);
