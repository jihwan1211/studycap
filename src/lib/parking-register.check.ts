import assert from "node:assert/strict";
import {decomposeMinutes} from "./iparking-products.ts";
import {decodeBody, encodeBody} from "./iparking-crypto.ts";
import {normalizePlate, registerParking, type CarMatch, type IParkingApi, type RegisterDeps} from "./parking-register.ts";
import type {PickkoApi} from "./parking-lookup.ts";

assert.deepEqual(decomposeMinutes(90), [{key: "AAT60F_1", count: 1}, {key: "AAT30F_1", count: 1}]);
assert.deepEqual(decomposeMinutes(100), [{key: "AAT60F_1", count: 1}, {key: "AAT30F_1", count: 1}, {key: "AAT10F_1", count: 1}]);
assert.deepEqual(decomposeMinutes(10), [{key: "AAT10F_1", count: 1}]);
assert.deepEqual(decomposeMinutes(240), [{key: "AAT60F_1", count: 4}]);
assert.throws(() => decomposeMinutes(0));
assert.throws(() => decomposeMinutes(15));

assert.equal(normalizePlate("344 구 2983"), "344구2983");
assert.equal(normalizePlate("12가3456"), "12가3456");
assert.equal(normalizePlate("2983"), null);
assert.equal(normalizePlate("서울12가3456"), null);

const key = Uint8Array.from({length: 32}, (_, i) => i + 1);
const sample = '{"stor_seq":334935,"park_seq":5591,"call_step":0}';
const encoded = await encodeBody(sample, key);
assert.equal(await decodeBody(encoded, key), sample);
assert.equal(atob(await encodeBody("{}", key)).endsWith("\n"), true);

const NOW = Date.UTC(2026, 10, 24, 4, 0, 0) / 1000;
const pickko: PickkoApi = {
  async searchMembers() { return [{mbNo: 7, mbPhone: "010-1111-2222"}]; },
  async getMemberView() { return {now: NOW, times: [{tmStart: "2026-11-24 11:30:00", tmEnd: "2026-11-24 12:50:00", tmTime: 80 * 60}]}; },
};
const CAR: CarMatch = {inotSeq: 1, carNumber: "344구2983"};

function harness(overrides: Partial<IParkingApi> = {}, claimed = new Set<string>()) {
  const calls: string[] = [];
  const iparking: IParkingApi = {
    async findCars() { return [CAR]; },
    async countApplied() { return 0; },
    async getStock() { return {AAT60F_1: 10, AAT30F_1: 10, AAT10F_1: 10}; },
    async apply(_car, productKey, count) { calls.push(`apply ${productKey} x${count}`); },
    async cancel(_car, productKey, count) { calls.push(`cancel ${productKey} x${count}`); },
    ...overrides,
  };
  const deps: RegisterDeps = {
    pickko, iparking,
    async claim(k) { if (claimed.has(k)) return false; claimed.add(k); return true; },
    async release(k) { claimed.delete(k); },
  };
  return {deps, calls, claimed};
}

const INPUT = {phone: "01011112222", plate: "344구2983"};

{
  const {deps, calls, claimed} = harness();
  const result = await registerParking(deps, INPUT);
  assert.deepEqual(result, {ok: true, carNumber: "344구2983", registerMinutes: 90, startTime: "11:30", endTime: "12:50"});
  assert.deepEqual(calls, ["apply AAT60F_1 x1", "apply AAT30F_1 x1"]);
  assert.equal(claimed.size, 1);
  assert.deepEqual(await registerParking({...deps, claim: harness({}, claimed).deps.claim}, INPUT), {ok: false, code: "ALREADY_REGISTERED"});
}
{
  const {deps, calls} = harness();
  assert.deepEqual(await registerParking(deps, {...INPUT, plate: "abc"}), {ok: false, code: "INVALID_PLATE"});
  assert.deepEqual(calls, []);
}
{
  const {deps, claimed} = harness({async findCars() { return []; }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "CAR_NOT_FOUND"});
  assert.equal(claimed.size, 0);
}
{
  const {deps} = harness({async findCars() { return [{inotSeq: 2, carNumber: "111가2983"}]; }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "CAR_NOT_FOUND"});
}
{
  const {deps} = harness({async findCars() { return [CAR, {inotSeq: 9, carNumber: "344구2983"}]; }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "CAR_MULTIPLE"});
}
{
  const {deps, calls, claimed} = harness({async countApplied() { return 1; }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "ALREADY_DISCOUNTED"});
  assert.deepEqual(calls, []);
  assert.equal(claimed.size, 0);
}
{
  const {deps, calls} = harness({async getStock() { return {AAT60F_1: 0, AAT30F_1: 3}; }});
  assert.equal((await registerParking(deps, INPUT)).ok, true);
  assert.deepEqual(calls, ["apply AAT30F_1 x3"]);
}
{
  const {deps, calls} = harness({async getStock() { return {AAT30F_1: 2, AAT10F_1: 3}; }});
  assert.equal((await registerParking(deps, INPUT)).ok, true);
  assert.deepEqual(calls, ["apply AAT30F_1 x2", "apply AAT10F_1 x3"]);
}
{
  const {deps, calls, claimed} = harness({async getStock() { return {AAT60F_1: 1, AAT10F_1: 2}; }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "STOCK_SHORT"});
  assert.deepEqual(calls, []);
  assert.equal(claimed.size, 0);
}
{
  const {deps, calls, claimed} = harness({async apply(_car, productKey) { calls2.push(productKey); if (productKey === "AAT30F_1") throw new Error("fail"); }, async cancel(_car, productKey) { calls2.push(`cancel ${productKey}`); }});
  const calls2: string[] = [];
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "APPLY_FAILED"});
  assert.deepEqual(calls2, ["AAT60F_1", "AAT30F_1", "cancel AAT60F_1"]);
  assert.deepEqual(calls, []);
  assert.equal(claimed.size, 0);
}
{
  const {deps, claimed} = harness({async apply(_car, productKey) { if (productKey === "AAT30F_1") throw new Error("fail"); }, async cancel() { throw new Error("cancel fail"); }});
  assert.deepEqual(await registerParking(deps, INPUT), {ok: false, code: "ROLLBACK_FAILED"});
  assert.equal(claimed.size, 1);
}
{
  const {deps, claimed} = harness({async findCars() { throw new Error("network"); }});
  await assert.rejects(registerParking(deps, INPUT), /network/);
  assert.equal(claimed.size, 0);
}
{
  const {deps} = harness();
  assert.deepEqual(await registerParking({...deps, pickko: {...pickko, async searchMembers() { return []; }}}, INPUT), {ok: false, code: "NOT_FOUND"});
}

console.log("parking-register checks passed");
