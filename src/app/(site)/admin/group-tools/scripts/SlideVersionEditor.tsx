"use client";

import { useMemo, useState } from "react";
import { AdminBadge, AdminCard, adminButtonClass, adminInputClass } from "@/components/admin/ui";
import { SCRIPT_STAGES } from "@/lib/groupScript";
import { PAGE_TEXT_MAX, SLIDE_PAGES, VERSION_NAME_MAX, type SlidePages } from "@/lib/slideScript";
import { copySlideVersion, deleteSlideVersion, saveSlideVersion } from "../actions";
import { ActionNote, useGroupAction } from "../../group-bookings/[id]/GroupDetailClient";

/**
 * 단체 도구 › 대본 — 슬라이드 대본 버전(2026-12-20 대표님). 한 장 = 진행 화면 슬라이드 한 장, 멘트 하나.
 * 단체 기본 · 일반 파티는 기본 버전(삭제 불가). 특별 행사는 「버전 복사」 로 새 버전을 만들어 고치고, 단체 · 회차의 대본 탭에서 고른다.
 * 여기서 고친 멘트는 그 버전을 쓰는 단체 · 회차에 바로 보인다(그 단체에서 따로 고친 장은 그 단체 것이 이긴다).
 */
export type EditorVersion = { id: string; name: string; defaultFor: "group" | "party" | null; pages: SlidePages };

export function SlideVersionEditor({ versions }: { versions: EditorVersion[] }) {
  const { pending, note, run } = useGroupAction();
  const [sel, setSel] = useState(versions[0]?.id ?? "");
  const current = versions.find((v) => v.id === sel) ?? versions[0];
  const [name, setName] = useState(current?.name ?? "");
  const [pages, setPages] = useState<SlidePages>(current?.pages ?? {});
  const [filter, setFilter] = useState("");
  const dirty = !!current && (name !== current.name || JSON.stringify(cleaned(pages)) !== JSON.stringify(cleaned(current.pages)));

  const pick = (id: string) => {
    if (dirty && !window.confirm("저장하지 않은 변경이 있어요. 버리고 다른 버전을 열까요?")) return;
    const v = versions.find((x) => x.id === id);
    setSel(id);
    setName(v?.name ?? "");
    setPages(v?.pages ?? {});
  };
  const groups = useMemo(
    () =>
      SCRIPT_STAGES.map((st) => ({
        ...st,
        pages: SLIDE_PAGES.filter((p) => p.stage === st.key && (!filter || p.title.includes(filter) || (pages[p.id] ?? "").includes(filter))),
      })).filter((g) => g.pages.length),
    [filter, pages]
  );

  if (!current) return <p className="text-body text-muted">버전이 없어요.</p>;

  return (
    <div className="flex flex-col gap-4">
      <AdminCard title="버전">
        <div className="flex flex-wrap items-center gap-2">
          {versions.map((v) => (
            <button key={v.id} type="button" onClick={() => pick(v.id)} aria-pressed={v.id === sel} className={adminButtonClass(v.id === sel ? "primary" : "secondary")}>
              {v.name}
              {v.defaultFor ? ` · ${v.defaultFor === "group" ? "단체 기본" : "회차 기본"}` : ""}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="text-body-sm text-muted">
            버전 이름
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={VERSION_NAME_MAX} className={`${adminInputClass} mt-1`} />
          </label>
          <button type="button" disabled={pending || !dirty} onClick={() => run(() => saveSlideVersion({ id: current.id, name, pages }))} className={adminButtonClass("primary")}>
            {pending ? "저장 중…" : "버전 저장"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              const n = window.prompt("새 버전 이름(예: 카카오 송년회, 할로윈)", `${current.name} 복사본`.slice(0, VERSION_NAME_MAX));
              if (!n) return;
              run(() => copySlideVersion({ id: current.id, name: n }));
            }}
            className={adminButtonClass("secondary")}
          >
            버전 복사
          </button>
          {!current.defaultFor && (
            <button type="button" disabled={pending} onClick={() => window.confirm(`「${current.name}」 버전을 삭제할까요? 이 버전을 고른 단체 · 회차는 기본 버전으로 돌아갑니다.`) && run(() => deleteSlideVersion({ id: current.id }), () => {
                const d = versions.find((v) => v.defaultFor === "group") ?? versions.find((v) => v.id !== current.id);
                if (d) {
                  setSel(d.id);
                  setName(d.name);
                  setPages(d.pages);
                }
              })} className="min-h-11 px-2 text-body-sm text-muted hover:text-danger">
              버전 삭제
            </button>
          )}
          {dirty && !pending && <span className="text-body-sm text-wait">저장하지 않은 변경이 있어요.</span>}
        </div>
        <div className="mt-1">
          <ActionNote note={note} />
        </div>
        <p className="mt-2 text-body-sm text-muted">
          복사본은 저장된 내용으로 만들어져요 — 고치던 것이 있으면 먼저 저장하세요. {"{{host_name}}"} · {"{{staff_names}}"} · {"{{audience_name}}"} 같은 칸은 단체 · 회차 정보로 채워집니다.
        </p>
      </AdminCard>

      <AdminCard title={`「${current.name}」 장별 멘트`} aside={<input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="장 · 멘트 찾기" className={`${adminInputClass} w-48`} />}>
        {groups.map((g) => (
          <section key={g.key} className="mb-6 last:mb-0">
            <h3 className="text-h3 font-semibold text-foreground">{g.label}</h3>
            <ol className="mt-2 flex flex-col gap-4">
              {g.pages.map((p) => {
                const text = pages[p.id] ?? "";
                return (
                  <li key={p.id}>
                    <label className="block text-body-sm text-muted">
                      <span className="font-semibold text-foreground">{p.title}</span> <span className="text-micro">{p.id}</span> {p.after && <AdminBadge tone="idle">슬라이드 없음 · 멘트가 있을 때만 진행 모드에 나와요</AdminBadge>}
                      <textarea
                        value={text}
                        onChange={(e) => setPages((cur) => ({ ...cur, [p.id]: e.target.value }))}
                        rows={Math.min(14, Math.max(3, text.split("\n").length + 1))}
                        maxLength={PAGE_TEXT_MAX}
                        className={`${adminInputClass} mt-1 w-full`}
                        placeholder="멘트 없음"
                      />
                    </label>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </AdminCard>
    </div>
  );
}

/** 비교용 — 빈 멘트는 없는 것과 같다. */
const cleaned = (p: SlidePages) => Object.fromEntries(Object.entries(p).filter(([, v]) => v.trim()).sort(([a], [b]) => a.localeCompare(b)));
