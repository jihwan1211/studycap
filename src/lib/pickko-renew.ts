import {createHash, randomBytes, timingSafeEqual} from "node:crypto";
import {claimKey, deleteValue, getValue, releaseKey, setValue} from "./kv.ts";
import {sendKakaoText} from "./parking-kakao.ts";
import {saveSession} from "./pickko-session.ts";

const BASE_URL = process.env.PICKKO_BASE_URL ?? "https://www.pickkoadmin.com";
const USER_AGENT = "studycap-parking/1.0";
const SESSION_COOKIE = "pickko_session";
const MFA_COOKIE = "pk_mfa_pending";
const TOKEN_KEY = "pickko:renew-token";
const PENDING_KEY = "pickko:mfa-pending";
const PENDING_LABEL_KEY = "pickko:mfa-pending-label";
const TOKEN_TTL_SEC = 2 * 3600;
const PENDING_TTL_SEC = 5 * 60;
const SMS_COOLDOWN_SEC = 60;
const LOGIN_FAILURE_COOLDOWN_SEC = 10 * 60;
const SESSION_MARGIN_MS = 60_000;
const DEFAULT_SESSION_SEC = 8 * 3600;
const FETCH_TIMEOUT_MS = 20_000;

export type RenewErrorCode = "NOT_CONFIGURED" | "UNKNOWN_ACCOUNT" | "COOLDOWN" | "LOGIN_FAILED" | "NO_PENDING" | "CODE_INVALID" | "SESSION_INVALID" | "UPSTREAM";

export class RenewError extends Error {
  readonly code: RenewErrorCode;
  constructor(code: RenewErrorCode, message: string = code) {
    super(message);
    this.code = code;
  }
}

type Account = {label: string; id: string; password: string};

function loadAccounts(): Account[] {
  const raw = process.env.PICKKO_ACCOUNTS;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.flatMap(item => {
          const row = item as {label?: unknown; id?: unknown; pw?: unknown};
          return typeof row.label === "string" && typeof row.id === "string" && typeof row.pw === "string" && row.label && row.id && row.pw
            ? [{label: row.label, id: row.id, password: row.pw}] : [];
        });
      }
    } catch {
      return [];
    }
    return [];
  }
  const id = process.env.PICKKO_ID;
  const password = process.env.PICKKO_PW;
  return id && password ? [{label: "관리자", id, password}] : [];
}

export function listAccountLabels(): string[] {
  return loadAccounts().map(account => account.label);
}

const digest = (value: string) => createHash("sha256").update(value).digest();

export async function issueRenewToken(): Promise<string> {
  const existing = await getValue(TOKEN_KEY);
  if (existing !== null) return existing;
  const token = randomBytes(32).toString("hex");
  await setValue(TOKEN_KEY, token, TOKEN_TTL_SEC);
  return token;
}

export async function checkRenewToken(candidate: unknown): Promise<boolean> {
  if (typeof candidate !== "string" || candidate.length < 32 || candidate.length > 128) return false;
  const token = await getValue(TOKEN_KEY);
  return token !== null && timingSafeEqual(digest(candidate), digest(token));
}

export async function revokeRenewToken(): Promise<void> {
  await deleteValue(TOKEN_KEY);
}

type Cookies = Map<string, {value: string; maxAgeSec: number | null}>;

function parseSetCookie(lines: string[]): Cookies {
  const cookies: Cookies = new Map();
  for (const line of lines) {
    const [pair, ...attributes] = line.split(";");
    const index = pair.indexOf("=");
    if (index <= 0) continue;
    const maxAge = attributes.map(item => item.trim()).find(item => /^max-age=/i.test(item));
    cookies.set(pair.slice(0, index).trim(), {value: pair.slice(index + 1).trim(), maxAgeSec: maxAge ? Number(maxAge.split("=")[1]) : null});
  }
  return cookies;
}

async function request(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${BASE_URL}${path}`, {...init, redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)}).catch(() => {
    throw new RenewError("UPSTREAM", "Pickko 요청 실패");
  });
}

async function notifyRenewed(expiresAt: number, label: string | null): Promise<void> {
  const kst = new Date(expiresAt + 9 * 3600_000).toISOString();
  const text = `Pickko 세션을 갱신했어요${label ? ` (${label})` : ""}.\n만료: ${kst.slice(5, 10).replace("-", "/")} ${kst.slice(11, 16)}`;
  try {
    await sendKakaoText(text);
  } catch (error) {
    console.error("[renew] 갱신 알림 실패:", error instanceof Error ? error.message : "unknown");
  }
}

async function storeSession(cookies: Cookies, label: string | null): Promise<number> {
  const session = cookies.get(SESSION_COOKIE);
  if (!session) throw new RenewError("SESSION_INVALID", "세션 쿠키를 받지 못했습니다");
  const cookie = `${SESSION_COOKIE}=${session.value}`;
  const probe = await request("/api/v2/ops/frame?only=members&sort=mb_step&dir=asc&search=01000000000", {
    headers: {cookie, accept: "application/json", "user-agent": USER_AGENT},
  });
  if (!probe.ok) throw new RenewError("SESSION_INVALID", `세션 확인 실패 (status ${probe.status})`);
  const expiresAt = Date.now() + (session.maxAgeSec ?? DEFAULT_SESSION_SEC) * 1000 - SESSION_MARGIN_MS;
  await saveSession({cookie, expiresAt});
  await deleteValue(PENDING_KEY);
  await deleteValue(PENDING_LABEL_KEY);
  await revokeRenewToken();
  await releaseKey("pickko:alert:missing").catch(() => undefined);
  await notifyRenewed(expiresAt, label);
  return expiresAt;
}

export async function requestCode(accountIndex: number): Promise<{state: "CODE_SENT"} | {state: "SESSION_SAVED"; expiresAt: number}> {
  const accounts = loadAccounts();
  if (accounts.length === 0) throw new RenewError("NOT_CONFIGURED", "PICKKO_ACCOUNTS 또는 PICKKO_ID / PICKKO_PW 환경변수가 없습니다");
  const account = Number.isInteger(accountIndex) ? accounts[accountIndex] : undefined;
  if (account === undefined) throw new RenewError("UNKNOWN_ACCOUNT", "없는 계정입니다");
  const failedKey = `pickko:renew:login-failed:${accountIndex}`;
  if (await getValue(failedKey) !== null) throw new RenewError("COOLDOWN", "로그인 실패 후 대기 중입니다");
  if (!(await claimKey(`pickko:renew:sms:${accountIndex}`, SMS_COOLDOWN_SEC))) throw new RenewError("COOLDOWN", "인증 문자는 1분에 한 번만 보낼 수 있습니다");

  const form = new FormData();
  form.set("mn_id", account.id);
  form.set("mn_pw", account.password);
  const login = await request("/manager/login/proc/login.html", {
    method: "POST", body: form,
    headers: {origin: BASE_URL, referer: `${BASE_URL}/manager/login.html`, "user-agent": USER_AGENT},
  });
  const result = (await login.json().catch(() => null)) as {result?: unknown} | null;
  if (!login.ok || !result?.result) {
    await setValue(failedKey, "1", LOGIN_FAILURE_COOLDOWN_SEC);
    throw new RenewError("LOGIN_FAILED", `로그인 실패 (status ${login.status})`);
  }
  const cookies = parseSetCookie(login.headers.getSetCookie());
  const pending = cookies.get(MFA_COOKIE);
  if (!pending) return {state: "SESSION_SAVED", expiresAt: await storeSession(cookies, account.label)};
  await setValue(PENDING_KEY, `${MFA_COOKIE}=${pending.value}`, PENDING_TTL_SEC);
  await setValue(PENDING_LABEL_KEY, account.label, PENDING_TTL_SEC);
  return {state: "CODE_SENT"};
}

export async function submitCode(code: string): Promise<{expiresAt: number}> {
  if (!/^\d{6}$/.test(code)) throw new RenewError("CODE_INVALID", "인증번호는 숫자 6자리입니다");
  const pending = await getValue(PENDING_KEY);
  const label = await getValue(PENDING_LABEL_KEY);
  if (pending === null) throw new RenewError("NO_PENDING", "인증 요청이 없거나 만료되었습니다");
  const verify = await request("/api/v2/login/mfa/verify", {
    method: "POST",
    headers: {cookie: pending, "content-type": "application/json", accept: "application/json", origin: BASE_URL, referer: `${BASE_URL}/manager/login?step=mfa&rc=1`, "user-agent": USER_AGENT},
    body: JSON.stringify({code}),
  });
  const result = (await verify.json().catch(() => null)) as {result?: unknown} | null;
  if (!verify.ok || !result?.result) throw new RenewError("CODE_INVALID", `인증 실패 (status ${verify.status})`);
  return {expiresAt: await storeSession(parseSetCookie(verify.headers.getSetCookie()), label)};
}
