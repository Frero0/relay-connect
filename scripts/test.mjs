import { spawnSync } from "node:child_process";
const args = process.argv.includes("--browser")
  ? ["scripts/browser.mjs"]
  : ["--import", "tsx", "--test", "test/server.test.ts", "test/import.test.ts"];
const result = spawnSync(process.execPath, args, { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
