"use client";
import {useState, type FormEvent} from "react";

const MESSAGES: Record<string, string> = {
  TOO_MANY: "시도가 너무 많아요. 10분 뒤에 다시 시도해 주세요.",
  COOLDOWN: "인증 문자는 1분에 한 번만 보낼 수 있어요. 잠시 후 다시 눌러 주세요.",
  LOGIN_FAILED: "Pickko 로그인에 실패했어요. 계정 정보를 확인해 주세요. 10분간 다시 시도할 수 없어요.",
  UNKNOWN_ACCOUNT: "선택한 계정을 찾지 못했어요. 페이지를 새로고침해 주세요.",
  NOT_CONFIGURED: "서버에 Pickko 계정 정보가 설정되어 있지 않아요.",
  NO_PENDING: "인증 요청이 만료되었어요. 처음부터 다시 시도해 주세요.",
  CODE_INVALID: "인증번호가 맞지 않아요. 다시 확인해 주세요.",
  SESSION_INVALID: "세션을 확인하지 못했어요. 처음부터 다시 시도해 주세요.",
  UPSTREAM: "Pickko에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
};

type Step = "start" | "code" | "done";

export default function RenewForm({token, accounts}: {token: string; accounts: string[]}) {
  const [step, setStep] = useState<Step>("start");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function call(path: string, payload: object): Promise<{ok: boolean; state?: string; code?: string} | null> {
    setLoading(true);
    setFailure(null);
    try {
      const response = await fetch(path, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({token, ...payload})});
      if (response.status === 404) {
        setFailure("이 링크는 더 이상 사용할 수 없어요.");
        return null;
      }
      return (await response.json()) as {ok: boolean; state?: string; code?: string};
    } catch {
      setFailure(MESSAGES.UPSTREAM);
      return null;
    } finally {
      setLoading(false);
    }
  }

  async function start(account: number) {
    if (loading) return;
    const data = await call("/api/renew/start", {account});
    if (data === null) return;
    if (!data.ok) setFailure(MESSAGES[data.code ?? ""] ?? MESSAGES.UPSTREAM);
    else setStep(data.state === "SESSION_SAVED" ? "done" : "code");
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    const data = await call("/api/renew/verify", {code});
    if (data === null) return;
    if (!data.ok) setFailure(MESSAGES[data.code ?? ""] ?? MESSAGES.UPSTREAM);
    else setStep("done");
  }

  return <div className="pk-card">
    <h1 className="pk-title">Pickko 세션을<br />갱신해요</h1>
    {step === "start" && <>
      <p className="pk-desc">본인 이름을 누르면 그 계정에 등록된 휴대폰으로 인증번호 6자리가 문자로 가요.</p>
      {accounts.length === 0 && <p className="pk-error">{MESSAGES.NOT_CONFIGURED}</p>}
      {accounts.map((label, index) => <button key={index} className="pk-submit" type="button" onClick={() => start(index)} disabled={loading}>{loading ? "보내는 중…" : `${label} 번호로 인증 문자 받기`}</button>)}
    </>}
    {step === "code" && <form className="pk-form" onSubmit={verify}>
      <p className="pk-desc">문자로 받은 인증번호 6자리를 5분 안에 입력해 주세요.</p>
      <label className="pk-label" htmlFor="code">인증번호</label>
      <input id="code" className="pk-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6자리"
        value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      <button className="pk-submit" type="submit" disabled={loading || code.length !== 6}>{loading ? "확인하는 중…" : "인증하고 갱신하기"}</button>
    </form>}
    {step === "done" && <p className="pk-result pk-row-main" role="status">세션을 갱신했어요. 이 링크는 이제 사용할 수 없어요.</p>}
    <div aria-live="polite">{failure && <p className="pk-error">{failure}</p>}</div>
  </div>;
}
