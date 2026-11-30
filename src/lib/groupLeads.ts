/**
 * 유력 고객(단체) — 단체 페이지를 본 사람마다 "견적서에서 어디까지 해 봤나" 로 점수를 매긴다(2026-11-30 대표님).
 *
 * 줄은 DB 함수 admin_group_leads 가 만든다(supabase/migrations/20261130150000_group_leads.sql).
 * 점수 · 등급은 여기서만 정한다 — 기준을 바꿀 때 DB 를 다시 올리지 않게.
 *
 * 점수(2026-11-30 운영 기록 기준. 문의 7건뿐이라 대략적인 값이다 — 화면의 「행동별 문의율」 표를 보고 고친다):
 *   견적서 칸을 채움 3 · 연락처 단계까지 감 3   — 이 행동을 한 사람은 절반 넘게 문의를 넣었다
 *   다음으로 넘어가려다 막힘 2 · 다른 날 다시 옴 2
 *   날짜를 골라 봄 1 · 인원 · 시간까지 골라 봄 1 · 소개서를 끝까지 봄(내려받음) 1
 *   날짜만 눌러 본 사람은 5% 정도만 문의했다 — 견적서를 만져 보기만 해서는 「관심」 에 머문다.
 */

export type LeadRow = {
  visitor_id: string;
  first_at: string;
  last_at: string;
  last_group_at: string;
  days: number;
  visits: number;
  group_visits: number;
  first_source: string;
  dates: string[];
  sizes: string[];
  times: string[];
  size_adjusted: boolean;
  contact_step: boolean;
  filled: boolean;
  submit_blocked: boolean;
  brochure_read: boolean;
  corp_question: boolean;
  group_inquiry_id: string | null;
  application_id: string | null;
};

export type SignalKey = "filled" | "contact" | "blocked" | "returned" | "date" | "detail" | "brochure";

export const SIGNALS: { key: SignalKey; label: string; points: number; has: (r: LeadRow) => boolean }[] = [
  { key: "filled", label: "견적서 칸을 채움", points: 3, has: (r) => r.filled },
  { key: "contact", label: "연락처 단계까지 감", points: 3, has: (r) => r.contact_step },
  { key: "blocked", label: "넘어가려다 막힘", points: 2, has: (r) => r.submit_blocked },
  { key: "returned", label: "다른 날 다시 옴", points: 2, has: (r) => r.days >= 2 },
  { key: "date", label: "날짜를 골라 봄", points: 1, has: (r) => r.dates.length > 0 },
  { key: "detail", label: "인원 · 시간까지 고름", points: 1, has: (r) => r.sizes.length > 0 || r.times.length > 0 || r.size_adjusted },
  { key: "brochure", label: "소개서 끝까지 봄", points: 1, has: (r) => r.brochure_read },
];

export type Grade = "hot" | "warm" | "cool";

export const GRADE: Record<Grade, { label: string; min: number }> = {
  hot: { label: "매우 유력", min: 6 },
  warm: { label: "유력", min: 4 },
  cool: { label: "관심", min: 0 },
};

export function scoreLead(r: LeadRow): { score: number; grade: Grade; hits: SignalKey[] } {
  const hits = SIGNALS.filter((s) => s.has(r));
  const score = hits.reduce((n, s) => n + s.points, 0);
  const grade: Grade = score >= GRADE.hot.min ? "hot" : score >= GRADE.warm.min ? "warm" : "cool";
  return { score, grade, hits: hits.map((s) => s.key) };
}

const DAY_MS = 86400_000;
const KST_MS = 9 * 3600_000;

/**
 * "12월 5일" → 그 날짜(한국 0시, ms). 연도가 없어서 본 시각 기준으로 정한다 —
 * 본 날보다 두 달 넘게 앞이면 다음 해로 본다(11월에 본 "1월 16일" 은 내년 1월).
 */
export function dateOfLabel(label: string, seenAtMs: number): number | null {
  const m = label.match(/^(\d{1,2})월 (\d{1,2})일$/);
  if (!m) return null;
  const seenYear = new Date(seenAtMs + KST_MS).getUTCFullYear();
  const at = (y: number) => Date.parse(`${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}T00:00:00+09:00`);
  const thisYear = at(seenYear);
  if (Number.isNaN(thisYear)) return null;
  return thisYear < seenAtMs - 60 * DAY_MS ? at(seenYear + 1) : thisYear;
}

/** 본 날짜들을 날짜순으로, 지난 날짜인지와 함께. */
export function leadDates(r: Pick<LeadRow, "dates" | "last_group_at">, nowMs: number): { label: string; at: number; past: boolean }[] {
  const seen = Date.parse(r.last_group_at);
  const todayKst = Date.parse(`${new Date(nowMs + KST_MS).toISOString().slice(0, 10)}T00:00:00+09:00`);
  return r.dates
    .map((label) => ({ label, at: dateOfLabel(label, seen) }))
    .filter((d): d is { label: string; at: number } => d.at !== null)
    .sort((a, b) => a.at - b.at)
    .map((d) => ({ ...d, past: d.at < todayKst }));
}

/** 인원 — 구간("20~24명")보다 정확한 수("22명")를 앞에. */
export function sortSizes(sizes: string[]): string[] {
  const n = (s: string) => Number(s.match(/^(\d+)/)?.[1] ?? 0);
  return [...sizes].sort((a, b) => Number(a.includes("~")) - Number(b.includes("~")) || n(a) - n(b));
}

/** 행동별 문의율 — 이 행동을 한 사람 중 몇 명이 단체 문의를 넣었나. 첫 줄은 기준(단체 페이지를 본 사람 전체). */
export function signalRates(rows: LeadRow[]): { key: SignalKey | "all"; label: string; people: number; inquired: number }[] {
  const inq = (list: LeadRow[]) => list.filter((r) => r.group_inquiry_id).length;
  return [
    { key: "all" as const, label: "단체 페이지를 본 사람 전체", people: rows.length, inquired: inq(rows) },
    ...SIGNALS.map((s) => {
      const list = rows.filter(s.has);
      return { key: s.key, label: s.label, people: list.length, inquired: inq(list) };
    }),
  ];
}

/** 아직 문의하지 않은 「유력」 이상이 본 날짜 순위(지난 날짜는 뺀다). */
export function hotDates(rows: LeadRow[], nowMs: number): { label: string; at: number; people: number }[] {
  const count = new Map<number, { label: string; at: number; people: number }>();
  for (const r of rows) {
    if (r.group_inquiry_id || scoreLead(r).grade === "cool") continue;
    for (const d of leadDates(r, nowMs)) {
      if (d.past) continue;
      const c = count.get(d.at) ?? { label: d.label, at: d.at, people: 0 };
      c.people++;
      count.set(d.at, c);
    }
  }
  return [...count.values()].sort((a, b) => b.people - a.people || a.at - b.at);
}
