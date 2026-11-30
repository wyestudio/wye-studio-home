import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOfLabel, hotDates, leadDates, scoreLead, signalRates, sortSizes, type LeadRow } from "@/lib/groupLeads";

const row = (over: Partial<LeadRow> = {}): LeadRow => ({
  visitor_id: "00000000-0000-0000-0000-000000000001",
  first_at: "2026-11-20T01:00:00Z",
  last_at: "2026-11-28T01:00:00Z",
  last_group_at: "2026-11-28T01:00:00Z",
  days: 1,
  visits: 1,
  group_visits: 1,
  first_source: "직접",
  dates: [],
  sizes: [],
  times: [],
  size_adjusted: false,
  contact_step: false,
  filled: false,
  submit_blocked: false,
  brochure_read: false,
  corp_question: false,
  group_inquiry_id: null,
  application_id: null,
  ...over,
});

const NOW = Date.parse("2026-11-30T12:00:00+09:00");

test("점수 — 견적서를 만져 보기만 하면 「관심」, 다시 오면 「유력」, 연락처 단계까지 가면 「매우 유력」", () => {
  assert.deepEqual(scoreLead(row()), { score: 0, grade: "cool", hits: [] });
  const fiddled = row({ dates: ["12월 5일"], sizes: ["20~24명"], times: ["15:30"] });
  assert.equal(scoreLead(fiddled).score, 2);
  assert.equal(scoreLead(fiddled).grade, "cool");
  assert.equal(scoreLead({ ...fiddled, days: 2 }).grade, "warm");
  const deep = row({ dates: ["12월 5일"], contact_step: true, filled: true });
  assert.equal(scoreLead(deep).score, 7);
  assert.equal(scoreLead(deep).grade, "hot");
  assert.deepEqual(scoreLead(deep).hits, ["filled", "contact", "date"]);
});

test("날짜 글 → 날짜 — 11월에 본 1월은 다음 해", () => {
  const seen = Date.parse("2026-11-28T10:00:00+09:00");
  assert.equal(dateOfLabel("12월 5일", seen), Date.parse("2026-12-05T00:00:00+09:00"));
  assert.equal(dateOfLabel("1월 16일", seen), Date.parse("2027-01-16T00:00:00+09:00"));
  assert.equal(dateOfLabel("11월 5일", seen), Date.parse("2026-11-05T00:00:00+09:00"));
  assert.equal(dateOfLabel("날짜", seen), null);
});

test("본 날짜 — 날짜순, 지난 날짜 표시", () => {
  const d = leadDates(row({ dates: ["1월 16일", "12월 5일", "11월 21일"] }), NOW);
  assert.deepEqual(
    d.map((x) => [x.label, x.past]),
    [
      ["11월 21일", true],
      ["12월 5일", false],
      ["1월 16일", false],
    ],
  );
});

test("인원 — 정확한 수 먼저, 작은 수부터", () => {
  assert.deepEqual(sortSizes(["20~24명", "6~9명", "22명"]), ["22명", "6~9명", "20~24명"]);
});

test("행동별 문의율 — 첫 줄은 전체", () => {
  const rows = [
    row({ contact_step: true, group_inquiry_id: "g1" }),
    row({ contact_step: true }),
    row({ dates: ["12월 5일"] }),
  ];
  const r = signalRates(rows);
  assert.deepEqual(r[0], { key: "all", label: "단체 페이지를 본 사람 전체", people: 3, inquired: 1 });
  assert.deepEqual(
    r.find((x) => x.key === "contact"),
    { key: "contact", label: "연락처 단계까지 감", people: 2, inquired: 1 },
  );
});

test("유력 고객이 보는 날짜 — 문의한 사람 · 「관심」 · 지난 날짜는 빼고 사람 수로", () => {
  const rows = [
    row({ days: 2, dates: ["12월 12일", "12월 5일"], sizes: ["20~24명"] }),
    row({ days: 2, dates: ["12월 12일", "11월 21일"], times: ["15:30"] }),
    row({ days: 2, dates: ["12월 19일"], sizes: ["6~9명"], group_inquiry_id: "g1" }),
    row({ dates: ["12월 26일"] }),
  ];
  assert.deepEqual(
    hotDates(rows, NOW).map((d) => [d.label, d.people]),
    [
      ["12월 12일", 2],
      ["12월 5일", 1],
    ],
  );
});
