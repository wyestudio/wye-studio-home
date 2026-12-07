"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminButton, AdminField, adminInputClass } from "@/components/admin/ui";
import { confirmDeviceEnroll, removeDevice, revokeSessions, startDeviceEnroll } from "./actions";

export function EnrollDevice() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [setup, setSetup] = useState<{ secret: string; qr: string; uri: string } | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (!setup) {
    return (
      <div>
        {done && <p className="mb-3 text-body-sm text-confirm">{done}</p>}
        {error && (
          <p role="alert" className="mb-3 text-body-sm text-danger">
            {error}
          </p>
        )}
        <AdminButton
          variant="primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              setDone(null);
              const res = await startDeviceEnroll();
              if ("error" in res) setError(res.error);
              else setSetup(res);
            })
          }
        >
          {pending ? "준비 중…" : "기기 등록"}
        </AdminButton>
      </div>
    );
  }

  return (
    <form
      className="grid gap-4 md:grid-cols-[auto_1fr]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          const res = await confirmDeviceEnroll(name, setup.secret, code);
          if ("error" in res) {
            setError(res.error);
            return;
          }
          setSetup(null);
          setName("");
          setCode("");
          setDone(res.message ?? "등록했습니다.");
          router.refresh();
        });
      }}
    >
      <div>
        {/* eslint-disable-next-line @next/next/no-img-element -- 서버가 만든 data: 주소라 이미지 최적화 대상이 아니다 */}
        <img src={setup.qr} alt="OTP 앱으로 찍는 QR" width={200} height={200} className="rounded-lg border border-line bg-white" />
        <p className="mt-2 max-w-52 break-all font-mono text-body-sm text-muted">{setup.secret}</p>
        <CopyButton text={setup.secret} />
        {/* 이 화면을 휴대폰으로 보고 있으면 QR 을 찍을 수 없다 — otpauth 주소를 누르면 OTP 앱이 바로 열린다. */}
        <a href={setup.uri} className="mt-2 block text-body-sm text-muted underline underline-offset-4 hover:text-foreground">
          휴대폰이면 OTP 앱에서 바로 열기
        </a>
      </div>
      <div className="grid content-start gap-4">
        <p className="text-body-sm text-muted">
          1. 휴대폰 OTP 앱에서 「추가」 를 누르고 QR 을 찍습니다. 찍을 수 없으면 「글자 복사」 로 옮겨 「설정 키 입력」 에 붙여 넣거나,
          이 화면을 휴대폰으로 보고 있다면 「OTP 앱에서 바로 열기」 를 누릅니다.
          <br />
          2. 이 기기를 쓰는 사람을 알 수 있게 이름을 적고, 앱에 보이는 6자리를 넣습니다.
        </p>
        <AdminField label="기기 이름" htmlFor="mfa-name" hint="예: 대표 휴대폰, 매니저 김OO">
          <input id="mfa-name" className={adminInputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required />
        </AdminField>
        <AdminField label="앱에 보이는 6자리" htmlFor="mfa-code" error={error}>
          <input
            id="mfa-code"
            className={adminInputClass}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            required
          />
        </AdminField>
        <div className="flex gap-2">
          <AdminButton type="submit" variant="primary" disabled={pending || code.length !== 6 || !name.trim()}>
            {pending ? "등록 중…" : "등록"}
          </AdminButton>
          <AdminButton disabled={pending} onClick={() => setSetup(null)}>
            취소
          </AdminButton>
        </div>
      </div>
    </form>
  );
}

/** 비밀값 복사 — 휴대폰에서 QR 을 못 찍을 때 글자로 옮긴다. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  async function copy() {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 클립보드 권한이 없는 브라우저 — 숨은 입력칸을 골라 복사한다(입력칸이라 복사 막기에도 안 걸린다).
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) {
        setFailed(true);
        return;
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div className="mt-2">
      <AdminButton onClick={copy}>{copied ? "복사됨" : "글자 복사"}</AdminButton>
      {failed && <p className="mt-1 text-body-sm text-danger">복사하지 못했습니다. 글자를 직접 옮겨 적어주세요.</p>}
    </div>
  );
}

export function RemoveDeviceButton({ id, name, last }: { id: string; name: string; last: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!confirming) {
    return (
      <AdminButton variant="danger" onClick={() => setConfirming(true)}>
        삭제
      </AdminButton>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-body-sm text-danger">
        {last ? `「${name}」 을 지우면 2단계 인증이 꺼집니다.` : `「${name}」 과 그 기기의 로그인을 끊습니다.`}
      </span>
      <AdminButton
        variant="danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await removeDevice(id);
            if ("error" in res) setError(res.error);
            else router.refresh();
          })
        }
      >
        {pending ? "삭제 중…" : "삭제"}
      </AdminButton>
      <AdminButton disabled={pending} onClick={() => setConfirming(false)}>
        취소
      </AdminButton>
      {error && <span className="text-body-sm text-danger">{error}</span>}
    </div>
  );
}

export function RevokeButton({ target, label }: { target: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <AdminButton
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await revokeSessions(target);
            if ("error" in res) setError(res.error);
            else router.refresh();
          })
        }
      >
        {pending ? "처리 중…" : label}
      </AdminButton>
      {error && <span className="text-body-sm text-danger">{error}</span>}
    </div>
  );
}
