"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { unlockFinance } from "./actions";

/** 재무 비밀번호 한 칸 + 큰 「열기」 버튼. 맞으면 돌아갈 주소로 간다. */
export function UnlockForm({ redirectTo }: { redirectTo: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await unlockFinance(password);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <label htmlFor="finance-password" className="sr-only">
        재무 비밀번호
      </label>
      <input
        id="finance-password"
        type="password"
        autoComplete="off"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={busy}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "finance-password-error" : undefined}
        className={`${adminInputClass} min-h-13 text-center text-h3 tracking-widest`}
        placeholder="비밀번호"
      />
      {error && (
        <p id="finance-password-error" role="alert" className="text-center text-body-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || !password} className={`${adminButtonClass("primary")} min-h-13 w-full text-body`}>
        {busy ? "확인 중…" : "열기"}
      </button>
    </form>
  );
}
