import { z } from "zod";

export const startWorkflowTool = {
  name: "start_workflow",
  description: "[运行时: PASE] 启动新流程实例",
  schema: {
    prjId: z.string().describe("专案 ID"),
    flowName: z.string().describe("流程定义名称"),
    initDataMap: z.record(z.any()).optional().describe("初始数据 Map")
  }
};

export async function executeStartWorkflow(params: any, bridge: any) {
  const code = `return ServerAPI.getWorkflowManager().startProcess(${JSON.stringify(params.prjId)}, ${JSON.stringify(params.flowName)}, ${JSON.stringify(params.initDataMap || {})}).getTaskId();`;
  const res = await bridge.execute(code, "pase");
  return {
    content: [{
      type: "text" as const,
      text: res.success ? `🚀 流程已启动, RootTaskID: ${res.value}` : `❌ 启动失败: ${res.error?.message}`
    }]
  };
}
