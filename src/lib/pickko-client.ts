import type {MemberSummary, MemberView, PickkoApi} from "./parking-lookup.ts";
import {isServiceOpen} from "./parking-time.ts";
import {alertSessionMissing} from "./pickko-alert.ts";
import {clearSession, loadSession} from "./pickko-session.ts";

const BASE_URL = process.env.PICKKO_BASE_URL ?? "https://www.pickkoadmin.com";
const API_TIMEOUT_MS = 15_000;
const USER_AGENT = "studycap-parking/1.0";

export class PickkoError extends Error {}

export class PickkoSessionError extends PickkoError {
  readonly reason: "CLOSED" | "NO_SESSION";
  constructor(reason: "CLOSED" | "NO_SESSION") {
    super(reason === "CLOSED" ? "영업시간이 아니라 조회하지 않습니다" : "Pickko 세션이 없습니다. npm run pickko:auth 로 인증이 필요합니다");
    this.reason = reason;
  }
}

function routeLabel(path: string): string {
  return path.split("?")[0].replace(/\/\d+$/, "/:id");
}

async function getJson(path: string): Promise<unknown> {
  if (!isServiceOpen(Date.now() / 1000)) throw new PickkoSessionError("CLOSED");
  const session = await loadSession();
  if (session === null) {
    await alertSessionMissing();
    throw new PickkoSessionError("NO_SESSION");
  }
  const startedAt = Date.now();
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: {cookie: session.cookie, accept: "application/json", "user-agent": USER_AGENT},
    redirect: "manual",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  }).catch((error: unknown) => {
    throw new PickkoError(`조회 요청 실패 ${routeLabel(path)} (${Date.now() - startedAt}ms): ${error instanceof Error ? error.message : "unknown"}`);
  });
  console.info(`[pickko] ${routeLabel(path)} ${Date.now() - startedAt}ms status ${response.status}`);
  if (response.status === 401) {
    await clearSession().catch(() => undefined);
    await alertSessionMissing();
    throw new PickkoSessionError("NO_SESSION");
  }
  const isJson = response.headers.get("content-type")?.includes("application/json") === true;
  if (response.ok && isJson) return response.json();
  throw new PickkoError(`요청 실패 ${routeLabel(path)} (status ${response.status})`);
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null) throw new PickkoError(`응답 형식이 다릅니다: ${label}`);
  return value as Record<string, unknown>;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new PickkoError(`응답 형식이 다릅니다: ${label}`);
  return value;
}

export const pickko: PickkoApi = {
  async searchMembers(phoneDigits: string): Promise<MemberSummary[]> {
    const data = asRecord(await getJson(`/api/v2/ops/frame?only=members&sort=mb_step&dir=asc&search=${encodeURIComponent(phoneDigits)}`), "frame");
    const list = asArray(asRecord(data.members, "frame.members").list, "frame.members.list");
    return list.map(item => {
      const row = asRecord(item, "member");
      if (typeof row.mbNo !== "number" || typeof row.mbPhone !== "string") throw new PickkoError("응답 형식이 다릅니다: member 필드");
      return {mbNo: row.mbNo, mbPhone: row.mbPhone};
    });
  },

  async getMemberView(mbNo: number): Promise<MemberView> {
    const data = asRecord(await getJson(`/api/v2/ops/member-view/${mbNo}`), "member-view");
    if (typeof data.now !== "number") throw new PickkoError("응답 형식이 다릅니다: now");
    const times = asArray(data.times, "member-view.times").map(item => {
      const row = asRecord(item, "times");
      if (typeof row.tmStart !== "string" || typeof row.tmTime !== "number") throw new PickkoError("응답 형식이 다릅니다: times 필드");
      return {tmStart: row.tmStart, tmEnd: typeof row.tmEnd === "string" && row.tmEnd !== "" ? row.tmEnd : null, tmTime: row.tmTime};
    });
    const member = data.member;
    const seat = member && typeof member === "object" && "stIdx" in member ? member.stIdx : undefined;
    return {now: data.now, times, ...(typeof seat === "string" && seat.trim().length > 0 && {seat})};
  },
};
