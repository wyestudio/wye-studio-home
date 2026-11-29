import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { D1_DEFAULT_BODY, D1_ORIGINAL_MD5, D1_PLACEHOLDERS } from "@/lib/groupD1Message";
import { renderGroupBody } from "@/lib/groupQuoteMessage";
import { GROUP_MESSAGE_MAX, groupMessageError } from "@/lib/groupToolRules";

const dir = new URL("../../supabase/migrations/", import.meta.url);
const migration = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(suffix));
  assert.ok(file, `${suffix} 마이그레이션 파일이 있어야 한다`);
  return readFileSync(new URL(file!, dir), "utf8");
};

test("하루 전 안내 — 저장 규칙을 통과하고, 쓰는 치환값이 예전과 같다", () => {
  assert.equal(groupMessageError(D1_DEFAULT_BODY), null);
  assert.ok(Array.from(D1_DEFAULT_BODY).length <= GROUP_MESSAGE_MAX);
  const used = new Set([...D1_DEFAULT_BODY.matchAll(/\{\{[#/]?(\w+)\}\}/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), [...D1_PLACEHOLDERS].sort());
});

test("하루 전 안내 — 시작 · 도착 시각이 채워지고 세 갈래 안내가 다 들어간다", () => {
  const text = renderGroupBody(D1_DEFAULT_BODY, { event_time_ko: "오후 3시 30분", arrive_time_ko: "오후 3시 15분" }, {});
  assert.ok(text.includes("내일 행사는 오후 3시 30분 시작 예정으로, 원활한 진행을 위해 오후 3시 15분까지 도착해 주시길 부탁드립니다. (행사 시작 10~15분 전)"));
  for (const head of ["[1. 행사 당일 도착 및 주차 안내]", "[2. 플레이 리포트 및 사진 촬영 안내]", "[3. 휴대폰 수거 안내]"]) assert.ok(text.includes(head), head);
  assert.ok(text.includes("진동 모드로 전환 후 소지하실 수 있도록"));
  // 사진 — 참가자 설문의 홍보 동의와 같은 규칙(동의하면 얼굴 그대로, 아니면 식별 불가 처리)
  assert.ok(text.includes("동의하신 분은 얼굴이 그대로 공개될 수 있으며, 동의하지 않으신 분은 얼굴 모자이크 등 개인을 식별할 수 없도록 처리한 후 사용됩니다."));
  assert.ok(!text.includes("단체 사진의 경우"));
  assert.ok(!/\{\{/.test(text));
});

test("마이그레이션 — 예전 문구의 md5 가 맞고, 새 문구가 코드와 글자까지 같다", () => {
  const original = migration("_group_booking_admin.sql");
  const m = original.match(/\('group_d1', '[^']*',\n\$t\$([\s\S]*?)\$t\$/);
  assert.ok(m);
  assert.equal(createHash("md5").update(m![1], "utf8").digest("hex"), D1_ORIGINAL_MD5);
  const sql = migration("_group_d1_message.sql");
  assert.ok(sql.includes(`$t$${D1_DEFAULT_BODY}$t$`));
  assert.ok(sql.includes(`where key = 'group_d1'\n   and md5(body) = '${D1_ORIGINAL_MD5}'`));
});
