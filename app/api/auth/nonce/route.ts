import { NextResponse } from "next/server";
import { authConfigured, createSignedNonce } from "@/lib/auth";

export const runtime = "nodejs";

/** GET /api/auth/nonce - fresh, time-limited sign-in nonce (pinned to server time). */
export async function GET() {
  if (!authConfigured()) {
    return NextResponse.json(
      { error: "Sign-in is temporarily unavailable. Please try again shortly." },
      { status: 503 },
    );
  }
  const { token, nonce, issuedAt } = createSignedNonce();
  return NextResponse.json({ token, nonce, issuedAt });
}
