import { spawn, spawnSync } from "node:child_process";
const build = spawnSync(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "build"],
  { stdio: "inherit" },
);
if (build.status) process.exit(build.status);
const processes = [
  spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", "build", "--watch"],
    { stdio: "inherit" },
  ),
  spawn(process.execPath, ["--import", "tsx", "--watch", "server/main.ts"], {
    stdio: "inherit",
  }),
];
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    processes.forEach((p) => p.kill(signal));
  });
