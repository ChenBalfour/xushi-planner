import { createServer } from "node:http";
import { Readable } from "node:stream";
import worker from "../dist/server/index.js";

const port = Number(process.env.PLANNER_PORT || 4173);
const server = createServer(async (incoming, outgoing) => {
  try {
    const base = "http://127.0.0.1:" + port;
    const body = incoming.method === "GET" || incoming.method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const response = await worker.fetch(new Request(new URL(incoming.url, base), {
      method: incoming.method,
      headers: incoming.headers,
      ...(body ? { body, duplex: "half" } : {}),
    }), {});
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (process.env.PLANNER_PREVIEW_LOG) console.log(incoming.method, new URL(incoming.url, base).pathname, response.status);
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch {
    outgoing.writeHead(500).end("Preview error");
  }
});
server.listen(port, "127.0.0.1", () => console.log("Local: http://127.0.0.1:" + port));
