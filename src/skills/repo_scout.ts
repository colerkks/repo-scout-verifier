import fs from "node:fs";
import path from "node:path";

export type PM = "pnpm" | "yarn" | "npm" | "uv" | "poetry" | "pip";

export type CommandSet = {
  packageManager?: PM;
  format?: string;
  lint?: string;
  typecheck?: string;
  test?: string;
  build?: string;
  // 证据与置信度
  evidence: Record<string, { source: string; certainty: number }>;
};

function exists(p: string) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function readText(p: string) {
  return fs.readFileSync(p, "utf-8");
}

function detectNodePM(cwd: string): PM {
  if (exists(path.join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (exists(path.join(cwd, "yarn.lock"))) return "yarn";
  if (exists(path.join(cwd, "package-lock.json"))) return "npm";
  return "npm";
}

function detectPythonPM(cwd: string): PM | undefined {
  if (exists(path.join(cwd, "uv.lock"))) return "uv";
  if (exists(path.join(cwd, "poetry.lock"))) return "poetry";
  if (exists(path.join(cwd, "Pipfile.lock"))) return "pip";
  if (exists(path.join(cwd, "requirements.txt"))) return "pip";
  return undefined;
}

function pmRun(pm: PM, script: string) {
  if (pm === "pnpm") return `pnpm -s ${script}`;
  if (pm === "yarn") return `yarn -s ${script}`;
  if (pm === "npm") return `npm run -s ${script}`;
  return script;
}

function parsePackageJsonScripts(cwd: string): Record<string, string> | null {
  const p = path.join(cwd, "package.json");
  if (!exists(p)) return null;
  try {
    const j = JSON.parse(readText(p));
    return (j.scripts ?? null) as Record<string, string> | null;
  } catch {
    return null;
  }
}

function pickFromScripts(
  pm: PM,
  scripts: Record<string, string>,
  cmd: CommandSet,
) {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(scripts, k);

  const pick = (
    kind: keyof Omit<CommandSet, "evidence" | "packageManager">,
    keys: string[],
  ) => {
    const key = keys.find(has);
    if (!key) return;
    const run = pmRun(pm, key);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (cmd as Record<string, unknown>)[kind as string] = run;
    cmd.evidence[kind as string] = {
      source: `package.json#scripts.${key}`,
      certainty: 0.95,
    };
  };

  pick("format", ["format", "fmt", "prettier"]);
  pick("lint", ["lint", "eslint"]);
  pick("typecheck", ["typecheck", "tsc"]);
  pick("test", ["test", "unit", "test:unit"]);
  pick("build", ["build"]);
}

function parseMakefileTargets(cwd: string): Set<string> {
  const p = path.join(cwd, "Makefile");
  if (!exists(p)) return new Set();
  const text = readText(p);
  const targets = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([a-zA-Z0-9_\-.]+)\s*:/);
    if (m) targets.add(m[1]);
  }
  return targets;
}

function extractFromReadme(cwd: string): string[] {
  const candidates = ["README.md", "readme.md", "README.MD"];
  const p = candidates.map((f) => path.join(cwd, f)).find(exists);
  if (!p) return [];
  const text = readText(p);
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // 提取看起来像命令的行（非常克制）
  const re = /^(pnpm|npm|yarn|npx|pytest|python|poetry|uv|make)\b.+/;
  return lines.filter((l) => re.test(l)).slice(0, 50);
}

export type RepoMap = {
  hasPackageJson: boolean;
  hasPyproject: boolean;
  hasMakefile: boolean;
  nodePM?: PM;
  pyPM?: PM;
  files: string[];
};

export async function repoScout(
  cwd: string,
): Promise<{ commands: CommandSet; risks: string[]; repoMap: RepoMap }> {
  const commands: CommandSet = { evidence: {} };
  const risks: string[] = [];

  const hasPkg = exists(path.join(cwd, "package.json"));
  const hasPy = exists(path.join(cwd, "pyproject.toml"));

  // Makefile 强证据优先
  const targets = parseMakefileTargets(cwd);
  const hasMake = targets.size > 0;

  // 判定包管理器
  const nodePM = hasPkg ? detectNodePM(cwd) : undefined;
  const pyPM = hasPy ? detectPythonPM(cwd) : undefined;

  // 1) Makefile targets（强证据）
  if (hasMake) {
    const pickMake = (
      k: keyof Omit<CommandSet, "evidence" | "packageManager">,
      t: string,
    ) => {
      if (targets.has(t)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (commands as Record<string, unknown>)[k as string] = `make ${t}`;
        commands.evidence[k as string] = {
          source: `Makefile#target:${t}`,
          certainty: 0.98,
        };
      }
    };
    pickMake("test", "test");
    pickMake("lint", "lint");
    pickMake("format", "format");
    pickMake("typecheck", "typecheck");
    pickMake("build", "build");
  }

  // 2) package.json scripts（强证据）
  if (hasPkg && nodePM) {
    commands.packageManager = nodePM;
    const scripts = parsePackageJsonScripts(cwd);
    if (scripts) pickFromScripts(nodePM, scripts, commands);
  }

  // 3) pyproject.toml（这里先不解析 TOML，先用"存在性推断" + 轻量默认）
  // 你后面可以换成 @iarna/toml 做严谨解析，但 MVP 先跑通。
  if (hasPy) {
    commands.packageManager = commands.packageManager ?? pyPM;
    // 如果 repo 明显是 python（存在 pyproject），提供保守默认（低一点 certainty）
    if (!commands.test) {
      commands.test =
        pyPM === "poetry"
          ? "poetry run pytest -q"
          : pyPM === "uv"
            ? "uv run pytest -q"
            : "pytest -q";
      commands.evidence.test = {
        source: "pyproject.toml#inferred",
        certainty: 0.7,
      };
    }
    if (!commands.lint) {
      commands.lint =
        pyPM === "poetry"
          ? "poetry run ruff check ."
          : pyPM === "uv"
            ? "uv run ruff check ."
            : "ruff check .";
      commands.evidence.lint = {
        source: "pyproject.toml#inferred",
        certainty: 0.65,
      };
    }
    if (!commands.format) {
      commands.format =
        pyPM === "poetry"
          ? "poetry run ruff format ."
          : pyPM === "uv"
            ? "uv run ruff format ."
            : "ruff format .";
      commands.evidence.format = {
        source: "pyproject.toml#inferred",
        certainty: 0.6,
      };
    }
  }

  // 4) README fallback（弱证据）
  const readmeCmds = extractFromReadme(cwd);
  if (readmeCmds.length) {
    // 只在关键命令缺失时填补
    const fill = (
      kind: keyof Omit<CommandSet, "evidence" | "packageManager">,
      keywords: string[],
    ) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if ((commands as Record<string, unknown>)[kind as string]) return;
      const line = readmeCmds.find((l) => keywords.some((k) => l.includes(k)));
      if (!line) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (commands as Record<string, unknown>)[kind as string] = line;
      commands.evidence[kind as string] = {
        source: "README#regex",
        certainty: 0.45,
      };
    };
    fill("test", ["test", "pytest"]);
    fill("lint", ["lint", "ruff", "eslint"]);
    fill("format", ["format", "prettier", "black", "ruff format"]);
    fill("build", ["build"]);
  }

  // 风险提示（很重要：决定你的工具"可信"）
  if (!commands.test) risks.push("No test command found (low confidence).");
  if (
    commands.evidence.test?.certainty &&
    commands.evidence.test.certainty < 0.6
  ) {
    risks.push("Test command inferred from weak evidence.");
  }

  // repoMap 先做最小：识别语言栈与关键文件
  const repoMap: RepoMap = {
    hasPackageJson: hasPkg,
    hasPyproject: hasPy,
    hasMakefile: hasMake,
    nodePM,
    pyPM,
    files: fs.readdirSync(cwd),
  };

  return { commands, risks, repoMap };
}

export default repoScout;
