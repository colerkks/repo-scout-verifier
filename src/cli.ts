#!/usr/bin/env node

import { repoScout } from "./skills/repo_scout.js";
import { verifierRun, formatReport } from "./skills/verifier.js";

async function main() {
  const args = process.argv.slice(2);
  const cwd = args[0] || process.cwd();

  console.log("🔍 RepoScout: Analyzing repository...\n");

  const { commands, risks, repoMap } = await repoScout(cwd);

  // Display repo map
  console.log("📊 Repository Map:");
  console.log(JSON.stringify(repoMap, null, 2));
  console.log();

  // Display risks
  if (risks.length > 0) {
    console.log("⚠️  Risks:");
    risks.forEach((risk) => console.log(`  - ${risk}`));
    console.log();
  }

  // Display discovered commands
  console.log("🔧 Discovered Commands:");
  console.log(JSON.stringify(commands, null, 2));
  console.log();

  // Check if we have any commands to run
  const hasCommands =
    commands.format ||
    commands.lint ||
    commands.typecheck ||
    commands.test ||
    commands.build;

  if (!hasCommands) {
    console.log("❌ No commands discovered. Cannot run verification.");
    process.exit(1);
  }

  console.log("🚀 Verifier: Running validation pipeline...\n");

  const report = await verifierRun(cwd, commands, true);

  console.log(formatReport(report));

  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => {
  console.error("❌ Error:", e);
  process.exit(1);
});
