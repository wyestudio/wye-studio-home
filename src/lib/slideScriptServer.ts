import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { signScoped } from "@/lib/adminAuth";
import { loadPresenterContext } from "@/lib/presenterServer";
import type { PresenterKind } from "@/lib/presenter";
import { cleanPages, deckOf, slideChannelName, type DeckSlide, type SlidePages } from "@/lib/slideScript";
import { DEFAULT_SLIDE_VERSIONS } from "@/lib/slideScriptDefaults";

/** 슬라이드 대본 — 어드민 서버가 읽는 길. 쓰기는 group-tools/actions.ts(버전) · groupActions.ts / sessions scriptActions.ts(단체 · 회차). */

export type SlideVersion = { id: string; name: string; defaultFor: "group" | "party" | null; pages: SlidePages; idx: number; updatedAt: string };
type Row = { id: string; name: string; default_for: string | null; pages: unknown; idx: number; updated_at: string };
const COLUMNS = "id, name, default_for, pages, idx, updated_at";
const toVersion = (r: Row): SlideVersion => {
  const res = cleanPages(r.pages);
  return {
    id: r.id,
    name: r.name,
    defaultFor: r.default_for === "group" || r.default_for === "party" ? r.default_for : null,
    pages: "pages" in res ? res.pages : {},
    idx: r.idx,
    updatedAt: r.updated_at,
  };
};

/** 버전이 하나도 없으면 기본 버전(단체 기본 · 일반 파티 · 크리스마스)을 넣는다 — 처음 한 번. */
export async function ensureSlideVersions(): Promise<void> {
  const supabase = createAdminClient();
  const { count, error } = await supabase.from("slide_script_versions").select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  if ((count ?? 0) > 0) return;
  const { error: insErr } = await supabase
    .from("slide_script_versions")
    .insert(DEFAULT_SLIDE_VERSIONS.map((v, i) => ({ name: v.name, default_for: v.defaultFor, pages: v.pages, idx: i })));
  // 두 화면이 동시에 처음 열면 기본 표식(default_for) 유일 제약에 걸린다 — 먼저 넣은 쪽이 이긴 것이라 괜찮다.
  if (insErr && insErr.code !== "23505") throw new Error(insErr.message);
}

export async function loadSlideVersions(): Promise<SlideVersion[]> {
  await ensureSlideVersions();
  const { data, error } = await createAdminClient().from("slide_script_versions").select(COLUMNS).order("idx").order("created_at");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toVersion);
}

/** 고른 버전 → 없거나 지워졌으면 그 종류의 기본 → 그것도 없으면 첫 버전. */
export function pickVersion(versions: readonly SlideVersion[], chosen: string | null, kind: PresenterKind): SlideVersion | null {
  const want = kind === "group" ? "group" : "party";
  return versions.find((v) => v.id === chosen) ?? versions.find((v) => v.defaultFor === want) ?? versions[0] ?? null;
}

export type SlideChoice = { version: string | null; overrides: SlidePages; saved: boolean };

/** 단체 · 회차가 고른 버전과 고친 장. 행이 없으면 기본. */
export async function loadSlideChoice(kind: PresenterKind, id: string): Promise<SlideChoice> {
  const t = kind === "group" ? { table: "group_scripts", col: "inquiry_id" } : { table: "session_scripts", col: "session_id" };
  const { data, error } = await createAdminClient().from(t.table).select("slide_version, slide_pages").eq(t.col, id).maybeSingle();
  if (error) throw new Error(error.message);
  const r = data as { slide_version: string | null; slide_pages: unknown } | null;
  if (!r) return { version: null, overrides: {}, saved: false };
  const res = cleanPages(r.slide_pages, true);
  return { version: r.slide_version, overrides: "pages" in res ? res.pages : {}, saved: true };
}

/**
 * 진행 화면의 지금 슬라이드 순서(진행 화면을 열면 쓰는 상태 그대로). 읽지 못하면 기본 순서.
 * 진행 모드가 처음 그릴 때만 쓴다 — 진행 화면이 열리면 진행 화면이 보낸 덱으로 바뀐다.
 */
export async function loadDeck(kind: PresenterKind, id: string): Promise<DeckSlide[]> {
  try {
    const c = await loadPresenterContext(kind, id);
    return deckOf(c && !c.blocked ? c.state : null);
  } catch (err) {
    console.error("[slideScript] 진행 화면 상태를 읽지 못해 기본 순서로", err);
    return deckOf(null);
  }
}

/**
 * 진행 화면 ↔ 대본 연동 설정. 채널 이름은 관리자 서명 키로 만든 토큰이라 단체 id 를 알아도 짐작할 수 없다.
 * 공개 키(anon)는 원래 브라우저에 실리는 값이다. 방송에는 슬라이드 id · 제목만 실린다(개인정보 없음).
 */
export type SlideSync = { url: string; key: string; channel: string };
export function slideSyncConfig(kind: PresenterKind, id: string): SlideSync | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url, key, channel: slideChannelName(signScoped("slide-sync", `${kind}:${id}`).slice(0, 32)) };
}

/** 대본 탭 · 진행 모드가 함께 쓰는 재료(버전 · 고른 것 · 진행 화면 순서 · 연동 설정). */
export type SlideScriptData = {
  versions: SlideVersion[];
  choice: SlideChoice;
  /** 실제로 쓰는 버전(고른 것 → 기본). */
  active: SlideVersion | null;
  /** 버전 멘트 + 이 단체에서 고친 장(치환 전). */
  pages: SlidePages;
  deck: DeckSlide[];
  sync: SlideSync | null;
};

export async function loadSlideScriptData(kind: PresenterKind, id: string): Promise<SlideScriptData> {
  const [versions, choice, deck] = await Promise.all([loadSlideVersions(), loadSlideChoice(kind, id), loadDeck(kind, id)]);
  const active = pickVersion(versions, choice.version, kind);
  return { versions, choice, active, pages: { ...(active?.pages ?? {}), ...choice.overrides }, deck, sync: slideSyncConfig(kind, id) };
}
