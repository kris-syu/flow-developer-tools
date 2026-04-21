// test-m4-error.js
import { spawn } from 'node:child_process';

async function sendRequest(serverProcess, method, params = {}) {
  const request = {
    jsonrpc: '2.0',
    id: Math.floor(Math.random() * 1000),
    method,
    params
  };

  return new Promise((resolve, reject) => {
    let responseData = '';
    const onData = (data) => {
      responseData += data.toString();
      if (responseData.includes('\n')) {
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
      }
    };

    serverProcess.stdout.on('data', onData);
    serverProcess.stdin.write(JSON.stringify(request) + '\n');
  });
}

async function runM4Test() {
  const server = spawn('npx', ['tsx', 'src/index.ts'], {
    env: { ...process.env, PDE_TIMEOUT_MS: '15000' }
  });

  try {
    await new Promise(resolve => setTimeout(resolve, 3000));

    // 构造会触发 Rhino 错误的 payload (nonExistentVar is NOT defined)
    const errorCode = `
/**
 * Test ES6 Code with error
 */
const greeting = "Hello";
console.log(greeting); 
// 下面这行会触发 Rhino 错误
java.lang.System.out.println(thisIsAMissingVariable); 
    `;

    console.log('🚀 发送 push_to_pde 请求 (包含故意制造的错误)...');
    
    const response = await sendRequest(server, 'tools/call', {
      name: 'push_to_pde',
      arguments: {
        resourceUri: 'mcp://pde-scripts/商品預售預購維護及排程/表單/商品主檔同步/postJavaScript.js',
        code: errorCode,
        clearCacheAfterPush: false,
        dryRun: false
      }
    });

    console.log('\n--- MCP Server 原始返回 (JSON) ---');
    console.log(JSON.stringify(response, null, 2));

    if (response.result && response.result.isError) {
      console.log('\n✅ 测试通过：检测到结构化错误。');
    } else {
      console.log('\n❌ 测试未按预期返回错误。');
    }

  } catch (e) {
    console.error('测试异常:', e);
  } finally {
    server.kill();
    process.exit();
  }
}

runM4Test();
