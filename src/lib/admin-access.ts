/**
 * The single rule for "may this session use Super Admin tools".
 *
 * Shared by the admin API guard and by every admin page, so the two cannot
 * drift apart. Kept free of framework imports so it can be unit-tested.
 */

export type SuperAdminDenial =
  | "unauthenticated"
  | "not_super_admin"
  | "two_fa_required"
  | "pin_required";

/** The parts of an authenticated context the rule depends on. */
export interface AdminAccessSubject {
  session: {
    twoFaVerified: boolean;
    adminPinVerified?: boolean;
  };
  user: {
    role: string;
    two_fa_enabled: number | string;
  };
}

/**
 * Returns why access is denied, or `null` when the session is a fully unlocked
 * Super Admin: active account, `super_admin` role, 2FA passed when the account
 * has it enabled, and the secondary master PIN entered for this session.
 */
export function evaluateSuperAdminAccess(
  auth: AdminAccessSubject | null | undefined
): SuperAdminDenial | null {
  if (!auth) return "unauthenticated";
  if (auth.user.role !== "super_admin") return "not_super_admin";
  if (Number(auth.user.two_fa_enabled) === 1 && !auth.session.twoFaVerified) {
    return "two_fa_required";
  }
  if (!auth.session.adminPinVerified) return "pin_required";
  return null;
}
