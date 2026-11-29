import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSessionToken,
  createTwoFaPendingToken,
  verifySessionToken,
  verifyTwoFaPendingToken,
} from "../src/lib/security";
import {
  computeTotpAtCounter,
  decodeBase32,
  findMatchingTotpStep,
  generateCurrentTotpCode,
  verifyTotpCode,
} from "../src/lib/totp";

// RFC 6238 reference secret: ASCII "12345678901234567890".
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

test("pending-2FA token identifies the user who passed the password step", async () => {
  const token = await createTwoFaPendingToken("usr_abc123");
  assert.equal(await verifyTwoFaPendingToken(token), "usr_abc123");
});

test("a pending-2FA token is not a session", async () => {
  const token = await createTwoFaPendingToken("usr_abc123");
  assert.equal(await verifySessionToken(token), null);
});

test("a session token is not accepted as pending-2FA proof", async () => {
  const session = await createSessionToken({
    sub: "usr_abc123",
    username: "alice",
    role: "merchant",
    twoFaVerified: false,
    adminPinVerified: false,
  });
  assert.equal(await verifyTwoFaPendingToken(session), null);
  // The session itself still verifies normally.
  assert.equal((await verifySessionToken(session))?.sub, "usr_abc123");
});

test("missing, empty or forged pending-2FA tokens are rejected", async () => {
  assert.equal(await verifyTwoFaPendingToken(undefined), null);
  assert.equal(await verifyTwoFaPendingToken(""), null);
  assert.equal(await verifyTwoFaPendingToken("not.a.jwt"), null);

  const token = await createTwoFaPendingToken("usr_abc123");
  const [header, payload, signature] = token.split(".");
  const forgedPayload = Buffer.from(
    JSON.stringify({
      ...JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
      sub: "usr_victim",
    })
  ).toString("base64url");
  assert.equal(
    await verifyTwoFaPendingToken(`${header}.${forgedPayload}.${signature}`),
    null
  );
});

test("TOTP matches the RFC 6238 reference vector", () => {
  // At T = 59s the counter is 1 and the 8-digit reference value is 94287082.
  assert.equal(computeTotpAtCounter(decodeBase32(RFC_SECRET), 1n), "287082");
  assert.equal(generateCurrentTotpCode(RFC_SECRET, 59_000), "287082");
});

test("a current code is accepted and reports its time step", () => {
  const now = 1_800_000_000_000;
  const code = generateCurrentTotpCode(RFC_SECRET, now);
  const step = findMatchingTotpStep(RFC_SECRET, code, now);
  assert.equal(step, BigInt(Math.floor(now / 1000 / 30)));
  assert.equal(verifyTotpCode(RFC_SECRET, code, now), true);
});

test("one step of clock skew is tolerated, two are not", () => {
  const now = 1_800_000_000_000;
  const previous = generateCurrentTotpCode(RFC_SECRET, now - 30_000);
  const stale = generateCurrentTotpCode(RFC_SECRET, now - 60_000);
  assert.equal(
    findMatchingTotpStep(RFC_SECRET, previous, now),
    BigInt(Math.floor(now / 1000 / 30)) - 1n
  );
  assert.equal(findMatchingTotpStep(RFC_SECRET, stale, now), null);
});

test("wrong or malformed codes match no step", () => {
  const now = 1_800_000_000_000;
  const code = generateCurrentTotpCode(RFC_SECRET, now);
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  assert.equal(findMatchingTotpStep(RFC_SECRET, wrong, now), null);
  assert.equal(findMatchingTotpStep(RFC_SECRET, "12345", now), null);
  assert.equal(findMatchingTotpStep(RFC_SECRET, "abcdef", now), null);
  assert.equal(findMatchingTotpStep("not base32 !!", code, now), null);
});
