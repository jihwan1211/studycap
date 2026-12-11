import {lookupParking, type LookupResult, type LookupFailureCode, type PickkoApi} from "./parking-lookup.ts";
import {decomposeMinutes, type ProductCount} from "./iparking-products.ts";

export type CarMatch = {inotSeq: number; carNumber: string};

export interface IParkingApi {
  findCars(plateTail: string): Promise<CarMatch[]>;
  countApplied(inotSeq: number): Promise<number>;
  getStock(inotSeq: number): Promise<Record<string, number>>;
  apply(car: CarMatch, productKey: string, count: number): Promise<void>;
  cancel(car: CarMatch, productKey: string, count: number): Promise<void>;
}

export type ParkingNotice = {
  phone: string;
  car: CarMatch;
  usage: Extract<LookupResult, {ok: true}>;
};

export class ParkingNoticeError extends Error {
  readonly details: Record<string, string | number | undefined>;

  constructor(message: string, details: Record<string, string | number | undefined> = {}) {
    super(message);
    this.details = details;
  }
}

export type RegisterDeps = {
  pickko: PickkoApi;
  iparking: IParkingApi;
  notify?(notice: ParkingNotice): Promise<void>;
  claim(key: string, ttlSec: number): Promise<boolean>;
  release(key: string): Promise<void>;
};

export type RegisterFailureCode =
  | LookupFailureCode
  | "INVALID_PLATE"
  | "CAR_NOT_FOUND"
  | "CAR_MULTIPLE"
  | "ALREADY_REGISTERED"
  | "ALREADY_DISCOUNTED"
  | "STOCK_SHORT"
  | "APPLY_FAILED"
  | "ROLLBACK_FAILED";

export type RegisterResult =
  | {ok: true; carNumber: string; registerMinutes: number; startTime: string; endTime: string}
  | {ok: false; code: RegisterFailureCode};

const CLAIM_TTL_SEC = 60 * 60;
const PLATE_PATTERN = /^\d{2,3}[가-힣]\d{4}$/;

export function normalizePlate(raw: string): string | null {
  const plate = raw.replace(/\s+/g, "");
  return PLATE_PATTERN.test(plate) ? plate : null;
}

async function rollback(iparking: IParkingApi, car: CarMatch, applied: ProductCount[]): Promise<boolean> {
  let clean = true;
  for (const item of [...applied].reverse()) {
    try {
      await iparking.cancel(car, item.key, item.count);
    } catch {
      clean = false;
    }
  }
  return clean;
}

export async function registerParking(deps: RegisterDeps, input: {phone: string; plate: string}): Promise<RegisterResult> {
  const plate = normalizePlate(input.plate);
  if (plate === null) return {ok: false, code: "INVALID_PLATE"};

  const lookup = await lookupParking(deps.pickko, input.phone);
  if (!lookup.ok) return lookup;

  const claimKey = `reg:${lookup.memberNo}:${lookup.segmentStart}`;
  if (!(await deps.claim(claimKey, CLAIM_TTL_SEC))) return {ok: false, code: "ALREADY_REGISTERED"};

  const fail = async (code: RegisterFailureCode): Promise<RegisterResult> => {
    await deps.release(claimKey);
    return {ok: false, code};
  };

  try {
    const cars = (await deps.iparking.findCars(plate.slice(-4))).filter(car => car.carNumber.replace(/\s+/g, "") === plate);
    if (cars.length === 0) return await fail("CAR_NOT_FOUND");
    if (cars.length > 1) return await fail("CAR_MULTIPLE");
    const car = cars[0];

    if ((await deps.iparking.countApplied(car.inotSeq)) > 0) return await fail("ALREADY_DISCOUNTED");

    const plan = decomposeMinutes(lookup.registerMinutes);
    const stock = await deps.iparking.getStock(car.inotSeq);
    if (plan.some(item => (stock[item.key] ?? 0) < item.count)) return await fail("STOCK_SHORT");

    const applied: ProductCount[] = [];
    try {
      for (const item of plan) {
        await deps.iparking.apply(car, item.key, item.count);
        applied.push(item);
      }
    } catch {
      if (await rollback(deps.iparking, car, applied)) return await fail("APPLY_FAILED");
      return {ok: false, code: "ROLLBACK_FAILED"};
    }

    if (deps.notify) {
      try {
        await deps.notify({phone: input.phone.replace(/\D/g, ""), car, usage: lookup});
      } catch (error) {
        console.error("[parking] 등록 완료 후 카카오톡 알림 실패", error instanceof ParkingNoticeError
          ? {reason: error.message, ...error.details}
          : {reason: "unexpected_error"});
      }
    }

    return {ok: true, carNumber: car.carNumber, registerMinutes: lookup.registerMinutes, startTime: lookup.startTime, endTime: lookup.endTime};
  } catch (error) {
    await deps.release(claimKey).catch(() => undefined);
    throw error;
  }
}
