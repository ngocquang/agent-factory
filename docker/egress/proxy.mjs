import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect, isIP } from "node:net";

const PORT = Number(process.env.EGRESS_PORT ?? 3128);
const ALLOWLIST_FILE = "/opt/egress/allowlist.txt";
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

let allowlist = [];

function currentAllowlist() {
  try {
    allowlist = readFileSync(ALLOWLIST_FILE, "utf8")
      .split("\n")
      .map((line) => line.replace(/#.*/, "").trim().toLowerCase())
      .filter(Boolean);
  } catch (error) {
    log("cannot read " + ALLOWLIST_FILE + ", keeping the last list: " + error.message);
  }
  return allowlist;
}

function isAllowed(host) {
  return currentAllowlist().some((entry) => (entry.startsWith("*.") ? host.endsWith(entry.slice(1)) : host === entry));
}

function log(message) {
  const line = (new Date().toISOString() + " [egress] " + message).slice(0, 500);
  console.log(line.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")));
}

function deny(socket, reason, target) {
  log("blocked " + target + ": " + reason);
  socket.end("HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nBlocked by factory egress policy: " + reason + "\r\n");
}

const server = createServer((req, res) => {
  log("blocked plain HTTP " + req.method + " " + req.url);
  res.writeHead(403, { "Content-Type": "text/plain", Connection: "close" });
  res.end("Blocked by factory egress policy: only HTTPS through CONNECT is allowed.\n");
});

server.on("connect", (req, client, head) => {
  const target = String(req.url ?? "");
  const match = /^([^:\s]+):(\d{1,5})$/.exec(target);
  const host = match ? match[1].toLowerCase().replace(/\.$/, "") : "";
  const port = match ? Number(match[2]) : 0;
  client.on("error", () => {});

  if (!match) return deny(client, "malformed CONNECT target", target);
  if (port !== 443) return deny(client, "only port 443 is allowed", target);
  if (isIP(host) || !HOSTNAME.test(host)) return deny(client, "an IP address or invalid host name is not allowed", target);
  if (!isAllowed(host)) return deny(client, "the host is not on the allowlist", target);

  let established = false;
  const upstream = connect(port, host, () => {
    established = true;
    log("allowed " + host + ":" + port);
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head?.length) upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on("error", (error) => {
    log("upstream " + host + ":" + port + " failed: " + error.message);
    if (established) client.destroy();
    else client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
  });
  client.on("close", () => upstream.destroy());
});

server.listen(PORT, "0.0.0.0", () => log("listening on " + PORT));

const RELAY_PORT = Number(process.env.RELAY_PORT ?? 3129);
const RELAY_UPSTREAM = "api.anthropic.com";
const RELAY_TOKEN = process.env.FACTORY_CLAUDE_TOKEN ?? "";
const RELAY_SECRET = process.env.FACTORY_RELAY_SECRET ?? "";
const HOP_HEADERS = new Set(["host", "connection", "keep-alive", "proxy-authorization", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade", "authorization", "x-api-key"]);

function presentedSecret(req) {
  const bearer = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ""));
  return bearer ? bearer[1] : String(req.headers["x-api-key"] ?? "");
}

function sameSecret(given) {
  const a = Buffer.from(given);
  const b = Buffer.from(RELAY_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

function relayDeny(res, status, reason, req) {
  log("relay blocked " + req.method + " " + String(req.url).split("?")[0] + ": " + reason);
  res.writeHead(status, { "Content-Type": "application/json", Connection: "close" });
  res.end(JSON.stringify({ type: "error", error: { type: "factory_relay", message: reason } }));
}

const relayServer = createServer((req, res) => {
  const path = String(req.url ?? "");
  if (!path.startsWith("/v1/")) return relayDeny(res, 404, "only /v1/ paths are relayed", req);
  if (!sameSecret(presentedSecret(req))) return relayDeny(res, 401, "wrong relay secret", req);
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) => !HOP_HEADERS.has(key)));
  headers.authorization = "Bearer " + RELAY_TOKEN;
  const upstream = httpsRequest({ host: RELAY_UPSTREAM, port: 443, method: req.method, path, headers }, (answer) => {
    log("relay " + req.method + " " + path.split("?")[0] + " -> " + answer.statusCode);
    res.writeHead(answer.statusCode ?? 502, Object.fromEntries(Object.entries(answer.headers).filter(([key]) => !HOP_HEADERS.has(key))));
    answer.pipe(res);
  });
  upstream.on("error", (error) => {
    log("relay upstream failed: " + error.message);
    if (!res.headersSent) relayDeny(res, 502, "upstream failed", req);
    else res.destroy();
  });
  req.pipe(upstream);
});

if (RELAY_TOKEN && RELAY_SECRET.length >= 32) {
  relayServer.listen(RELAY_PORT, "0.0.0.0", () => log("relay listening on " + RELAY_PORT));
} else {
  log("relay off: no Claude token or relay secret");
}
