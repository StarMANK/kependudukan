import { NextRequest, NextResponse } from "next/server";
import { verifyUser, makeSessionCookie, clearSessionCookie } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = req.nextUrl.searchParams.get("next") || "/";
  if (!verifyUser(username, password)) {
    return NextResponse.redirect(
      new URL(`/login?error=1&next=${encodeURIComponent(next)}`, req.url),
      303
    );
  }
  // Use the request's host header so the redirect works behind a proxy/tunnel
  // (req.url can resolve to the container's internal 0.0.0.0 bind address).
  const host = req.headers.get("host") ?? req.nextUrl.host;
  const res = NextResponse.redirect(new URL(next, `${req.nextUrl.protocol}//${host}`), 303);
  res.headers.set("Set-Cookie", makeSessionCookie(username));
  return res;
}

export async function DELETE() {
  const res = NextResponse.redirect(new URL("/login", process.env.BASE_URL ?? "http://localhost:8000"), 303);
  res.headers.set("Set-Cookie", clearSessionCookie());
  return res;
}