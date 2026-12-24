// Local server: static files + the real API functions.
//   node scripts/dev-server.mjs 5272 --fake    AI replies come from a built-in fake (free; the numbers mean nothing). Access code: test-code-local
//   node scripts/dev-server.mjs 5272           uses ANTHROPIC_API_KEY and SWARMCAST_ACCESS_CODE from the environment (costs money)
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), port = Number(process.argv[2]) || 5272, fake = process.argv.includes("--fake");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
const read = (req) => new Promise((ok) => { let s = ""; req.on("data", (c) => (s += c)).on("end", () => ok(s)); });

if (fake) {
  const { startFake } = await import("../tests/fake-ai.mjs");
  const f = await startFake();
  Object.assign(process.env, { ANTHROPIC_BASE_URL: f.url, ANTHROPIC_API_KEY: "fake", SWARMCAST_ACCESS_CODE: "test-code-local" });
}
const api = { "/api/panel": (await import("../api/panel.js")).default, "/api/agent": (await import("../api/agent.js")).default };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x"), h = api[url.pathname];
  if (h) {
    req.body = await read(req);
    res.status = (c) => ((res.statusCode = c), res);
    res.json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); return res; };
    return h(req, res);
  }
  const file = path.join(root, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)), rel = path.relative(root, file);
  if (rel.startsWith("..") || !/^(index\.html|panel\.html|lib[\\/][\w-]+\.js|eval[\\/][\w-]+\.(html|json))$/.test(rel)) { res.statusCode = 404; return res.end("not found"); }
  try { const b = await readFile(file); res.setHeader("content-type", TYPES[path.extname(file)] || "application/octet-stream"); res.setHeader("cache-control", "no-store"); res.end(b); } catch { res.statusCode = 404; res.end("not found"); }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}${fake ? "  FAKE AI, code: test-code-local" : ""}`));
