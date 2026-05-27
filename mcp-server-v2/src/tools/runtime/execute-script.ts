import { z } from "zod";

export const executeScriptTool = {
  name: "execute_script",
  description: "[运行时] 在不同的 Agentflow 环境中执行 JS 代码。根据 target 自动注入匹配的运行时上下文变量。\n【注意】不同 target 的上下文真实性有所不同：\n- server: 真实 PASE 服务端环境，注入的 Server (ServerAPI) 与 MyTask (Task) 是真实的 Java 实例。\n- wfci: 真实 Tomcat 平台控制层环境，可调用 Packages.com.flowring.WebSystem 的特权接口。\n- client: Tomcat 表单模拟环境。由于脱离表单 HTTP 会话上下文，注入的 Form 和 Client 是高保真 JS Mock 代理。目前仅支持以下常用方法：\n  * Form: getValue(cmp), setValue(cmp, val), getCurrentTaskID(), getCurrentTask(), getArtInstanceID(), getArtInstance()\n  * Client: getMember(id), getCompany(id), getDepartment(id), addExeLog(msg), addInfoLog(msg)\n  若执行代码调用了其他 Form/Client 方法，在测试时会抛出 'is not a function' 错误（但在真实表单生命周期中可能是合法的）。",
  schema: {
    code: z.string().describe("要执行的 JS 代码 (支持 ES6+)"),
    target: z.enum(["server", "client", "wfci"]).describe("目标环境类型：\n- server: PASE 服务端运行时（注入 Server/MyTask）\n- client: Tomcat 表单运行时（注入 Form/Client）\n- wfci: 系统管理员控制层（注入 WFCI/WCCI/WebSystem）"),
    taskId: z.string().optional().describe("关联的任务 ID (用于 server 绑上下文, 或 client 注入 MyTask 引用)"),
    artInsId: z.string().optional().describe("表单实例 ID (用于 client)"),
  }
};

export async function executeScript(params: any, bridge: any) {
  const { code, target, taskId, artInsId } = params;

  if (target === "wfci") {
    // 1. wfci 平台控制台：直接在 Tomcat 中立的 scope 中执行，提供管理员级别的特权 API
    const res = await bridge.executeTomcat(code);
    return formatResult(res);
  }

  if (target === "server") {
    // 2. server (PASE 服务端运行时)：注入 Server (ServerAPI) 和 MyTask (MyTask)
    if (!taskId) {
      return {
        content: [{
          type: "text" as const,
          text: "❌ 错误: target 为 'server' 时，必须指定 'taskId' 参数以获取真实的流程运行上下文。"
        }],
        isError: true
      };
    }

    const jsEsc = (s: string) => JSON.stringify(s).slice(1, -1);
    
    // 在 Node.js 侧直接拼接好完整的 PASE 执行脚本，并使用 Server.updateTask(MyTask)
    const serverScript = `(function(){
      try {
        var __ret = eval(${JSON.stringify(code)});
        MyTask.setPrivateMemo('___MCP_RESULT___:' + java.lang.String.valueOf(__ret));
        Server.updateTask(MyTask);
      } catch(e) {
        MyTask.setPrivateMemo('___MCP_ERROR___:' + e.toString());
        Server.updateTask(MyTask);
      }
    })()`;
    
    // 我们在 Tomcat 侧（使用 bridge.executeTomcat）加载 WCCI 并取得当前 Task。
    // 然后调用 wcci.runScriptOnServer
    const wrappedCode = `(function(){
      try {
        var taskId = "${jsEsc(taskId)}";
        var wcci = Packages.com.flowring.WebSystem.getWCCI();
        var task = wcci.getTask(taskId);
        if (!task) {
          return "ERROR:Task not found: " + taskId;
        }
        var originalPrivateMemo = task.getPrivateMemo();
        
        var serverScript = ${JSON.stringify(serverScript)};
          
        wcci.runScriptOnServer(serverScript, task);
        
        // 重新 get 拿到更新后的 Task 以提取值
        var updatedTask = wcci.getTask(taskId);
        var rawRes = String(updatedTask.getPrivateMemo() || "");
        
        // 还原现场并更新
        updatedTask.setPrivateMemo(originalPrivateMemo);
        wcci.updateTask(updatedTask);
        
        return rawRes;
      } catch(e) {
        return "ERROR: " + e.toString();
      }
    })()`;

    const res = await bridge.executeTomcat(wrappedCode);
    if (!res.success) {
      return formatResult(res);
    }

    const val = String(res.value || "");
    if (val.indexOf("___MCP_RESULT___:") === 0) {
      return {
        content: [{
          type: "text" as const,
          text: val.substring("___MCP_RESULT___:".length)
        }]
      };
    } else if (val.indexOf("___MCP_ERROR___:") === 0) {
      return {
        content: [{
          type: "text" as const,
          text: `❌ PASE 执行失败:\n${val.substring("___MCP_ERROR___:".length)}`
        }],
        isError: true
      };
    } else {
      return {
        content: [{
          type: "text" as const,
          text: val.startsWith("ERROR:") ? `❌ 执行错误:\n${val}` : val
        }]
      };
    }
  }

  if (target === "client") {
    // 3. client (Tomcat 表单运行时)：注入 Form (FormAPI) 和 Client (ClientAPI)
    const jsEsc = (s: string) => JSON.stringify(s).slice(1, -1);
    
    // 直接用 eval 执行用户代码，保留最后一行表达式自然作为返回值的 Rhino 行为特征
    const mockWrapper = `(function(){
      try {
        var wcci = Packages.com.flowring.WebSystem.getWCCI();
        var wfci = Packages.com.flowring.WebSystem.getWFCI();
        var taskId = "${jsEsc(taskId || "")}";
        var artInsId = "${jsEsc(artInsId || "")}";
        
        var currentTask = taskId ? wcci.getTask(taskId) : null;
        var currentArtIns = artInsId ? wcci.getArtInstance(artInsId) : null;
        
        // 1. 构造高保真 Client Mock (对齐 pe.pase.ClientAPI)
        var Client = {
          getMember: function(id) { return wcci.getMember(id); },
          addExeLog: function(msg) { wcci.addExeLog(msg); },
          addInfoLog: function(msg) { wcci.addInfoLog(msg); },
          getCompany: function(id) { return wcci.getCompany(id); },
          getDepartment: function(id) { return wcci.getDepartment(id); }
        };
        
        // 2. 构造高保真 Form Mock (对齐 pe.pase.FormAPI)
        var Form = {
          getCurrentTaskID: function() { return taskId; },
          getCurrentTask: function() { return currentTask; },
          getArtInstanceID: function() { return artInsId; },
          getArtInstance: function() { return currentArtIns; },
          getValue: function(cmpName) {
            if (currentArtIns) {
              return currentArtIns.getFieldValue(cmpName);
            }
            return null;
          },
          setValue: function(cmpName, val) {
            if (currentArtIns) {
              currentArtIns.setFieldValue(cmpName, val);
              return true;
            }
            return false;
          }
        };

        // 使用 eval 执行代码，以支持自由表达式的直接返回
        return eval(${JSON.stringify(code)});
      } catch(e) {
        return "ERROR: " + e.toString();
      }
    })()`;

    const res = await bridge.executeTomcat(mockWrapper);
    return formatResult(res);
  }

  return {
    content: [{
      type: "text" as const,
      text: "❌ 错误: 未知的 target: " + target
    }],
    isError: true
  };
}

function formatResult(res: any) {
  return {
    content: [{
      type: "text" as const,
      text: res.success ? String(res.value) : `❌ 执行失败: ${res.error?.message || JSON.stringify(res.error)}`
    }]
  };
}
