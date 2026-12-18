import {NextResponse} from "next/server";
import {allow} from "@/lib/rate-limit.ts";
import {checkRenewToken, RenewError, submitCode} from "@/lib/pickko-renew.ts";

export const dynamic = "force-dynamic";

const WINDOW_MS = 10 * 60_000;

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as {token?: unknown; code?: unknown}) : {};
  if (!(await checkRenewToken(input.token))) return new Response(null, {status: 404});
  if (!(await allow("renew-verify", 6, WINDOW_MS))) return NextResponse.json({ok: false, code: "TOO_MANY"}, {status: 429});

  try {
    const {expiresAt} = await submitCode(typeof input.code === "string" ? input.code.trim() : "");
    return NextResponse.json({ok: true, expiresAt}, {headers: {"cache-control": "no-store"}});
  } catch (error) {
    if (error instanceof RenewError) {
      console.error("[renew] 인증 확인 실패:", error.code);
      return NextResponse.json({ok: false, code: error.code}, {status: error.code === "CODE_INVALID" || error.code === "NO_PENDING" ? 400 : 502});
    }
    console.error("[renew] 인증 확인 실패:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ok: false, code: "UPSTREAM"}, {status: 502});
  }
}
