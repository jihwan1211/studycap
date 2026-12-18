import {FREE_PRODUCTS} from "./iparking-products.ts";
import {iparking} from "./iparking-client.ts";
import {ParkingNoticeError, type ParkingNotice} from "./parking-register.ts";

function numericCode(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && /^-?\d{1,12}$/.test(value)) return Number(value);
}

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [hours, minutes, seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
}

export async function notifyParking({phone, car, usage}: ParkingNotice): Promise<void> {
  if (!process.env.KAKAO_BOT_TOKEN && !process.env.KAKAO_BOT_GROUP_KEY) return;

  const stock = await iparking.getStock(car.inotSeq).catch(() => null);
  const counts = FREE_PRODUCTS.map(({key, minutes}) => ({minutes, count: stock?.[key]}));
  const valid = stock && counts.every(({count}) => Number.isSafeInteger(count) && Number(count) >= 0);
  const remaining = valid
    ? counts.map(({minutes, count}) => `${minutes}분권 ${count}장`).join(" · ")
    : "조회 불가";
  const text = [
    "주차 등록 완료",
    `회원 전화번호: ${phone}`,
    `이용 좌석: ${usage.seat || "확인 불가"}`,
    `차량 번호: ${car.carNumber}`,
    `독서실 이용: ${usage.startTime}~${usage.endTime} (${formatDuration(usage.usedSeconds)})`,
    `등록된 주차 시간: ${formatDuration(usage.registerMinutes * 60)}`,
    `등록 후 잔여 무료 쿠폰: ${remaining}`,
  ].join("\n");
  await sendKakaoText(text);
}

export async function sendKakaoText(text: string): Promise<void> {
  const token = process.env.KAKAO_BOT_TOKEN;
  const botGroupKey = process.env.KAKAO_BOT_GROUP_KEY;
  if (!token && !botGroupKey) return;
  if (!token || !botGroupKey) {
    throw new ParkingNoticeError("missing_secret", {secret: token ? "KAKAO_BOT_GROUP_KEY" : "KAKAO_BOT_TOKEN"});
  }
  const signal = AbortSignal.timeout(5000);
  const response = await fetch("https://kapi.kakao.com/v1/bot/send_message", {
    method: "POST",
    headers: {Authorization: `KakaoAK ${token}`, "Content-Type": "application/json"},
    body: JSON.stringify({botGroupKey, skillResponse: {version: "2.0", template: {outputs: [{simpleText: {text}}]}}}),
    signal,
  }).catch(() => {
    throw new ParkingNoticeError(signal.aborted ? "timeout" : "fetch_failed");
  });
  const result = await response.json().catch(() => {
    throw new ParkingNoticeError(signal.aborted ? "timeout" : response.ok ? "invalid_response" : "api_error", {
      status: response.status,
    });
  });
  if (!response.ok) {
    throw new ParkingNoticeError("api_error", {
      status: response.status,
      kakaoCode: numericCode(result?.code),
      kakaoDetailCode: numericCode(result?.extras?.code),
    });
  }
  if (result?.sendCount !== 1 || result?.errorCount !== 0) {
    throw new ParkingNoticeError("delivery_failed", {
      status: response.status,
      sendCount: numericCode(result?.sendCount),
      errorCount: numericCode(result?.errorCount),
    });
  }
}
