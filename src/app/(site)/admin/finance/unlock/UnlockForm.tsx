"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminField, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { unlockFinance } from "./actions";

/** 재무 비밀번호 한 칸. 맞으면 돌아갈 주소로 간다. */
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
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <AdminField label="재무 비밀번호" htmlFor="finance-password" error={error || null}>
        <input
          id="finance-password"
          type="password"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
          className={adminInputClass}
          placeholder="••••••••"
        />
      </AdminField>
      <button type="submit" disabled={busy || !password} className={adminButtonClass("primary")}>
        {busy ? "확인 중…" : "열기"}
      </button>
    </form>
  );
}
