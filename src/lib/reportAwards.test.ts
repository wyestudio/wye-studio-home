import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AWARD_LIBRARY_MAX,
  DEFAULT_AWARD_KEYWORDS,
  REPORT_AWARD_PICKER_JS,
  awardLibraryOf,
  cleanAwardKeywords,
  mergeAwardKeywords,
  prepareReportHtml,
} from "@/lib/reportAwards";

test("상 이름 키워드 — 기본 목록 · 저장본 읽기", () => {
  assert.equal(DEFAULT_AWARD_KEYWORDS.length, 41);
  assert.equal(new Set(DEFAULT_AWARD_KEYWORDS.map((k) => k.text)).size, 41);
  assert.deepEqual(awardLibraryOf(null), DEFAULT_AWARD_KEYWORDS);
  assert.deepEqual(awardLibraryOf([]), []); // 다 지웠으면 빈 목록 그대로
  assert.deepEqual(
    cleanAwardKeywords([
      { text: "  종합   우승! ", cat: "rank", hint: "first" },
      { text: "종합 우승!", cat: "etc" }, // 겹침
      { text: "x", cat: "없는칸" },
      { text: "", cat: "etc" },
      { text: "가".repeat(60), cat: "etc", hint: "(.*)+" },
    ]),
    [
      { text: "종합 우승!", cat: "rank", hint: "first" },
      { text: "가".repeat(40), cat: "etc" },
    ]
  );
});

test("상 이름 키워드 — 리포트에서 바뀐 것만 더하고 빼기", () => {
  const base = [
    { text: "종합 우승!", cat: "rank" as const, hint: "first" },
    { text: "열정만점팀", cat: "etc" as const },
  ];
  const r = mergeAwardKeywords(base, [{ text: "오늘의 MVP 팀!", cat: "etc", hint: "first" }, { text: "종합 우승!", cat: "etc" }], ["열정만점팀"]);
  assert.ok("list" in r);
  assert.equal(r.changed, true);
  // 화면에서 온 키워드는 hint 를 받지 않는다 · 이미 있는 글은 더하지 않는다
  assert.deepEqual(r.list, [
    { text: "종합 우승!", cat: "rank", hint: "first" },
    { text: "오늘의 MVP 팀!", cat: "etc" },
  ]);
  const same = mergeAwardKeywords(base, [], ["없는 키워드"]);
  assert.ok("list" in same && same.changed === false);
  const full = Array.from({ length: AWARD_LIBRARY_MAX }, (_, i) => ({ text: `k${i}`, cat: "etc" as const }));
  assert.ok("error" in mergeAwardKeywords(full, [{ text: "하나 더", cat: "etc" }], []));
});

test("리포트 틀 — 팀 번호 A~G · 고르기 창 · 키워드 넣기", () => {
  const tpl =
    '<body><script>const a=`<small class="tn">${i+1}팀</small>`;const b=`<span class="tno">${i+1}팀</span>`;</script></body>';
  const out = prepareReportHtml(tpl, [{ text: "</script><b>", cat: "etc" }]);
  assert.ok(out.includes('<small class="tn">${String.fromCharCode(65+i)}팀</small>'));
  assert.ok(out.includes('<span class="tno">${String.fromCharCode(65+i)}팀</span>'));
  assert.ok(!out.includes("${i+1}팀"));
  // 키워드 글이 script 를 닫지 못한다
  assert.ok(out.includes('"\\u003c/script>\\u003cb>"'));
  assert.ok(out.includes("wye-award-keywords") && out.includes("상 이름 고르기"));
  assert.ok(out.indexOf("wye-award-keywords") < out.lastIndexOf("</body>"));
  // 틀이 바뀌어 자리가 다르면 그 줄만 건너뛴다
  assert.ok(prepareReportHtml('<body><i>${i+1}팀</i></body>', []).includes("${i+1}팀"));
  // 고르기 창 코드는 문법이 맞아야 한다(TS 템플릿 문자열 안이라 깨지기 쉽다)
  assert.doesNotThrow(() => new Function(REPORT_AWARD_PICKER_JS));
});
