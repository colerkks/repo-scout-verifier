import { spawn } from "node:child_process";
import { platform } from "node:os";

const IS_WINDOWS = platform() === "win32";

const ALLOW_CMDS = new Set([
  "npm",
  "pnpm",
  "yarn",
  "npx",
  "python",
  "pytest",
  "poetry",
  "uv",
  "make",
  "git",
  "node",
  "tsc",
  "eslint",
  "prettier",
  "ruff",
  "black",
  "mypy",
]);

// 额外拒绝一些高危模式（极简但有效）
const DENY_PATTERNS: RegExp[] = [
  /\brm\s+-rf\b/i,
  /\brm\s+-fr\b/i,
  /\bdel\s+\/f/i,
  /\bmkfs\b/i,
  // eslint-disable-next-line no-useless-escape
  /:\s*\(\)\s*\{\s*:\|:\&\s*\}\s*;\s*:/, // fork bomb
  /\bcurl\b.*\|\s*(sh|bash|zsh)/i,
  /\bwget\b.*\|\s*(sh|bash|zsh)/i,
  />\s*\/dev\/null.*rm/i,
  /sudo\s+rm/i,
  /:\{\}/i, // bash fork bomb variant
];

export class ShellError extends Error {
  constructor(
    message: string,
    public readonly code: number,
    public readonly stdout: string,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "ShellError";
  }
}

export async function runShell(
  commandLine: string,
  cwd: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  // 安全检查：拒绝危险模式
  for (const re of DENY_PATTERNS) {
    if (re.test(commandLine)) {
      throw new Error(`Denied by safety rule: ${re}`);
    }
  }

  const [cmd, ...args] = splitArgs(commandLine);
  if (!cmd || !ALLOW_CMDS.has(cmd)) {
    throw new Error(
      `Command not allowed: ${cmd}. Allowed commands: ${Array.from(ALLOW_CMDS).join(", ")}`,
    );
  }

  return await new Promise((resolve, reject) => {
    // Use shell: true on Windows to handle .cmd files (npm, npx, etc.)
    // On Unix, we can use shell: false for better security
    const useShell = IS_WINDOWS;

    const p = spawn(cmd, args, { cwd, shell: useShell });
    let stdout = "";
    let stderr = "";

    p.stdout?.on("data", (d) => (stdout += d.toString()));
    p.stderr?.on("data", (d) => (stderr += d.toString()));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

// 简易参数切分（够 MVP 用；后面可换 shell-quote）
function splitArgs(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch as "'" | '"';
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export default runShell;
