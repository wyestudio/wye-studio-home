import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DEPOSIT_PLACEHOLDERS, HEADCOUNT_DEFAULT_BODY, HEADCOUNT_ORIGINAL_MD5 } from "@/lib/groupHeadcountMessages";
import { MIN_HEADCOUNT_TEXT, QUOTE_DEFAULT_BODY, renderGroupBody } from "@/lib/groupQuoteMessage";
import { GROUP_MESSAGE_MAX, groupMessageError } from "@/lib/groupToolRules";

const dir = new URL("../../supabase/migrations/", import.meta.url);
const migration = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  assert.ok(file, `${suffix} 마이그레이션 파일이 있어야 한다`);
  return readFileSync(new URL(file!, dir), "utf8");
};
const md5 = (s: string) => createHash("md5").update(s, "utf8").digest("hex");

const vars = {
  deposit_paid: "193,500원",
  event_date: "11월 15일 (일)",
  event_time_ko: "오후 1시 30분",
  headcount: "15",
  d7_date: "11월 8일 (일)",
};
const deposit = (late: boolean) =>
  renderGroupBody(HEADCOUNT_DEFAULT_BODY.group_deposit, vars, { before_d7: late ? [] : [{}], within_d7: late ? [{}] : [] });

test("기본 문구 — 저장 규칙을 통과하고 모두 최소 인원 기준 줄이 들어 있다", () => {
  for (const [key, body] of Object.entries(HEADCOUNT_DEFAULT_BODY)) {
    assert.equal(groupMessageError(body), null, key);
    assert.ok(Array.from(body).length <= GROUP_MESSAGE_MAX, key);
    assert.ok(body.includes(MIN_HEADCOUNT_TEXT), key);
  }
  for (const body of Object.values(QUOTE_DEFAULT_BODY)) assert.ok(body.includes(MIN_HEADCOUNT_TEXT));
  const used = new Set([...HEADCOUNT_DEFAULT_BODY.group_deposit.matchAll(/\{\{[#/]?(\w+)\}\}/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), [...DEPOSIT_PLACEHOLDERS].sort());
});

test("예약금 확인 — 8일 이상 남았으면 7일 전 날짜, 7일 이내면 지금 인원이 최종(지난 날짜 없음)", () => {
  const early = deposit(false);
  assert.ok(early.includes(`이용일 7일 전인 11월 8일 (일)에 최종 참가 인원 확인과 함께 참가자 전용 설문을 보내드릴 예정입니다.\n${MIN_HEADCOUNT_TEXT}\n\n그전에`));
  assert.ok(!early.includes("7일 이내"));

  const late = deposit(true);
  assert.ok(late.includes(`총 15명 일정으로 예약 확정해드렸습니다!\n\n행사 7일 이내 예약이라 지금 인원(15명)이 최종 확정 인원입니다. 참가자 전용 설문은 곧 따로 보내드리겠습니다.\n${MIN_HEADCOUNT_TEXT}`));
  assert.ok(!late.includes("11월 8일"));
  for (const text of [early, late]) {
    assert.ok(!/\{\{/.test(text));
    assert.ok(!/\n{3,}/.test(text));
  }
});

test("7일 전 안내 셋 — 「참가 인원」 바로 아래에 최소 인원 기준 줄", () => {
  for (const key of ["group_d7_transfer", "group_d7_card", "group_d7_corp_card"] as const) {
    assert.ok(HEADCOUNT_DEFAULT_BODY[key].includes(`- 참가 인원: {{headcount}}명\n- ${MIN_HEADCOUNT_TEXT}\n`), key);
  }
});

test("마이그레이션 — 예전 문구의 md5 가 맞고, 새 문구가 코드와 글자까지 같다", () => {
  const original = migration("_group_booking_admin.sql");
  for (const [key, hash] of Object.entries(HEADCOUNT_ORIGINAL_MD5)) {
    const m = original.match(new RegExp(`\\('${key}', '[^']*',\\n\\$t\\$([\\s\\S]*?)\\$t\\$`));
    assert.ok(m, key);
    assert.equal(md5(m![1]), hash, key);
  }
  const sql = migration("_group_headcount_wording.sql");
  for (const [key, body] of Object.entries(HEADCOUNT_DEFAULT_BODY)) {
    assert.ok(sql.includes(`$t$${body}$t$`), key);
    assert.ok(sql.includes(`where key = '${key}'\n   and md5(body) = '${HEADCOUNT_ORIGINAL_MD5[key as keyof typeof HEADCOUNT_ORIGINAL_MD5]}'`), key);
  }
  assert.ok(sql.includes(`$t$${QUOTE_DEFAULT_BODY.general}$t$`));
  assert.ok(sql.includes(`$t$${QUOTE_DEFAULT_BODY.company}$t$`));
});
