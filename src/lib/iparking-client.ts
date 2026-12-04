import {decodeBody, encodeBody, extractBodyKey} from "./iparking-crypto.ts";
import {FREE_PRODUCT_KEYS} from "./iparking-products.ts";
import type {CarMatch, IParkingApi} from "./parking-register.ts";

const DEFAULT_BASE_URL = "https://imembers.iparking.co.kr";
const DEFAULT_ROUTE_UUID = "7e1c2d9a-4b6f-4a83-9d2f-1c7a0e5b3f62";
const API_TIMEOUT_MS = 15_000;
const LOGIN_COOLDOWN_MS = 60_000;
const SESSION_EXPIRED_CODES = new Set(["2031", "2041", "1009"]);

type Session = {accessToken: string; routeUuid: string};
type ApiResponse = {result?: string; code?: string; msg?: string; message?: string; resultData?: unknown; auth_data?: unknown; [key: string]: unknown};

let session: Session | null = null;
let bodyKey: Uint8Array | null = null;
let loginInFlight: Promise<Session> | null = null;
let lastLoginAttempt = 0;
let credentialsRejected = false;
let lot: {stor_seq: number; park_seq: number} | null = null;

function baseUrl(): string {
  return (process.env.IPARKING_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경변수 ${name}가 설정되지 않았습니다`);
  return value;
}

function pick(row: Record<string, unknown>, ...names: string[]): number | null {
  for (const name of names) {
    const value = Number(row[name]);
    if (Number.isInteger(value) && value > 0) return value;
  }
  return null;
}

async function lotIds(): Promise<{stor_seq: number; park_seq: number}> {
  if (lot) return lot;
  const overrideStor = Number(process.env.IPARKING_STOR_SEQ);
  const overridePark = Number(process.env.IPARKING_PARK_SEQ);
  if (overrideStor > 0 && overridePark > 0) return (lot = {stor_seq: overrideStor, park_seq: overridePark});

  const stores = rows(await call(`/api/members/store/list/${encodeURIComponent(requireEnv("IPARKING_ID"))}`, {}));
  const stor = stores.length === 1 ? pick(stores[0], "stor_seq", "storSeq") : null;
  if (stor === null) throw new Error(`iParking 매장을 하나로 특정하지 못했습니다 (${stores.length}개)`);
  const lots = rows(await call(`/api/members/parkinglot/list/${stor}`, {}));
  const park = lots.length === 1 ? pick(lots[0], "park_seq", "parkSeq") : null;
  if (park === null) throw new Error(`iParking 주차장을 하나로 특정하지 못했습니다 (${lots.length}개)`);
  return (lot = {stor_seq: stor, park_seq: park});
}

async function loadBodyKey(): Promise<Uint8Array> {
  if (bodyKey) return bodyKey;
  const override = process.env.IPARKING_BODY_KEY;
  if (override) {
    bodyKey = Uint8Array.from(atob(override), char => char.charCodeAt(0));
    return bodyKey;
  }
  const html = await (await fetch(`${baseUrl()}/`, {cache: "no-store", signal: AbortSignal.timeout(API_TIMEOUT_MS)})).text();
  const script = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
  if (!script) throw new Error("iParking 번들 경로를 찾지 못했습니다");
  const bundle = await (await fetch(`${baseUrl()}${script}`, {cache: "no-store", signal: AbortSignal.timeout(API_TIMEOUT_MS)})).text();
  bodyKey = extractBodyKey(bundle);
  return bodyKey;
}

async function rawPost(path: string, payload: unknown, auth: Session | null): Promise<ApiResponse & {httpStatus: number}> {
  const key = await loadBodyKey();
  const headers: Record<string, string> = {
    "content-type": "application/json;charset=UTF-8",
    accept: "application/json, text/javascript, */*; q=0.01",
    version: "2.0.0",
    "x-route-operation": auth?.routeUuid ?? DEFAULT_ROUTE_UUID,
  };
  if (auth) headers.authorization = auth.accessToken;
  const response = await fetch(`${baseUrl()}${path}`, {
    method: "POST",
    headers,
    body: await encodeBody(JSON.stringify(payload), key),
    cache: "no-store",
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  const text = await response.text();
  let json: ApiResponse = {};
  try {
    json = JSON.parse(text) as ApiResponse;
  } catch {
    if (response.ok) {
      try {
        json = JSON.parse(await decodeBody(text, key)) as ApiResponse;
      } catch {
        throw new Error(`iParking 응답을 해석하지 못했습니다 (status ${response.status})`);
      }
    }
  }
  return {...json, httpStatus: response.status};
}

async function login(): Promise<Session> {
  if (credentialsRejected) throw new Error("iParking 로그인 정보가 거부되어 재시도를 중단했습니다");
  const wait = lastLoginAttempt + LOGIN_COOLDOWN_MS - Date.now();
  if (wait > 0) throw new Error("iParking 로그인 재시도 대기 중입니다");
  lastLoginAttempt = Date.now();

  const response = await rawPost("/api/oauth/store/authorize", {
    client_id: requireEnv("IPARKING_ID"),
    client_pwd: requireEnv("IPARKING_PW"),
    client_os_type: "WEB",
    client_device_id: "",
    client_device_token: "",
    client_app_type: "imembers",
  }, null);
  const data = (response.auth_data ?? response.resultData) as {access_token?: string; operaionMappingUuid?: string} | undefined;
  if (response.result !== "0000" || !data?.access_token) {
    if (response.httpStatus === 200) credentialsRejected = true;
    throw new Error(`iParking 로그인 실패 (status ${response.httpStatus}, result=${String(response.result)})`);
  }
  return {accessToken: data.access_token, routeUuid: data.operaionMappingUuid ?? DEFAULT_ROUTE_UUID};
}

async function ensureSession(): Promise<Session> {
  if (session) return session;
  loginInFlight ??= login().then(
    result => { session = result; loginInFlight = null; return result; },
    error => { loginInFlight = null; throw error; },
  );
  return loginInFlight;
}

async function call(path: string, payload: Record<string, unknown>): Promise<ApiResponse> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const current = await ensureSession();
    const response = await rawPost(path, payload, current);
    const code = String(response.result ?? response.code ?? "");
    if (response.httpStatus === 403 || SESSION_EXPIRED_CODES.has(code)) {
      session = null;
      lastLoginAttempt = 0;
      continue;
    }
    if (response.httpStatus >= 400) throw new Error(`iParking 요청 실패 (${path}, status ${response.httpStatus})`);
    return response;
  }
  throw new Error(`iParking 세션을 갱신하지 못했습니다 (${path})`);
}

function assertSuccess(path: string, response: ApiResponse): void {
  if (response.result !== "0000") throw new Error(`iParking 처리 실패 (${path}, result=${String(response.result)})`);
}

function rows(response: ApiResponse): Record<string, unknown>[] {
  return Array.isArray(response.resultData) ? (response.resultData as Record<string, unknown>[]) : [];
}

export const iparking: IParkingApi = {
  async findCars(plateTail) {
    const response = await call("/api/members/discount/carlist", {car_number: plateTail, ...(await lotIds()), current_page: 1, page_size: 10});
    assertSuccess("carlist", response);
    return rows(response).flatMap(row => {
      const inotSeq = Number(row.inot_seq);
      const carNumber = typeof row.car_number === "string" ? row.car_number : "";
      return row.TF === "T" && Number.isInteger(inotSeq) && carNumber ? [{inotSeq, carNumber}] : [];
    });
  },

  async countApplied(inotSeq) {
    let total = 0;
    for (const searchOption of [1, 2]) {
      const response = await call("/api/members/discount/apply/list", {inot_seq: inotSeq, ...(await lotIds()), search_option: searchOption});
      assertSuccess("apply/list", response);
      total += rows(response).length;
    }
    return total;
  },

  async getStock(inotSeq) {
    const response = await call("/api/members/discount/product/list", {...(await lotIds()), inot_seq: inotSeq, call_step: 1});
    assertSuccess("product/list", response);
    const stock: Record<string, number> = {};
    for (const row of rows(response)) {
      const key = typeof row.discount_key === "string" ? row.discount_key : "";
      if (key) stock[key] = Number(row.remain_amount ?? 0);
    }
    return stock;
  },

  async apply(car: CarMatch, productKey, count) {
    if (!FREE_PRODUCT_KEYS.has(productKey)) throw new Error(`허용되지 않은 할인 상품입니다: ${productKey}`);
    const response = await call("/api/members/discount/apply", {
      ...(await lotIds()), inot_seq: car.inotSeq, car_number: car.carNumber, disc_count: count, discount_key: productKey, sdhm_memo: "", apply_type: "A",
    });
    assertSuccess("apply", response);
  },

  async cancel(car: CarMatch, productKey, count) {
    if (!FREE_PRODUCT_KEYS.has(productKey)) throw new Error(`허용되지 않은 할인 상품입니다: ${productKey}`);
    const response = await call("/api/members/discount/cancel", {
      ...(await lotIds()), inot_seq: car.inotSeq, car_number: car.carNumber, disc_count: count, discount_key: productKey,
    });
    assertSuccess("cancel", response);
  },
};
