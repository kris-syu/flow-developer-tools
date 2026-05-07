import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import * as process from "node:process";

const join = path.join;

const STATUS_FILE = ".mcp_build_status";
const LOCK_FILE = `mcp_build_lock_${process.pid}`; // Unique per process session? No, we want to know if ANOTHER process is building.

// Better strategy: Use a common lock file but store the PID of the process that created it.
const GLOBAL_LOCK_FILE = join(os.tmpdir(), "agentflow_mcp_build.lock");

export class BuildGuard {
  private statusPath: string;
  private lockPath: string;

  constructor(serverRoot: string) {
    this.statusPath = join(serverRoot, STATUS_FILE);
    // Use project-specific lock in tmp to avoid cross-project conflicts but ensure cleanup on reboot
    const projectHash = Buffer.from(serverRoot).toString("hex").slice(-8);
    this.lockPath = join(os.tmpdir(), `af_mcp_${projectHash}.lock`);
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
    // Write current PID to the lock file
    fs.writeFileSync(this.lockPath, String(process.pid));
  }

  unlock() {
    if (this.isLockedByMe() || !this.isProcessRunning(this.getLockPid())) {
        if (fs.existsSync(this.lockPath)) {
            try { fs.unlinkSync(this.lockPath); } catch(e) {}
        }
    }
  }

  private getLockPid(): number {
    if (!fs.existsSync(this.lockPath)) return -1;
    try {
      return parseInt(fs.readFileSync(this.lockPath, "utf-8"), 10);
    } catch (e) {
      return -1;
    }
  }

  private isProcessRunning(pid: number): boolean {
    if (pid <= 0) return false;
    try {
      process.kill(pid, 0); // Signal 0 checks for existence
      return true;
    } catch (e) {
      return false;
    }
  }

  private isLockedByMe(): boolean {
    return this.getLockPid() === process.pid;
  }

  isLocked() {
    const pid = this.getLockPid();
    return pid !== -1 && pid !== process.pid && this.isProcessRunning(pid);
  }

  check() {
    const lockPid = this.getLockPid();
    if (lockPid !== -1 && lockPid !== process.pid && this.isProcessRunning(lockPid)) {
      throw new Error(
        "🚨 系统当前处于【重启锁定模式】 (由 PID: " + lockPid + " 锁定)。\n\n" +
        "由于最近执行了 rebuild 或构建正在进行，当前进程已停止服务以防干扰。\n" +
        "1. 请在构建完成后点击 IDE 侧边栏的「Refresh」按钮重启服务器。\n" +
        "2. 若确认 PID " + lockPid + " 已挂起或无效，刷新操作将自动清除该锁并恢复服务。"
      );
    }

    if (fs.existsSync(this.statusPath)) {
      const data = JSON.parse(fs.readFileSync(this.statusPath, "utf-8"));
      throw new Error(`🚫 MCP Server 处于构建失败状态，拒绝提供服务。\n失败原因: ${data.error}\n时间: ${data.timestamp}\n\n请尝试再次执行 rebuild_server 修复，或手动检查代码。`);
    }
  }
}
