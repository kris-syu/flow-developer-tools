import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";

const STATE_FILE = "/Users/kristian/Developer/workspace/mcp-server-v2/.logs_state.json";

export const searchLogsTool = {
  name: "search_logs",
  description: "[运行时] 查询与过滤 Agentflow 运行时日志（PASE, Tomcat, WebAgenda）。支持绝对行号、行号范围提取、获取最新行数、增量记忆位置、时间过滤及净化排版。",
  schema: {
    source: z.enum(["pase", "tomcat_catalina", "tomcat_localhost", "web_agenda"])
      .describe("日志来源：\n- pase: PASE.log\n- tomcat_catalina: catalina.log\n- tomcat_localhost: localhost.log\n- web_agenda: WebAgenda.log"),
    action: z.enum(["query", "status"]).optional().default("query")
      .describe("操作类型：\n- query: 检索日志内容\n- status: 仅获取文件总行数、大小及修改时间（用于轻量探测）"),
    startLine: z.number().optional().describe("指定起始行号 (1-indexed)"),
    endLine: z.number().optional().describe("指定结束行号 (1-indexed)"),
    tailLines: z.number().optional().default(50).describe("返回最后 N 行日志。若指定了 startLine/endLine 或 sinceLast，此参数失效。"),
    keyword: z.string().optional().describe("过滤关键字。可使用普通文本或正则表达式。"),
    timeRangeSeconds: z.number().optional().describe("仅检索近 N 秒内产生的日志"),
    sinceLast: z.boolean().optional().default(false).describe("仅检索自上一次查询以来的新日志（自动记忆与更新最后行数/字节偏移量指针）"),
    clean: z.boolean().optional().default(true).describe("是否净化杂乱的日志头部（去除线程号、长类路径等，保留时间与主要信息）"),
    maxResults: z.number().optional().default(50).describe("最大匹配结果返回数（默认 50 行，硬上限 500 行，以防 Token 爆满）"),
    contextLines: z.number().optional().default(0).describe("关键字行匹配时，显示其上下 contextLines 行的上下文（如 grep -C）")
  }
};

interface LogState {
  ino: number;
  lastByte: number;
  lastLine: number;
}

// 缓存状态加载/保存
function loadState(): Record<string, LogState> {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8"));
    }
  } catch (e) {
    console.error("加载日志记忆状态失败:", e);
  }
  return {};
}

function saveState(state: Record<string, LogState>) {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf-8");
  } catch (e) {
    console.error("保存日志记忆状态失败:", e);
  }
}

// 获取具体物理日志文件路径
function getLogPath(source: string): string {
  const tomcatLogDir = "/Users/kristian/Sites/tomcat-9.0.100/logs";
  
  if (source === "pase") {
    return "/Users/kristian/Developer/pase/log/PASE.log";
  }
  if (source === "web_agenda") {
    return "/Users/kristian/Sites/tomcat-9.0.100/webapps/WebAgenda/WEB-INF/log/WebAgenda.log";
  }
  
  const prefix = source === "tomcat_catalina" ? "catalina." : "localhost.";
  if (!fs.existsSync(tomcatLogDir)) return "";
  
  const files = fs.readdirSync(tomcatLogDir)
    .filter(f => f.startsWith(prefix) && f.endsWith(".log"))
    .map(f => ({ name: f, path: path.join(tomcatLogDir, f), stat: fs.statSync(path.join(tomcatLogDir, f)) }))
    .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
    
  return files.length > 0 ? files[0].path : "";
}

// 解析日志行的时间戳
const months: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
};

function parseLogTime(line: string, source: string): Date | null {
  try {
    if (source === "pase") {
      // e.g. "13:37:29:350" or "     [java] 13:37:29:350"
      const match = line.match(/(?:\[java\]\s*)?(\d{2}):(\d{2}):(\d{2}):(\d{3})/);
      if (match) {
        const d = new Date();
        d.setHours(parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10), parseInt(match[4], 10));
        // 时钟滚动处理 (跨天补偿)
        if (d.getTime() > Date.now() + 60000) {
          d.setDate(d.getDate() - 1);
        }
        return d;
      }
    } else if (source === "web_agenda") {
      // e.g. "2026-05-27 13:11:35"
      const match = line.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
      if (match) {
        return new Date(
          parseInt(match[1], 10),
          parseInt(match[2], 10) - 1,
          parseInt(match[3], 10),
          parseInt(match[4], 10),
          parseInt(match[5], 10),
          parseInt(match[6], 10)
        );
      }
    } else if (source === "tomcat_catalina" || source === "tomcat_localhost") {
      // e.g. "27-May-2026 12:51:15.360"
      const match = line.match(/^(\d{2})-([a-zA-Z]{3})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})/);
      if (match) {
        const month = months[match[2]];
        if (month !== undefined) {
          return new Date(
            parseInt(match[3], 10),
            month,
            parseInt(match[1], 10),
            parseInt(match[4], 10),
            parseInt(match[5], 10),
            parseInt(match[6], 10),
            parseInt(match[7], 10)
          );
        }
      }
    }
  } catch (e) {}
  return null;
}

// 净化过滤冗长的日志前缀
function cleanLogLine(line: string, source: string): string {
  if (source === "pase") {
    // 移除 [java], 线程ID，连接详情，例如：
    // "[java] 16:07:46:866 INFO  [1779782866857][RMI TCP Connection(551)-127.0.0.1]- 启动"
    // 变成 "16:07:46:866 INFO 启动"
    return line.replace(/^\s*(?:\[java\]\s*)?(\d{2}:\d{2}:\d{2}:\d{3})\s+([A-Z]+)\s+\[\d+\]\[[^\]]+\]-\s*(.*)$/, "$1 $2 $3");
  }
  if (source === "web_agenda") {
    // 移除 []，类名，包路径及源码行号，例如：
    // "2026-05-27 13:11:35 [] [INFO] com.flowring.struts.webapp.eform.eformAction.execute(eformAction.java:250) - Start"
    // 变成 "2026-05-27 13:11:35 INFO Start"
    return line.replace(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+\[\]\s+\[([A-Z]+)\]\s+[\w\.\$]+\([\w\.]+\.java:\d+\)\s+-\s*(.*)$/, "$1 $2 $3");
  }
  if (source === "tomcat_catalina" || source === "tomcat_localhost") {
    // 移除线程名，类路径，例如：
    // "27-May-2026 12:51:15.360 信息 [main] org.apache.catalina.startup.Catalina.start [32269]毫秒后服务器启动"
    // 变成 "27-May-2026 12:51:15.360 信息 [32269]毫秒后服务器启动"
    return line.replace(/^(\d{2}-[a-zA-Z]{3}-\d{4}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+([^\s]+)\s+\[[^\]]+\]\s+[\w\.]+\s*(.*)$/, "$1 $2 $3");
  }
  return line;
}

export async function executeSearchLogs(params: any) {
  const {
    source,
    action,
    startLine,
    endLine,
    tailLines,
    keyword,
    timeRangeSeconds,
    sinceLast,
    clean,
    maxResults,
    contextLines
  } = params;

  const filePath = getLogPath(source);
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      content: [{ type: "text" as const, text: `❌ 错误: 未找到该日志源的物理文件: ${source}` }],
      isError: true
    };
  }

  const stat = fs.statSync(filePath);
  const currentIno = stat.ino;
  const currentSize = stat.size;

  // 1. 处理 status 操作
  if (action === "status") {
    // 统计文件总行数
    let totalLines = 0;
    try {
      const rl = readline.createInterface({
        input: fs.createReadStream(filePath),
        crlfDelay: Infinity
      });
      for await (const _ of rl) {
        totalLines++;
      }
    } catch (e) {}

    return {
      content: [{
        type: "text" as const,
        text: `文件路径: ${filePath}\n当前大小: ${(currentSize / 1024).toFixed(2)} KB (${currentSize} 字节)\n总行数: ${totalLines}\n最后修改: ${stat.mtime.toLocaleString()}`
      }]
    };
  }

  // 2. 处理 query 操作
  const stateCache = loadState();
  const fileState = stateCache[source];

  let startByte = 0;
  let startLineNum = 1;
  let hasValidState = false;

  // 滚动判定：ino 改变，或者文件缩水，重置指针为 0
  if (sinceLast && fileState) {
    if (fileState.ino === currentIno && currentSize >= fileState.lastByte) {
      startByte = fileState.lastByte;
      startLineNum = fileState.lastLine + 1;
      hasValidState = true;
    }
  }

  const lines: { num: number; raw: string; clean: string; time: Date | null }[] = [];
  let totalProcessedLines = startLineNum - 1;

  try {
    const stream = fs.createReadStream(filePath, { start: startByte });
    const rl = readline.createInterface({
      input: stream,
      crlfDelay: Infinity
    });

    let lastTime: Date | null = null;

    for await (const line of rl) {
      totalProcessedLines++;
      
      const pTime = parseLogTime(line, source);
      if (pTime) lastTime = pTime;

      lines.push({
        num: totalProcessedLines,
        raw: line,
        clean: clean ? cleanLogLine(line, source) : line,
        time: lastTime
      });
    }
  } catch (e: any) {
    return {
      content: [{ type: "text" as const, text: `❌ 读取日志失败: ${e.message}` }],
      isError: true
    };
  }

  // 3. 过滤逻辑
  let filtered = lines;

  // A. 行号范围过滤 (startLine / endLine)
  if (startLine !== undefined || endLine !== undefined) {
    filtered = filtered.filter(l => {
      if (startLine !== undefined && l.num < startLine) return false;
      if (endLine !== undefined && l.num > endLine) return false;
      return true;
    });
  }

  // B. 时间范围过滤 (timeRangeSeconds)
  if (timeRangeSeconds !== undefined) {
    const boundary = Date.now() - timeRangeSeconds * 1000;
    filtered = filtered.filter(l => {
      if (!l.time) return false; // 无法解析时间戳的行自动忽略
      return l.time.getTime() >= boundary;
    });
  }

  // C. 关键字过滤 + Context Lines
  const safeMaxResults = Math.min(maxResults !== undefined ? maxResults : 50, 500);
  let finalLines: string[] = [];
  
  if (keyword) {
    const regex = new RegExp(keyword, "i");
    const matchedIndices: number[] = [];

    // 寻找匹配行的索引
    for (let i = 0; i < filtered.length; i++) {
      if (regex.test(filtered[i].clean) || regex.test(filtered[i].raw)) {
        matchedIndices.push(i);
      }
    }

    // 限制匹配项数目 (使用 safeMaxResults)
    let targets = matchedIndices;
    if (targets.length > safeMaxResults) {
      targets = targets.slice(-safeMaxResults);
    }

    // 合并输出集合并带上 Context
    const outputSet = new Set<number>();
    for (const idx of targets) {
      const start = Math.max(0, idx - contextLines);
      const end = Math.min(filtered.length - 1, idx + contextLines);
      for (let j = start; j <= end; j++) {
        outputSet.add(j);
      }
    }

    // 按行号排序输出
    const sortedIndices = Array.from(outputSet).sort((a, b) => a - b);
    let lastIdx = -2;
    for (const idx of sortedIndices) {
      if (idx > lastIdx + 1 && lastIdx !== -2) {
        finalLines.push("---"); // 上下文分界符
      }
      const item = filtered[idx];
      finalLines.push(`[Line ${item.num}] ${item.clean}`);
      lastIdx = idx;
    }
  } else {
    // 无关键字，根据 tailLines 截取尾部
    let outputLines = filtered;
    
    // 如果不是行号范围，且不是有效的增量读取，则应用尾部截取
    if (startLine === undefined && endLine === undefined) {
      if (!sinceLast || !hasValidState) {
        outputLines = filtered.slice(-tailLines);
      }
    }
    
    // 限制最后结果数 (使用 safeMaxResults)
    if (outputLines.length > safeMaxResults) {
      outputLines = outputLines.slice(-safeMaxResults);
    }

    finalLines = outputLines.map(l => `[Line ${l.num}] ${l.clean}`);
  }

  // D. 如果是 sinceLast 增量查询，保存状态到 json 文件中
  if (sinceLast) {
    stateCache[source] = {
      ino: currentIno,
      lastByte: currentSize,
      lastLine: totalProcessedLines
    };
    saveState(stateCache);
  }

  return {
    content: [{
      type: "text" as const,
      text: finalLines.length > 0 ? finalLines.join("\n") : "(no logs match the criteria)"
    }]
  };
}
