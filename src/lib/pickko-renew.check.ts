import assert from "node:assert/strict";

delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
const {checkRenewToken, issueRenewToken, listAccountLabels, requestCode, revokeRenewToken, submitCode, RenewError} = await import("./pickko-renew.ts");

assert.equal(await checkRenewToken("a".repeat(64)), false);
assert.deepEqual(listAccountLabels(), []);
await assert.rejects(requestCode(0), (error: unknown) => error instanceof RenewError && error.code === "NOT_CONFIGURED");
process.env.PICKKO_ACCOUNTS = JSON.stringify([{label: "가", id: "a", pw: "b"}, {label: "나", id: "c", pw: "d"}, {label: "x"}]);
assert.deepEqual(listAccountLabels(), ["가", "나"]);
await assert.rejects(requestCode(5), (error: unknown) => error instanceof RenewError && error.code === "UNKNOWN_ACCOUNT");
await assert.rejects(requestCode(-1), (error: unknown) => error instanceof RenewError && error.code === "UNKNOWN_ACCOUNT");
delete process.env.PICKKO_ACCOUNTS;
const token = await issueRenewToken();
assert.match(token, /^[0-9a-f]{64}$/);
assert.equal(await issueRenewToken(), token);
assert.equal(await checkRenewToken(token), true);
assert.equal(await checkRenewToken(token.slice(0, -1) + (token.endsWith("0") ? "1" : "0")), false);
assert.equal(await checkRenewToken(undefined), false);
assert.equal(await checkRenewToken("short"), false);
await assert.rejects(submitCode("12345"), (error: unknown) => error instanceof RenewError && error.code === "CODE_INVALID");
await assert.rejects(submitCode("123456"), (error: unknown) => error instanceof RenewError && error.code === "NO_PENDING");
await revokeRenewToken();
assert.equal(await checkRenewToken(token), false);
console.log("pickko-renew checks passed");
