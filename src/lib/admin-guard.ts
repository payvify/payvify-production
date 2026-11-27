import { NextResponse } from "next/server";
import { getAuthenticatedUser, type AuthenticatedContext } from "./auth-server";

export async function verifySuperAdminRequest(): Promise<
  | { authorized: true; auth: AuthenticatedContext }
  | { authorized: false; response: NextResponse }
> {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  if (auth.user.role !== "super_admin") {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Forbidden: super_admin role required." },
        { status: 403 }
      ),
    };
  }

  if (Number(auth.user.two_fa_enabled) === 1 && !auth.session.twoFaVerified) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Active 2FA session verification required." },
        { status: 403 }
      ),
    };
  }

  if (!auth.session.adminPinVerified) {
    return {
      authorized: false,
      response: NextResponse.json(
        { error: "Secondary ADMIN_MASTER_PIN session unlock required." },
        { status: 403 }
      ),
    };
  }

  return { authorized: true, auth };
}
