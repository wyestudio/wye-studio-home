"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { dateLabel } from "@/lib/groupPricing";
import { importInventoryPurchases } from "./actions";

/**
 * 붙여 넣기 입력 — 영수증 · 주문 내역을 한 줄에 「품목, 수량, 금액, 날짜, 메모」 로 옮겨 붙여 넣으면 구매 기록이 한 번에 들어간다.
 * 사진을 Claude 에게 보여 주고 이 모양으로 만들어 달라고 하면 된다(관리자에 AI 는 넣지 않는다 — 대표님).
 * 먼저 「미리 보기」 로 어떤 품목에 들어가는지 확인한 뒤 「기록 넣기」.
 */
type Preview = { line: number; name: string; matched: string | null; qty: number; price: number | null; moved_on: string };

export function InventoryBulk() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [createMissing, setCreateMissing] = useState(false);
  const [preview, setPreview] = useState<Preview[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (dryRun: boolean) =>
    startTransition(async () => {
      setNote(null);
      const res = await importInventoryPurchases({ text, createMissing, dryRun });
      if ("error" in res) {
        setErrors([res.error]);
        setPreview(null);
        return;
      }
      setPreview(res.preview);
      setErrors(res.errors);
      if (!dryRun && res.errors.length === 0) {
        setNote(`구매 기록 ${res.done}줄을 넣었습니다.`);
        setText("");
        setPreview(null);
        router.refresh();
      }
    });

  return (
    <AdminCard title="붙여 넣기 입력">
      <p className="text-body-sm text-muted">
        한 줄에 <span className="font-semibold text-foreground">품목, 수량, 금액, 날짜, 메모</span> 순서로 적어주세요. 금액 · 날짜 · 메모는 비워도 됩니다. 쉼표 대신 탭이나 「 | 」 도
        됩니다. 전부 <span className="font-semibold text-foreground">구매</span> 기록으로 들어가고, 품목 이름은 목록에서 가장 비슷한 것을 찾습니다.
      </p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-fill p-3 text-micro text-muted">{`얼음, 3, 9900, 2026-11-28, 쿠팡
쿨피스 에이드, 12, 15600
하리보 골드베렌 | 2 | 25,000 | 11.27 | 1kg 봉`}</pre>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPreview(null);
          setErrors([]);
        }}
        rows={8}
        aria-label="구매 내역"
        placeholder="여기에 붙여 넣기"
        className={`${adminInputClass} mt-3 min-h-40 py-2 font-mono`}
      />
      <label className="mt-2 flex items-center gap-2 text-body-sm text-foreground">
        <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} className="h-4 w-4" />
        목록에 없는 품목은 새로 등록(단위 「개」 · 분류 「기타」 — 나중에 품목 탭에서 고치세요)
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => run(true)} disabled={pending || !text.trim()} className={adminButtonClass("secondary")}>
          미리 보기
        </button>
        <button type="button" onClick={() => run(false)} disabled={pending || !preview || errors.length > 0} className={adminButtonClass("primary")}>
          {pending ? "등록 중…" : "기록 등록"}
        </button>
      </div>
      {errors.length > 0 && (
        <ul role="alert" className="mt-3 list-disc pl-5 text-body-sm text-danger">
          {errors.map((e, i) => (
            <li key={i}>{e}</li>
          ))}
        </ul>
      )}
      {note && (
        <p role="status" className="mt-3 text-body-sm text-confirm">
          {note}
        </p>
      )}
      {preview && preview.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-body-sm">
            <thead className="border-b border-border text-left text-label text-muted">
              <tr>
                <th className="px-3 py-2">줄</th>
                <th className="px-3 py-2">적은 이름</th>
                <th className="px-3 py-2">들어갈 품목</th>
                <th className="px-3 py-2 text-right">수량</th>
                <th className="px-3 py-2 text-right">금액</th>
                <th className="px-3 py-2">날짜</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((p) => (
                <tr key={p.line} className="border-b border-line-subtle last:border-0 tabular-nums">
                  <td className="px-3 py-2 text-muted">{p.line}</td>
                  <td className="px-3 py-2">{p.name}</td>
                  <td className={`px-3 py-2 ${p.matched ? "text-foreground" : "font-semibold text-wait"}`}>{p.matched ?? (createMissing ? "새 품목으로 등록" : "없음")}</td>
                  <td className="px-3 py-2 text-right">{p.qty}</td>
                  <td className="px-3 py-2 text-right">{p.price != null ? `${p.price.toLocaleString("ko-KR")}원` : ""}</td>
                  <td className="px-3 py-2">{dateLabel(p.moved_on)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminCard>
  );
}
