import { NextRequest, NextResponse } from "next/server";
import { verifyUser, makeSessionCookie, clearSessionCookie } from "@/lib/auth";
import { origin } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

// Plain HTML forms cannot send DELETE; the logout button posts with
// _method=delete so the browser follows the redirect natively.
export async function POST(req: NextRequest) {
  const form = await req.formData();
  if (String(form.get("_method") ?? "") === "delete") return logout(req);
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = req.nextUrl.searchParams.get("next") || "/";
  if (!verifyUser(username, password)) {
    return NextResponse.redirect(
      new URL(`/login?error=1&next=${encodeURIComponent(next)}`, origin(req)),
      303
    );
  }
  const res = NextResponse.redirect(new URL(next, origin(req)), 303);
  res.headers.set("Set-Cookie", makeSessionCookie(username));
  return res;
}

function logout(req: NextRequest): NextResponse {
  const res = NextResponse.redirect(new URL("/login", origin(req)), 303);
  res.headers.set("Set-Cookie", clearSessionCookie());
  return res;
}