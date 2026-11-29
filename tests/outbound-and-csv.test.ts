import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  UnsafeOutboundUrlError,
  describeUnsafeCallbackUrl,
  isPublicIpAddress,
  postToCallbackUrl,
} from "../src/lib/safe-outbound";
import { toCsvCell, toCsvRow } from "../src/lib/csv";

const env = process.env as Record<string, string | undefined>;

test("public addresses are recognised as public", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) {
    assert.equal(isPublicIpAddress(ip), true, ip);
  }
});

test("loopback, private, link-local and metadata addresses are not public", () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "64:ff9b::7f00:1",
  ]) {
    assert.equal(isPublicIpAddress(ip), false, ip);
  }
});

test("things that are not IP literals are never treated as public addresses", () => {
  for (const value of ["", "example.com", "999.1.1.1", "1.2.3", "localhost"]) {
    assert.equal(isPublicIpAddress(value), false, value);
  }
});

test("a normal https callback URL is accepted", () => {
  assert.equal(describeUnsafeCallbackUrl("https://shop.example.com/wc-api/payvify"), null);
  assert.equal(describeUnsafeCallbackUrl("http://shop.example.com:8080/hook?x=1"), null);
});

test("unsafe callback URLs are refused with a reason", () => {
  const refused = [
    "ftp://example.com/hook",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:pass@example.com/hook",
    "http://localhost:3000/hook",
    "http://127.0.0.1/hook",
    "http://[::1]/hook",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.1.2.3/hook",
    "http://192.168.0.10:8080/hook",
    "http://[::ffff:10.0.0.1]/hook",
    "http://intranet/hook",
    "http://db.internal/hook",
    "http://printer.local/hook",
    "not a url",
  ];
  for (const url of refused) {
    const problem = describeUnsafeCallbackUrl(url);
    assert.equal(typeof problem, "string", url);
  }
});

test("private hosts are allowed only when explicitly permitted (local development)", () => {
  assert.equal(
    describeUnsafeCallbackUrl("http://localhost:3000/hook", { allowPrivateHosts: true }),
    null
  );
  // Scheme and credential rules still apply.
  assert.equal(
    typeof describeUnsafeCallbackUrl("file:///etc/passwd", { allowPrivateHosts: true }),
    "string"
  );
});

let server: http.Server;
let port = 0;
const received: Array<{ path: string; body: string; signature: string | undefined }> = [];
const originalNodeEnv = env.NODE_ENV;

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      received.push({
        path: req.url || "",
        body,
        signature: req.headers["x-test-signature"] as string | undefined,
      });
      if (req.url === "/redirect") {
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
        res.end("moved");
      } else if (req.url === "/big") {
        res.writeHead(200);
        res.end("x".repeat(50_000));
      } else {
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  env.NODE_ENV = originalNodeEnv;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const post = (path: string) =>
  postToCallbackUrl({
    url: `http://127.0.0.1:${port}${path}`,
    headers: { "Content-Type": "application/json", "X-Test-Signature": "sig" },
    body: '{"hello":"world"}',
    timeoutMs: 3000,
    maxResponseBytes: 1000,
  });

test("in production a callback to an internal address is blocked before any connection", async () => {
  env.NODE_ENV = "production";
  const before = received.length;
  await assert.rejects(post("/hook"), UnsafeOutboundUrlError);
  assert.equal(received.length, before, "no request reached the internal server");
});

test("outside production the delivery goes through with headers and body intact", async () => {
  env.NODE_ENV = "test";
  const res = await post("/hook");
  assert.equal(res.status, 200);
  assert.equal(res.body, "ok");
  const last = received[received.length - 1];
  assert.equal(last.path, "/hook");
  assert.equal(last.body, '{"hello":"world"}');
  assert.equal(last.signature, "sig");
});

test("a redirect is reported, not followed", async () => {
  env.NODE_ENV = "test";
  const before = received.length;
  const res = await post("/redirect");
  assert.equal(res.status, 302);
  assert.equal(received.length, before + 1, "exactly one request was made");
});

test("the stored response is capped", async () => {
  env.NODE_ENV = "test";
  const res = await post("/big");
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1000);
});

test("csv: ordinary values are left as they are", () => {
  assert.equal(toCsvCell("inv_123"), "inv_123");
  assert.equal(toCsvCell(25), "25");
  assert.equal(toCsvCell(null), "");
  assert.equal(toCsvCell(undefined), "");
  assert.equal(toCsvCell("0x71C7656EC7ab88b098defB751B7401B5f6d8976F"), "0x71C7656EC7ab88b098defB751B7401B5f6d8976F");
});

test("csv: commas, quotes and line breaks are quoted", () => {
  assert.equal(toCsvCell("a,b"), '"a,b"');
  assert.equal(toCsvCell('say "hi"'), '"say ""hi"""');
  assert.equal(toCsvCell("line1\nline2"), '"line1\nline2"');
});

test("csv: cells a spreadsheet would run as a formula are neutralised", () => {
  assert.equal(toCsvCell("=HYPERLINK(\"http://evil\",\"x\")"), "\"'=HYPERLINK(\"\"http://evil\"\",\"\"x\"\")\"");
  assert.equal(toCsvCell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(toCsvCell("@SUM(1+1)"), "'@SUM(1+1)");
  assert.equal(toCsvCell("-2+3"), "'-2+3");
  assert.equal(toCsvCell("\t=1+1"), "'\t=1+1");
});

test("csv: plain negative and signed numbers stay numeric", () => {
  assert.equal(toCsvCell("-12.50"), "-12.50");
  assert.equal(toCsvCell(-3), "-3");
  assert.equal(toCsvCell("+7"), "+7");
});

test("csv: a row joins encoded cells", () => {
  assert.equal(toCsvRow(["a", "b,c", "=1"]), "a,\"b,c\",'=1");
});
