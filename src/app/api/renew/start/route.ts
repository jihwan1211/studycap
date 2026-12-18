import {NextResponse} from "next/server";
import {allow} from "@/lib/rate-limit.ts";
import {checkRenewToken, RenewError, requestCode} from "@/lib/pickko-renew.ts";

export const dynamic = "force-dynamic";

const WINDOW_MS = 10 * 60_000;

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as {token?: unknown; account?: unknown}) : {};
  if (!(await checkRenewToken(input.token))) return new Response(null, {status: 404});
  if (!(await allow("renew-start", 6, WINDOW_MS))) return NextResponse.json({ok: false, code: "TOO_MANY"}, {status: 429});

  try {
    const result = await requestCode(typeof input.account === "number" ? input.account : -1);
    return NextResponse.json({ok: true, state: result.state, expiresAt: result.state === "SESSION_SAVED" ? result.expiresAt : undefined}, {headers: {"cache-control": "no-store"}});
  } catch (error) {
    if (error instanceof RenewError) {
      console.error("[renew] 인증 요청 실패:", error.code);
      return NextResponse.json({ok: false, code: error.code}, {status: error.code === "UNKNOWN_ACCOUNT" ? 400 : 502});
    }
    console.error("[renew] 인증 요청 실패:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ok: false, code: "UPSTREAM"}, {status: 502});
  }
}
