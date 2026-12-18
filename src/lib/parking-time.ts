const KST_OFFSET_SEC = 9 * 3600;
const BUSINESS_DAY_START_OFFSET_SEC = 90 * 60;
const OPEN_MINUTE_OF_DAY = 8 * 60;

export const REQUEST_WINDOW_MINUTES = 15;

export function kstToEpochSec(kstDateTime: string): number {
  return Date.parse(`${kstDateTime.replace(" ", "T")}+09:00`) / 1000;
}

export function toRegisterMinutes(usedSeconds: number): number {
  return Math.ceil(Math.max(0, usedSeconds) / (10 * 60)) * 10 + 10;
}

export function formatDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

export function kstDateString(epochSec: number): string {
  return new Date((epochSec + KST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
}

export function businessDateString(epochSec: number): string {
  return kstDateString(epochSec - BUSINESS_DAY_START_OFFSET_SEC);
}

export function isServiceOpen(epochSec: number): boolean {
  const minuteOfDay = Math.floor(((epochSec + KST_OFFSET_SEC) % 86400) / 60);
  return minuteOfDay >= OPEN_MINUTE_OF_DAY || minuteOfDay < BUSINESS_DAY_START_OFFSET_SEC / 60;
}

export function estimatedExitTime(segmentStart: string, registerMinutes: number): string | null {
  const exit = new Date((kstToEpochSec(segmentStart) + KST_OFFSET_SEC + registerMinutes * 60) * 1000);
  if (!Number.isFinite(exit.getTime())) return null;
  const local = exit.toISOString();
  const time = local.slice(11, 16);
  const date = local.slice(0, 10);
  return date === segmentStart.slice(0, 10) ? time : `${date} ${time}`;
}
