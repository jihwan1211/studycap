import assert from "node:assert/strict";
import {isServiceOpen, kstToEpochSec} from "./parking-time.ts";
import {clearSession, loadSession, saveSession} from "./pickko-session.ts";

const at = (kst: string) => kstToEpochSec(`2026-12-18 ${kst}:00`);
assert.equal(isServiceOpen(at("07:59")), false);
assert.equal(isServiceOpen(at("08:00")), true);
assert.equal(isServiceOpen(at("23:59")), true);
assert.equal(isServiceOpen(at("00:00")), true);
assert.equal(isServiceOpen(at("01:29")), true);
assert.equal(isServiceOpen(at("01:30")), false);
assert.equal(isServiceOpen(at("04:00")), false);

const now = Date.now();
assert.equal(await loadSession(now), null);
await saveSession({cookie: "pickko_session=abc", expiresAt: now + 3600_000}, now);
assert.deepEqual(await loadSession(now), {cookie: "pickko_session=abc", expiresAt: now + 3600_000});
assert.equal(await loadSession(now + 3600_001), null);
await assert.rejects(saveSession({cookie: "x", expiresAt: now - 1}, now));
await clearSession();
assert.equal(await loadSession(now), null);
console.log("pickko-session checks passed");
