"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AdminBadge, adminButtonClass } from "@/components/admin/ui";
import { lockFinance } from "../unlock/actions";

/** 잠금이 몇 분 남았는지 + 「지금 잠그기」. 시간이 다 되면 잠금 화면으로 보낸다. backTo 는 다시 열었을 때 돌아올 화면. */
export function LockNowButton({ expiresAt, backTo = "/finance/expenses" }: { expiresAt: number; backTo?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((expiresAt - Date.now()) / 60000)));

  useEffect(() => {
    const tick = () => {
      const m = Math.max(0, Math.ceil((expiresAt - Date.now()) / 60000));
      setLeft(m);
      if (m === 0) router.refresh(); // 서버가 잠금 화면으로 보낸다
    };
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [expiresAt, router]);

  const lock = () =>
    start(async () => {
      await lockFinance();
      router.push(`/finance/unlock?redirect=${encodeURIComponent(backTo)}`);
      router.refresh();
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <AdminBadge tone={left <= 5 ? "warn" : "done"}>잠금 열림 · {left}분 남음</AdminBadge>
      <button type="button" onClick={lock} disabled={pending} className={adminButtonClass("secondary")}>
        {pending ? "잠그는 중…" : "지금 잠그기"}
      </button>
    </div>
  );
}
