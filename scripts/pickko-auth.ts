import {createInterface} from "node:readline/promises";
import {kvBackend} from "../src/lib/kv.ts";
import {listAccountLabels, RenewError, requestCode, submitCode} from "../src/lib/pickko-renew.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function report(expiresAt: number): void {
  const kst = new Date(expiresAt + 9 * 3600_000).toISOString().replace("T", " ").slice(0, 16);
  console.log(`세션을 저장했어요. 만료: ${kst} (KST)`);
}

if (kvBackend() !== "upstash") fail("UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN 이 없어 세션을 저장할 수 없습니다.");

try {
  const labels = listAccountLabels();
  if (labels.length === 0) fail("Pickko 계정 환경변수가 없습니다.");
  let account = 0;
  if (labels.length > 1) {
    const rl = createInterface({input: process.stdin, output: process.stdout});
    labels.forEach((label, index) => console.log(`${index + 1}. ${label}`));
    account = Number((await rl.question("계정 번호: ")).trim()) - 1;
    rl.close();
  }
  const started = await requestCode(account);
  if (started.state === "SESSION_SAVED") {
    report(started.expiresAt);
  } else {
    console.log("휴대폰으로 인증번호 6자리를 보냈어요. 5분 안에 입력해 주세요.");
    const rl = createInterface({input: process.stdin, output: process.stdout});
    const code = (await rl.question("인증번호: ")).trim();
    rl.close();
    report((await submitCode(code)).expiresAt);
  }
} catch (error) {
  fail(error instanceof RenewError ? `${error.code}: ${error.message}` : "알 수 없는 오류");
}
