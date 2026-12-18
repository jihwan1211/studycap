import {claimKey} from "./kv.ts";
import {sendKakaoText} from "./parking-kakao.ts";
import {isServiceOpen} from "./parking-time.ts";
import {issueRenewToken} from "./pickko-renew.ts";
import {loadSession} from "./pickko-session.ts";

export const EXPIRY_WARNING_MS = 30 * 60_000;
const REPEAT_SEC = 60 * 60;
const KST_MS = 9 * 3600_000;
const DEFAULT_SITE_URL = "https://studycap.studycap.workers.dev";

async function renewLink(): Promise<string> {
  const base = (process.env.SITE_URL ?? DEFAULT_SITE_URL).replace(/\/+$/, "");
  return `${base}/renew?t=${await issueRenewToken()}`;
}

function kstClock(epochMs: number): string {
  return new Date(epochMs + KST_MS).toISOString().slice(11, 16);
}

async function sendOnce(dedupeKey: string, text: string): Promise<void> {
  try {
    if (!(await claimKey(dedupeKey, REPEAT_SEC))) return;
    await sendKakaoText(`${text}\n${await renewLink()}`);
  } catch (error) {
    console.error("[pickko] 세션 알림 실패:", error instanceof Error ? error.message : "unknown");
  }
}

export async function alertSessionMissing(now = Date.now()): Promise<void> {
  if (!isServiceOpen(now / 1000)) return;
  await sendOnce("pickko:alert:missing", "Pickko 세션이 없어 주차 조회가 중단되었어요.\n아래 링크에서 다시 인증해 주세요.");
}

export type SessionCheck = "closed" | "missing" | "expiring" | "ok";

export async function checkSession(now = Date.now()): Promise<SessionCheck> {
  if (!isServiceOpen(now / 1000)) return "closed";
  const session = await loadSession(now);
  if (session === null) {
    await alertSessionMissing(now);
    return "missing";
  }
  if (session.expiresAt - now > EXPIRY_WARNING_MS) return "ok";
  await sendOnce(
    `pickko:alert:expiring:${session.expiresAt}`,
    `Pickko 세션이 ${kstClock(session.expiresAt)}에 만료돼요.\n그 전에 아래 링크에서 다시 인증해 주세요.`,
  );
  return "expiring";
}
