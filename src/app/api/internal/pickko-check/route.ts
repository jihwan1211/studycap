import {createHash, timingSafeEqual} from "node:crypto";
import {checkSession} from "@/lib/pickko-alert.ts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response(null, {status: 503});
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const given = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!timingSafeEqual(digest(given), digest(secret))) return new Response(null, {status: 403});
  return Response.json({state: await checkSession()}, {headers: {"cache-control": "no-store"}});
}
