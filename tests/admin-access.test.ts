import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateSuperAdminAccess,
  type AdminAccessSubject,
} from "../src/lib/admin-access";

function subject(overrides: {
  role?: string;
  twoFaEnabled?: number | string;
  twoFaVerified?: boolean;
  adminPinVerified?: boolean;
}): AdminAccessSubject {
  return {
    session: {
      twoFaVerified: overrides.twoFaVerified ?? true,
      adminPinVerified: overrides.adminPinVerified ?? true,
    },
    user: {
      role: overrides.role ?? "super_admin",
      two_fa_enabled: overrides.twoFaEnabled ?? 1,
    },
  };
}

test("no session is denied", () => {
  assert.equal(evaluateSuperAdminAccess(null), "unauthenticated");
  assert.equal(evaluateSuperAdminAccess(undefined), "unauthenticated");
});

test("a merchant session is denied even with every flag set", () => {
  assert.equal(
    evaluateSuperAdminAccess(subject({ role: "merchant" })),
    "not_super_admin"
  );
});

test("a super admin who has not passed 2FA is denied", () => {
  assert.equal(
    evaluateSuperAdminAccess(subject({ twoFaVerified: false })),
    "two_fa_required"
  );
  // PostgreSQL may hand the flag back as a string.
  assert.equal(
    evaluateSuperAdminAccess(
      subject({ twoFaEnabled: "1", twoFaVerified: false })
    ),
    "two_fa_required"
  );
});

test("a super admin who has not entered the master PIN is denied", () => {
  assert.equal(
    evaluateSuperAdminAccess(subject({ adminPinVerified: false })),
    "pin_required"
  );
  const noPinField = subject({});
  delete noPinField.session.adminPinVerified;
  assert.equal(evaluateSuperAdminAccess(noPinField), "pin_required");
});

test("a fully unlocked super admin is allowed", () => {
  assert.equal(evaluateSuperAdminAccess(subject({})), null);
});

test("without 2FA enabled on the account the PIN is still required", () => {
  assert.equal(
    evaluateSuperAdminAccess(
      subject({ twoFaEnabled: 0, twoFaVerified: false, adminPinVerified: true })
    ),
    null
  );
  assert.equal(
    evaluateSuperAdminAccess(
      subject({ twoFaEnabled: 0, twoFaVerified: false, adminPinVerified: false })
    ),
    "pin_required"
  );
});
