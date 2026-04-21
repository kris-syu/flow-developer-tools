// test-client.js
// 一个简单的 Node.js 脚本，用于测试 MCP Server 的 stdio 接口

import { spawn } from 'node:child_process';

/**
 * 发送 JSON-RPC 请求并等待响应
 */
async function sendRequest(serverProcess, method, params = {}) {
  const request = {
    jsonrpc: '2.0',
    id: Math.floor(Math.random() * 1000),
    method,
    params
  };

  return new Promise((resolve, reject) => {
    const onData = (data) => {
      const output = data.toString();
      // 过滤掉服务器启动时的 stderr 日志
      const lines = output.split('\n');
      for (const line of lines) {
        if (line.startsWith('{')) {
          try {
            const response = JSON.parse(line);
            if (response.id === request.id) {
              serverProcess.stdout.removeListener('data', onData);
              resolve(response);
              return;
            }
          } catch (e) {
            // 忽略非 JSON 行
          }
        }
      }
    };

    serverProcess.stdout.on('data', onData);
    serverProcess.stdin.write(JSON.stringify(request) + '\n');
  });
}

async function runTest() {
  console.log('🚀 正在启动 MCP Server...');
  
  // 启动服务器 (使用 tsx 直接运行源码)
  const server = spawn('npx', ['tsx', 'src/index.ts'], {
    env: { ...process.env, PDE_TIMEOUT_MS: '5000' },
    cwd: process.cwd()
  });

  server.stderr.on('data', (data) => {
    console.error(`[Server Log] ${data.toString().trim()}`);
  });

  try {
    // 等待服务器就绪日志
    await new Promise(resolve => setTimeout(resolve, 3000));

    console.log('\n--- 测试 1: 读取虚拟类型资源 ---');
    const res1 = await sendRequest(server, 'resources/read', {
      uri: 'mcp://pde-scripts/__types__/rhino-globals.d.ts'
    });
    if (res1.result) {
      console.log('✅ 读取成功');
      console.log('内容摘要:', res1.result.contents[0].text.substring(0, 200) + '...');
    } else {
      console.error('❌ 读取失败:', res1.error);
    }

    console.log('\n--- 测试 2: 调用 Ping 工具 ---');
    const res2 = await sendRequest(server, 'tools/call', {
      name: 'ping',
      arguments: {}
    });
    if (res2.result) {
      console.log('✅ Tool 调用成功');
      console.log('响应内容:', res2.result.content[0].text);
    } else {
      console.error('❌ Tool 调用失败:', res2.error);
    }

  } catch (error) {
    console.error('测试执行异常:', error);
  } finally {
    console.log('\n停止服务器...');
    server.kill();
    process.exit();
  }
}

runTest();
