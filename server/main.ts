import { config } from "./config.js";
import { createServer } from "./server.js";
const app = createServer(config.dir, process.env.CONNECT_ORIGIN);
app.server.listen(config.port, config.host, () =>
  console.log(
    `Relay Connect: http://${config.host}:${(app.server.address() as { port: number }).port} · storage: ${config.dir}`,
  ),
);
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, () => void app.close().then(() => process.exit()));
