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
type Reply = {ok: boolean; state?: string; code?: string; expiresAt?: number};

function formatExpiry(epochMs: number): string {
  return new Date(epochMs).toLocaleString("ko-KR", {timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit"});
}

export default function RenewForm({token, accounts}: {token: string; accounts: string[]}) {
  const [step, setStep] = useState<Step>("start");
  const [selected, setSelected] = useState<number | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  async function call(path: string, payload: object): Promise<Reply | null> {
    setLoading(true);
    setFailure(null);
    try {
      const response = await fetch(path, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({token, ...payload})});
      if (response.status === 404) {
        setFailure("이 링크는 더 이상 사용할 수 없어요.");
        return null;
      }
      return (await response.json()) as Reply;
    } catch {
      setFailure(MESSAGES.UPSTREAM);
      return null;
    } finally {
      setLoading(false);
    }
  }

  function finish(data: Reply) {
    setExpiresAt(typeof data.expiresAt === "number" ? data.expiresAt : null);
    setStep("done");
  }

  async function start(account: number) {
    if (loading) return;
    setSelected(account);
    const data = await call("/api/renew/start", {account});
    if (data === null) setSelected(null);
    else if (!data.ok) { setFailure(MESSAGES[data.code ?? ""] ?? MESSAGES.UPSTREAM); setSelected(null); }
    else if (data.state === "SESSION_SAVED") finish(data);
    else setStep("code");
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    const data = await call("/api/renew/verify", {code});
    if (data === null) return;
    if (!data.ok) setFailure(MESSAGES[data.code ?? ""] ?? MESSAGES.UPSTREAM);
    else finish(data);
  }

  function restart() {
    setStep("start");
    setSelected(null);
    setCode("");
    setFailure(null);
  }

  return <div className="pk-card">
    {step !== "done" && <h1 className="pk-title">Pickko 세션을<br />갱신해요</h1>}
    {step === "start" && <>
      <p className="pk-desc">본인 이름을 누르면 그 계정에 등록된 휴대폰으로 인증번호 6자리가 문자로 가요.</p>
      {accounts.length === 0 && <p className="pk-error">{MESSAGES.NOT_CONFIGURED}</p>}
      <div className="pk-accounts">
        {accounts.map((label, index) => <button key={index} className="pk-account" type="button" onClick={() => start(index)}
          disabled={loading} aria-busy={loading && selected === index}>
          {label}
          <span>{loading && selected === index ? "문자를 보내는 중…" : "문자 받기"}</span>
        </button>)}
      </div>
    </>}
    {step === "code" && <form className="pk-form" onSubmit={verify}>
      <p className="pk-notice" role="note"><strong className="pk-inline">{selected !== null ? accounts[selected] : "선택한 계정"}</strong> 번호로 인증 문자를 보냈어요. 5분 안에 입력해 주세요.</p>
      <label className="pk-label" htmlFor="code">인증번호</label>
      <input id="code" className="pk-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6자리" autoFocus
        value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      <button className="pk-submit" type="submit" disabled={loading || code.length !== 6}>{loading ? "확인하는 중…" : "인증하고 갱신하기"}</button>
      <button className="pk-link" type="button" onClick={restart} disabled={loading}>다른 계정으로 받기</button>
    </form>}
    {step === "done" && <div className="pk-done" role="status">
      <div className="pk-done-icon" aria-hidden="true">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      </div>
      <h1 className="pk-done-title">세션을 갱신했어요</h1>
      <p className="pk-done-desc">
        {expiresAt !== null ? <><strong>{formatExpiry(expiresAt)}</strong>까지 주차 조회를 쓸 수 있어요.<br /></> : null}
        만료 30분 전에 다시 알려 드릴게요. 이 링크는 이제 사용할 수 없어요.
      </p>
      <a className="pk-secondary" href="/parking">주차 조회 화면 보기</a>
    </div>}
    <div aria-live="polite">{failure && <p className="pk-error">{failure}</p>}</div>
  </div>;
}
