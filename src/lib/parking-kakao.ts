import {FREE_PRODUCTS} from "./iparking-products.ts";
import {iparking} from "./iparking-client.ts";
import type {ParkingNotice} from "./parking-register.ts";

export async function notifyParking({phone, car, usage}: ParkingNotice): Promise<void> {
  const token = process.env.KAKAO_BOT_TOKEN;
  const botGroupKey = process.env.KAKAO_BOT_GROUP_KEY;
  if (!token && !botGroupKey) return;
  if (!token || !botGroupKey) throw new Error("카카오톡 알림 설정 누락");

  const stock = await iparking.getStock(car.inotSeq).catch(() => null);
  const counts = FREE_PRODUCTS.map(({key, minutes}) => ({minutes, count: stock?.[key]}));
  const valid = stock && counts.every(({count}) => Number.isSafeInteger(count) && Number(count) >= 0);
  const remaining = valid
    ? counts.map(({minutes, count}) => `${minutes}분권 ${count}장`).join(" · ") +
      ` (총 ${counts.reduce((sum, {minutes, count}) => sum + minutes * Number(count), 0)}분)`
    : "조회 불가";
  const text = [
    "주차 등록 완료",
    `회원 전화번호: ${phone}`,
    `이용 좌석: ${usage.seat || "확인 불가"}`,
    `차량 번호: ${car.carNumber}`,
    `독서실 이용: ${usage.startTime}~${usage.endTime} (${Math.floor(usage.usedSeconds / 60)}분 ${usage.usedSeconds % 60}초)`,
    `등록된 주차 시간: ${usage.registerMinutes}분`,
    `등록 후 잔여 무료 쿠폰: ${remaining}`,
  ].join("\n");
  const response = await fetch("https://kapi.kakao.com/v1/bot/send_message", {
    method: "POST",
    headers: {Authorization: `KakaoAK ${token}`, "Content-Type": "application/json"},
    body: JSON.stringify({botGroupKey, skillResponse: {version: "2.0", template: {outputs: [{simpleText: {text}}]}}}),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("카카오 API 오류");
  const result = await response.json();
  if (result?.sendCount !== 1 || result?.errorCount !== 0) throw new Error("카카오 메시지 미전송");
}
