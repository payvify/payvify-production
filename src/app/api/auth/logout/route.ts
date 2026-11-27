import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/security";

export async function POST() {
  const response = NextResponse.json({ logged_out: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: 0,
  });
  return response;
}
