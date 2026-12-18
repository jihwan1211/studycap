import {deleteValue, getValue, setValue} from "./kv.ts";

const SESSION_KEY = "pickko:session";

export type PickkoSession = {cookie: string; expiresAt: number};

export async function loadSession(now = Date.now()): Promise<PickkoSession | null> {
  const raw = await getValue(SESSION_KEY);
  if (raw === null) return null;
  try {
    const session = JSON.parse(raw) as Partial<PickkoSession>;
    if (typeof session.cookie !== "string" || typeof session.expiresAt !== "number" || session.expiresAt <= now) return null;
    return {cookie: session.cookie, expiresAt: session.expiresAt};
  } catch {
    return null;
  }
}

export async function saveSession(session: PickkoSession, now = Date.now()): Promise<void> {
  const ttlSec = Math.floor((session.expiresAt - now) / 1000);
  if (ttlSec <= 0) throw new Error("이미 만료된 세션입니다");
  await setValue(SESSION_KEY, JSON.stringify(session), ttlSec);
}

export async function clearSession(): Promise<void> {
  await deleteValue(SESSION_KEY);
}
