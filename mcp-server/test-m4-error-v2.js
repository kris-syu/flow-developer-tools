// test-m4-error-v2.js
import { spawn } from 'node:child_process';

async function sendRequest(serverProcess, method, params = {}) {
  const request = { jsonrpc: '2.0', id: 555, method, params };
  return new Promise((resolve) => {
    let responseData = '';
    const onData = (data) => {
      responseData += data.toString();
      const lines = responseData.split('\n');
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i].trim();
        if (line.startsWith('{')) {
          try {
            const res = JSON.parse(line);
            if (res.id === request.id) {
              serverProcess.stdout.removeListener('data', onData);
              resolve(res);
              return;
            }
          } catch (e) {}
        }
      }
      responseData = lines[lines.length - 1];
    };
    serverProcess.stdout.on('data', onData);
    serverProcess.stdin.write(JSON.stringify(request) + '\n');
  });
}

async function runErrorTest() {
  const server = spawn('npx', ['tsx', 'src/index.ts'], {
    env: { ...process.env, PDE_TIMEOUT_MS: '15000' }
  });

  try {
    await new Promise(resolve => setTimeout(resolve, 3000));

    // 访问不存在的变量触发 Rhino EcmaError
    const errorCode = `
/**
 * ES6 Code Triggering Error
 */
const a = 1;
const b = 2;
console.log(a + b);
// 错误发生在这里
var result = undefinedObject.property;
    `;

    console.log('🚀 调用 test_rhino_code 进行错误解析测试...');
    
    const response = await sendRequest(server, 'tools/call', {
      name: 'test_rhino_code',
      arguments: { code: errorCode, targetFunc: null }
    });

    console.log('\n--- MCP Server 返回的 JSON 结果 ---');
    console.log(JSON.stringify(response, null, 2));

  } finally {
    server.kill();
    process.exit();
  }
}

runErrorTest();
