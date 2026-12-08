import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actualKeywords,
  amountOf,
  channelOfAnswer,
  channelOfSrc,
  channelStats,
  classifyInquiry,
  groupLines,
  hostOf,
  manwon,
  monthRows,
  outcomeOf,
  verdictOf,
  type InquiryRow,
} from "@/lib/groupChannels";

const row = (over: Partial<InquiryRow> = {}): InquiryRow => ({
  id: "00000000-0000-0000-0000-000000000001",
  created_at: "2026-11-20T01:00:00Z",
  name: "테스트 단체",
  headcount: 15,
  status: "new",
  stage: "new",
  source: "quote",
  cancelled: false,
  amount: 645_000,
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  referrer: null,
  landing_path: "/group",
  leader_channel: null,
  leader_channel_other: null,
  leader_keyword: null,
  first_src: null,
  first_at: null,
  submit_src: null,
  visits: null,
  visitor_id: null,
  ...over,
});

const NOW = Date.parse("2026-12-09T12:00:00+09:00");
const SINCE = NOW - 35 * 86400_000;

test("src → 채널 — 네이버 식구는 전부 검색, 인스타 변형 · ChatGPT · 회사 메신저 · 직접", () => {
  for (const s of ["m.search.naver.com", "blog.naver.com", "m.place.naver.com", "naver_place", "naver_cafe_oban", "google.com", "www.google.com"]) {
    assert.equal(channelOfSrc(s), "search", s);
  }
  for (const s of ["ig", "instagram", "l.instagram.com", "m.facebook.com"]) assert.equal(channelOfSrc(s), "instagram", s);
  assert.equal(channelOfSrc("chatgpt.com"), "chatgpt");
  for (const s of ["com.slack", "teams.public.onecdn.static.microsoft", "hope2.hyosung.com"]) assert.equal(channelOfSrc(s), "word", s);
  assert.equal(channelOfSrc("직접"), "unknown");
  assert.equal(channelOfSrc(null), null);
  assert.equal(channelOfSrc("somesite.example"), null, "모르는 값은 분류하지 않는다");
});

test("referrer 호스트 뽑기", () => {
  assert.equal(hostOf("https://m.search.naver.com/search.naver?query=x"), "m.search.naver.com");
  assert.equal(hostOf("android-app://com.slack/"), "com.slack");
  assert.equal(hostOf(null), null);
});

test("모임장 답 → 채널", () => {
  assert.equal(channelOfAnswer("네이버·구글 등 검색"), "search");
  assert.equal(channelOfAnswer("인스타그램 (피드·릴스·광고·스토리)"), "instagram");
  assert.equal(channelOfAnswer("기타", "회사 게시판"), "word");
  assert.equal(channelOfAnswer("지인 추천 (직접 듣고 왔어요)"), "word");
  assert.equal(channelOfAnswer("오픈카톡방"), "word");
  assert.equal(channelOfAnswer("소모임"), "word");
  assert.equal(channelOfAnswer(null), null);
  assert.equal(channelOfAnswer("모르겠어요"), "unknown");
});

test("신청의 채널 — 방문 기록이 먼저, 「직접」 이면 추적값 · 모임장 답으로 내려간다", () => {
  assert.deepEqual(classifyInquiry(row({ first_src: "m.search.naver.com", leader_channel: "인스타그램 (피드·릴스·광고·스토리)" })), { channel: "search", basis: "visit" });
  assert.deepEqual(classifyInquiry(row({ first_src: "직접", utm_source: "ig" })), { channel: "instagram", basis: "tracking" });
  assert.deepEqual(classifyInquiry(row({ first_src: "직접", referrer: "https://www.google.com/" })), { channel: "search", basis: "tracking" });
  assert.deepEqual(classifyInquiry(row({ first_src: "직접", leader_channel: "지인 추천 (직접 듣고 왔어요)" })), { channel: "word", basis: "answer" });
  assert.deepEqual(classifyInquiry(row({ first_src: "직접" })), { channel: "unknown", basis: "visit" });
  assert.deepEqual(classifyInquiry(row()), { channel: "unknown", basis: "none" });
});

test("결과 — booked · 확정 이후 단계는 예약, 취소 · dropped 는 안 됨, 나머지 진행 중", () => {
  assert.equal(outcomeOf(row({ status: "booked" })), "booked");
  assert.equal(outcomeOf(row({ stage: "d7" })), "booked");
  assert.equal(outcomeOf(row({ status: "dropped" })), "dropped");
  assert.equal(outcomeOf(row({ status: "booked", cancelled: true })), "dropped");
  assert.equal(outcomeOf(row({ status: "quoted" })), "open");
});

test("금액 — 저장값 우선, 예약인데 없으면 인원 × 기본가 추정, 진행 중은 0", () => {
  assert.deepEqual(amountOf(row({ status: "booked", amount: 1_000_000 })), { krw: 1_000_000, estimated: false });
  assert.deepEqual(amountOf(row({ status: "booked", amount: null, headcount: 10 })), { krw: 430_000, estimated: true });
  assert.deepEqual(amountOf(row({ amount: null })), { krw: 0, estimated: false });
  assert.equal(manwon(13_060_000), "1,306만원");
  assert.equal(manwon(0), "0원");
  assert.equal(manwon(4_000), "4,000원");
});

test("채널별 요약 · 판단 — 매출 몫이 큰 검색은 「확대」, 방문만 많은 인스타는 「유지 · 전환」", () => {
  const data = {
    inquiries: [
      row({ id: "a", first_src: "m.search.naver.com", status: "booked", amount: 700_000, created_at: "2026-12-01T00:00:00Z" }),
      row({ id: "b", first_src: "blog.naver.com", status: "booked", amount: 600_000, created_at: "2026-10-20T00:00:00Z" }),
      row({ id: "c", first_src: "ig", status: "booked", amount: 200_000 }),
      row({ id: "d", first_src: "instagram.com", status: "contacted", amount: 300_000, created_at: "2026-12-02T00:00:00Z" }),
      row({ id: "e", first_src: "직접", leader_channel: "지인 추천 (직접 듣고 왔어요)", status: "booked", amount: null, headcount: 20 }),
      row({ id: "f", status: "dropped" }),
    ],
    visitors: [
      { src: "m.search.naver.com", visitors: 100, inquired: 2 },
      { src: "ig", visitors: 80, inquired: 1 },
      { src: "직접", visitors: 50, inquired: 1 },
    ],
  };
  const s = channelStats(data, SINCE);
  assert.equal(s.search.booked, 2);
  assert.equal(s.search.revenue, 1_300_000);
  assert.equal(s.search.visitors, 100);
  assert.equal(s.search.recentInquiries, 1);
  assert.equal(s.instagram.open, 1);
  assert.equal(s.instagram.openRevenue, 300_000);
  assert.equal(s.word.visitors, null, "입소문은 방문으로 못 잰다");
  assert.equal(s.word.revenue, 860_000);
  assert.equal(s.word.estimated, true);
  assert.equal(s.unknown.dropped, 1);
  assert.equal(verdictOf(s.search, s).label, "확대");
  assert.equal(verdictOf(s.instagram, s).label, "유지 · 단체용으로 전환");
  assert.equal(verdictOf(s.word, s).label, "장치 만들기");
  assert.equal(verdictOf(s.unknown, s).label, "측정 고치기");
});

test("월별 — 최근 달 먼저, 이번 달은 날짜 범위를 붙인다", () => {
  const data = {
    inquiries: [row({ created_at: "2026-12-03T00:00:00Z", first_src: "ig" }), row({ created_at: "2026-11-10T00:00:00Z" }), row({ created_at: "2026-11-20T00:00:00Z" })],
    visitors: [],
  };
  const m = monthRows(data, NOW);
  assert.deepEqual(
    m.map((x) => [x.label, x.total]),
    [
      ["12월 (1~9일)", 1],
      ["11월", 2],
    ],
  );
  assert.equal(m[0].byChannel.instagram, 1);
  assert.equal(m[1].byChannel.unknown, 2);
});

test("실제 검색어 · 단체별 줄", () => {
  const data = {
    inquiries: [
      row({ id: "a", leader_keyword: "단체 방탈출", first_src: "m.search.naver.com", submit_src: "직접", visits: 3, status: "booked", amount: 500_000 }),
      row({ id: "b", leader_keyword: " 단체 방탈출 " }),
      row({ id: "c", leader_keyword: "구의 단체 연말행사", source: "manual", name: null }),
    ],
    visitors: [],
  };
  assert.deepEqual(actualKeywords(data), [
    { text: "단체 방탈출", n: 2 },
    { text: "구의 단체 연말행사", n: 1 },
  ]);
  const g = groupLines(data);
  assert.equal(g[0].trail, "처음 m.search.naver.com · 신청 때 직접 · 3번 방문");
  assert.equal(g[0].outcome, "booked");
  assert.equal(g[2].name, "이름 없는 단체");
  assert.equal(g[2].trail, "관리자가 직접 등록");
});
