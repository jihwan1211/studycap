import {createHash, timingSafeEqual} from "node:crypto";

export async function POST(request: Request) {
  const secret = process.env.KAKAO_WEBHOOK_SECRET;
  if (!secret) return new Response(null, {status: 503});
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(digest(request.headers.get("hookkey") ?? ""), digest(secret))) {
    return new Response(null, {status: 403});
  }
  const event = await request.json().catch(() => null);
  const data = event?.d;
  if (event?.t === "MESSAGE_CREATE" && data?.isChannelChatroom === false &&
      typeof data.content === "string" && data.content.includes("주차방확인") &&
      typeof data.botGroupKey === "string") {
    console.info("KAKAO_BOT_GROUP_KEY=%s", data.botGroupKey);
  }
  return new Response(null, {status: 204});
}
