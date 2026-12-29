// MemeVeil — Zero-Dependency Local Four.meme Creator Lock & Anonymous Holder Voting Server
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemeVeilProtocol } from "./engine/memeveil-engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".sol": "text/plain; charset=utf-8",
};

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

export async function createMemeVeilServer() {
  const protocol = new MemeVeilProtocol();
  await protocol.initDefault();

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = urlObj.pathname;

    if (pathname === "/health") {
      const snap = protocol.getSnapshot();
      sendJson(res, 200, { ok: true, service: "memeveil", token: snap.tokenSymbol, usedNullifiers: snap.usedNullifierCount });
      return;
    }

    if (pathname === "/api/state" && req.method === "GET") {
      sendJson(res, 200, protocol.getSnapshot());
      return;
    }

    if (pathname === "/api/reset" && req.method === "POST") {
      const snap = await protocol.initDefault();
      sendJson(res, 200, { ok: true, snapshot: snap });
      return;
    }

    if (pathname === "/api/verify-lock" && req.method === "POST") {
      const out = await protocol.verifyCreatorLockProof();
      sendJson(res, out.httpStatus, { ...out, snapshot: protocol.getSnapshot() });
      return;
    }

    if (pathname === "/api/attempt-dump" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const out = await protocol.attemptEarlyDump(body);
      sendJson(res, out.httpStatus, { ...out, snapshot: protocol.getSnapshot() });
      return;
    }

    if (pathname === "/api/anonymous-vote" && req.method === "POST") {
      try {
        const body = JSON.parse((await readBody(req)) || "{}");
        const out = await protocol.castAnonymousHolderVote(body);
        sendJson(res, out.httpStatus, { ...out, snapshot: protocol.getSnapshot() });
      } catch (err) {
        sendJson(res, 400, { ok: false, errorCode: "ERR_BAD_JSON", message: err.message });
      }
      return;
    }

    const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const abs = path.resolve(__dirname, rel);
    if (!abs.startsWith(__dirname) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not Found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(abs)] || "application/octet-stream" });
    fs.createReadStream(abs).pipe(res);
  });

  return { server, protocol };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8559);
  const { server } = await createMemeVeilServer();
  server.listen(port, () => {
    console.log(`MemeVeil Four.meme Privacy Lock & Voting Server running on http://127.0.0.1:${port}`);
    console.log(`  State API: GET http://127.0.0.1:${port}/api/state`);
  });
}
