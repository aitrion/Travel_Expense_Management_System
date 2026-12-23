import { authHandler } from "@/lib/auth";
import { makeSessionCookieSessionOnly } from "@/lib/session-cookie";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const sessionCookieName =
  process.env.NODE_ENV === "production"
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";

async function handleAuthRequest(
  request: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) {
  const response = await authHandler(request, context);
  const headers = new Headers(response.headers);
  const responseHeaders = response.headers as Headers & {
    getSetCookie: () => string[];
  };
  const cookies = responseHeaders.getSetCookie();

  if (!cookies.length) {
    return response;
  }

  headers.delete("set-cookie");
  for (const cookie of cookies) {
    headers.append(
      "set-cookie",
      makeSessionCookieSessionOnly(cookie, sessionCookieName),
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const GET = handleAuthRequest;
export const POST = handleAuthRequest;
