import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function retiredResponse() {
  return NextResponse.json(
    { error: "Profile photos are now saved with profile changes." },
    {
      status: 410,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

export async function POST() {
  if (!(await getAuthenticatedUser())) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  return retiredResponse();
}

export async function DELETE() {
  if (!(await getAuthenticatedUser())) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }
  return retiredResponse();
}
