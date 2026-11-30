import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateSuperAdminAccess,
  type AdminAccessSubject,
} from "../src/lib/admin-access";
import { readStepUpCredentials } from "../src/lib/admin-step-up";
import { actionNeedsStepUp, checkStatusChange, MERCHANT_ACTIONS } from "../src/lib/admin-merchant-detail";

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

test("step-up credentials come from the body first, then from the admin UI headers", () => {
  const withHeaders = new Request("https://payvify.io/api/admin/merchants/usr_x", {
    method: "POST",
    headers: { "x-payvify-step-up-pin": " 1234 ", "x-payvify-step-up-code": "654321" },
  });
  // useAdminStepUp().stepUpFetch sends the headers only.
  assert.deepEqual(readStepUpCredentials(withHeaders, { action: "set_status" }), {
    masterPin: "1234",
    twoFaCode: "654321",
  });
  assert.deepEqual(readStepUpCredentials(withHeaders, { master_pin: "9999", two_fa_code: " 111111 " }), {
    masterPin: "9999",
    twoFaCode: "111111",
  });
  const bare = new Request("https://payvify.io/api/admin/merchants", { method: "PATCH" });
  assert.deepEqual(readStepUpCredentials(bare, null), { masterPin: "", twoFaCode: "" });
  // Oversized values are cut before they reach the comparison.
  const long = readStepUpCredentials(bare, { master_pin: "p".repeat(500), two_fa_code: "1".repeat(100) });
  assert.equal(long.masterPin.length, 128);
  assert.equal(long.twoFaCode.length, 32);
});

test("merchant moderation never bans a super admin and every change but a note needs step-up", () => {
  assert.equal(
    checkStatusChange({
      actorUserId: "usr_actor",
      target: { id: "usr_root", role: "super_admin", status: "active", two_fa_enabled: 1 },
      nextStatus: "banned",
    })?.message,
    "Super admin accounts cannot be banned."
  );
  assert.equal(
    checkStatusChange({
      actorUserId: "usr_actor",
      target: { id: "usr_actor", role: "super_admin", status: "active", two_fa_enabled: 1 },
      nextStatus: "banned",
    })?.status,
    403
  );
  assert.deepEqual(
    MERCHANT_ACTIONS.filter((action) => !actionNeedsStepUp(action)),
    ["add_note"]
  );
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
