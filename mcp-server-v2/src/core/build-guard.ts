// src/core/build-guard.ts
import * as fs from "node:fs";
import { join } from "node:path";

const STATUS_FILE = ".mcp_build_status";
const LOCK_FILE = ".mcp_restart_lock";

export class BuildGuard {
  private statusPath: string;
  private lockPath: string;

  constructor(serverRoot: string) {
    this.statusPath = join(serverRoot, STATUS_FILE);
    this.lockPath = join(serverRoot, LOCK_FILE);
  }

  markFailed(error: string) {
    fs.writeFileSync(this.statusPath, JSON.stringify({
      status: "failed",
      error,
      timestamp: new Date().toISOString()
    }, null, 2));
  }

  markSuccess() {
    if (fs.existsSync(this.statusPath)) {
      fs.unlinkSync(this.statusPath);
    }
    this.unlock();
  }

  lock() {
    fs.writeFileSync(this.lockPath, "LOCKED");
  }

  unlock() {
    if (fs.existsSync(this.lockPath)) {
      fs.unlinkSync(this.lockPath);
    }
  }

  isLocked() {
    return fs.existsSync(this.lockPath);
  }

  check() {
    if (fs.existsSync(this.lockPath)) {
      throw new Error(
        "🚨 系统当前处于【重启锁定模式】。\n\n" +
        "由于最近执行了 rebuild 或构建正在进行，当前进程已停止服务。\n" +
        "请在构建完成后点击 IDE 侧边栏的「Refresh」按钮重启服务器。"
      );
    }

    if (fs.existsSync(this.statusPath)) {
      const data = JSON.parse(fs.readFileSync(this.statusPath, "utf-8"));
      throw new Error(`🚫 MCP Server 处于构建失败状态，拒绝提供服务。\n失败原因: ${data.error}\n时间: ${data.timestamp}\n\n请尝试再次执行 rebuild_server 修复，或手动检查代码。`);
    }
  }
}
