import {createHash} from "node:crypto";
import {NextResponse} from "next/server";
import {iparking} from "@/lib/iparking-client.ts";
import {claimKey, releaseKey} from "@/lib/kv.ts";
import {normalizePhone} from "@/lib/parking-lookup.ts";
import {notifyParking} from "@/lib/parking-kakao.ts";
import {registerParking} from "@/lib/parking-register.ts";
import {pickko, PickkoSessionError} from "@/lib/pickko-client.ts";
import {allow} from "@/lib/rate-limit.ts";

export const dynamic = "force-dynamic";

const WINDOW_MS = 10 * 60_000;
const IP_LIMIT = 10;
const PHONE_LIMIT = 3;

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as {phone?: unknown; plate?: unknown}) : {};
  if (typeof input.phone !== "string" || input.phone.length > 30) return NextResponse.json({ok: false, code: "INVALID_PHONE"}, {status: 400});
  if (typeof input.plate !== "string" || input.plate.length > 20) return NextResponse.json({ok: false, code: "INVALID_PLATE"}, {status: 400});

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const digits = normalizePhone(input.phone);
  const phoneKey = digits === null ? null : createHash("sha256").update(digits).digest("hex");
  const withinIpLimit = await allow(`reg-ip:${ip}`, IP_LIMIT, WINDOW_MS);
  const withinPhoneLimit = phoneKey === null || (await allow(`reg-phone:${phoneKey}`, PHONE_LIMIT, WINDOW_MS));
  if (!withinIpLimit || !withinPhoneLimit) return NextResponse.json({ok: false, code: "TOO_MANY"}, {status: 429});

  try {
    const result = await registerParking({pickko, iparking, notify: notifyParking, claim: claimKey, release: releaseKey}, {phone: input.phone, plate: input.plate});
    return NextResponse.json(result, {headers: {"cache-control": "no-store"}});
  } catch (error) {
    if (error instanceof PickkoSessionError) {
      return NextResponse.json({ok: false, code: error.reason}, {status: 503, headers: {"cache-control": "no-store"}});
    }
    console.error("[parking] 등록 실패:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ok: false, code: "UPSTREAM"}, {status: 502});
  }
}
