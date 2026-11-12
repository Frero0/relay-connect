import type { ServerResponse } from "node:http";
import type { Store } from "./db.js";
import type { RelayEvent } from "../src/types.js";
export class Events {
  clients = new Set<ServerResponse>();
  validators = new Map<ServerResponse, () => boolean>();
  timer: ReturnType<typeof setInterval>;
  constructor(public store: Store) {
    this.timer = setInterval(() => {
      for (const res of this.clients) {
        if (res.writableLength > 256000 || res.destroyed) {
          res.destroy();
          this.clients.delete(res);
        } else res.write(`event: heartbeat\ndata: {"version":1}\n\n`);
      }
    }, 15000);
    this.timer.unref();
  }
  write(res: ServerResponse, e: RelayEvent) {
    if (!this.validators.get(res)?.()) {
      res.end();
      this.clients.delete(res);
      return;
    }
    res.write(`id: ${e.id}\nevent: change\ndata: ${JSON.stringify(e)}\n\n`);
  }
  connect(
    res: ServerResponse,
    last: number,
    valid: () => boolean = () => true,
  ) {
    this.validators.set(res, valid);
    if (this.clients.size >= 100) {
      res.writeHead(503);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 2000\n\n");
    const all = last ? this.store.events(last) : [];
    const reset =
      !last ||
      last > this.store.latest() ||
      (all[0]?.id || last + 1) > last + 1;
    res.write(
      `event: sync\ndata: ${JSON.stringify({ version: 1, epoch: this.store.epoch, latest: this.store.latest(), reset })}\n\n`,
    );
    if (!reset) for (const e of all) this.write(res, e);
    this.clients.add(res);
    res.on("close", () => {
      this.clients.delete(res);
      this.validators.delete(res);
    });
    res.on("error", () => {
      this.clients.delete(res);
      res.destroy();
    });
  }
  emit(e: RelayEvent) {
    for (const res of this.clients) this.write(res, e);
  }
  close() {
    clearInterval(this.timer);
    for (const r of this.clients) r.end();
    this.clients.clear();
  }
}
