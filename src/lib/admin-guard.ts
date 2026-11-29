import { NextResponse } from "next/server";
import { getAuthenticatedUser, type AuthenticatedContext } from "./auth-server";
import {
  evaluateSuperAdminAccess,
  type SuperAdminDenial,
} from "./admin-access";

const DENIAL_RESPONSES: Record<
  SuperAdminDenial,
  { status: number; error: string }
> = {
  unauthenticated: { status: 401, error: "Authentication required." },
  not_super_admin: {
    status: 403,
    error: "Forbidden: super_admin role required.",
  },
  two_fa_required: {
    status: 403,
    error: "Active 2FA session verification required.",
  },
  pin_required: {
    status: 403,
    error: "Secondary ADMIN_MASTER_PIN session unlock required.",
  },
};

/** Guard for admin API route handlers. */
export async function verifySuperAdminRequest(): Promise<
  | { authorized: true; auth: AuthenticatedContext }
  | { authorized: false; response: NextResponse }
> {
  const auth = await getAuthenticatedUser();
  const denial = evaluateSuperAdminAccess(auth);

  if (denial || !auth) {
    const { status, error } = DENIAL_RESPONSES[denial ?? "unauthenticated"];
    return {
      authorized: false,
      response: NextResponse.json({ error }, { status }),
    };
  }

  return { authorized: true, auth };
}

/**
 * Guard for admin pages (server components). Returns the authenticated context
 * only for a fully unlocked Super Admin, otherwise `null`.
 *
 * Every admin page must call this itself before loading any data and render
 * nothing when it returns `null`. `admin/layout.tsx` shows the sign-in and
 * unlock screens, but a layout is not an access check: Next.js renders a page
 * without its layouts when a client-side navigation request says it already has
 * them, and that request can be forged by anyone.
 */
export async function getUnlockedSuperAdmin(): Promise<AuthenticatedContext | null> {
  const auth = await getAuthenticatedUser();
  if (!auth || evaluateSuperAdminAccess(auth)) {
    return null;
  }
  return auth;
}
