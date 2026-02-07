import { runShell } from "../bridges/mcp/tools/shell.js";

export type VerifyStep = "format" | "lint" | "typecheck" | "test" | "build";

export type VerifyResult = {
  step: VerifyStep;
  command: string;
  ok: boolean;
  code: number;
  stdoutTail: string;
  stderrTail: string;
  durationMs: number;
};

export type VerificationReport = {
  ok: boolean;
  results: VerifyResult[];
  attribution?: {
    primary?: string; // 最可能根因（短句）
    evidence?: string[]; // 证据链（diagnostics/日志片段）
  };
};

function tail(s: string, max = 2000) {
  if (s.length <= max) return s;
  return s.slice(s.length - max);
}

export async function verifierRun(
  cwd: string,
  commands: {
    format?: string;
    lint?: string;
    typecheck?: string;
    test?: string;
    build?: string;
  },
  strict = true,
  // lspDiagnosticsFn 可注入：返回当前 diagnostics（你后面接 LSP Bridge）
  lspDiagnosticsFn?: () => Promise<
    { file: string; message: string; severity: "error" | "warning" }[]
  >,
): Promise<VerificationReport> {
  const order: Array<keyof typeof commands> = [
    "format",
    "lint",
    "typecheck",
    "test",
    "build",
  ];
  const results: VerifyResult[] = [];

  for (const k of order) {
    const cmd = commands[k];
    if (!cmd) continue;

    const startTime = Date.now();
    const { code, stdout, stderr } = await runShell(cmd, cwd);
    const durationMs = Date.now() - startTime;
    const ok = code === 0;

    results.push({
      step: k as VerifyStep,
      command: cmd,
      ok,
      code,
      stdoutTail: tail(stdout),
      stderrTail: tail(stderr),
      durationMs,
    });

    if (!ok && strict) {
      const attribution = await attributeFailure(
        k as VerifyStep,
        stderr,
        lspDiagnosticsFn,
      );
      return { ok: false, results, attribution };
    }
  }

  return { ok: results.every((r) => r.ok), results };
}

async function attributeFailure(
  step: VerifyStep,
  stderr: string,
  lspDiagnosticsFn?: () => Promise<
    { file: string; message: string; severity: "error" | "warning" }[]
  >,
): Promise<VerificationReport["attribution"]> {
  // 1) LSP 证据优先（确定性最高）
  if (lspDiagnosticsFn) {
    try {
      const diags = (await lspDiagnosticsFn()).filter(
        (d) => d.severity === "error",
      );
      if (diags.length) {
        const top = diags[0];
        return {
          primary: `[LSP] ${top.file}: ${top.message}`,
          evidence: diags.slice(0, 5).map((d) => `${d.file}: ${d.message}`),
        };
      }
    } catch {
      // ignore LSP errors
    }
  }

  // 2) stderr 轻量解析（弱证据）
  const lines = stderr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines.slice(0, 15);

  // 简单规则：找典型关键字
  const hit =
    first.find((l) =>
      /error|failed|cannot|undefined|traceback|exception/i.test(l),
    ) ??
    first[0] ??
    "Unknown failure";

  return {
    primary: `[${step}] ${hit}`,
    evidence: first.slice(0, 10),
  };
}

// Helper to format a report for CLI display
export function formatReport(report: VerificationReport): string {
  const lines: string[] = [];
  lines.push("=".repeat(60));
  lines.push("VERIFICATION REPORT");
  lines.push("=".repeat(60));

  for (const result of report.results) {
    const status = result.ok ? "✓ PASS" : "✗ FAIL";
    lines.push(`\n[${status}] ${result.step}`);
    lines.push(`  Command: ${result.command}`);
    lines.push(`  Duration: ${result.durationMs}ms`);
    lines.push(`  Exit Code: ${result.code}`);

    if (!result.ok) {
      lines.push(`\n  stderr (last 500 chars):`);
      lines.push("  " + result.stderrTail.slice(-500).split("\n").join("\n  "));
    }
  }

  if (report.attribution) {
    lines.push("\n" + "=".repeat(60));
    lines.push("FAILURE ATTRIBUTION");
    lines.push("=".repeat(60));
    lines.push(`Primary: ${report.attribution.primary}`);
    if (report.attribution.evidence?.length) {
      lines.push("\nEvidence:");
      report.attribution.evidence.forEach((e, i) => {
        lines.push(`  ${i + 1}. ${e}`);
      });
    }
  }

  lines.push("\n" + "=".repeat(60));
  lines.push(`OVERALL: ${report.ok ? "✓ PASSED" : "✗ FAILED"}`);
  lines.push("=".repeat(60));

  return lines.join("\n");
}

export default verifierRun;
