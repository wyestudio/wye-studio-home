import assert from "node:assert/strict";
import { test } from "node:test";
import { nametagColor } from "@/lib/groupTeams";
import { RANGE_COUNT, rangeCount, sessionNametagPeople } from "@/lib/sessionNametag";
import { EXPERIENCE_RANGES } from "@/lib/validation";

test("신청 구간마다 숙련자 색이 맞게 나온다", () => {
  const color = (r: string) => nametagColor(rangeCount(r), "experienced");
  assert.deepEqual(
    ["0", "1-50", "50-100", "100-200", "200-500", "500+"].map(color),
    ["흰색", "흰색", "베이지색", "갈색", "연회색", "검회색"]
  );
  assert.equal(color("200+"), "연회색");
});

test("신청 폼의 구간이 하나도 빠지지 않았다", () => {
  for (const r of EXPERIENCE_RANGES) assert.ok(r in RANGE_COUNT, r);
});

test("닉네임이 없으면 이름, 둘 다 없으면 「이름 없음」 · 구간을 모르면 0방", () => {
  assert.deepEqual(
    sessionNametagPeople([
      { nickname: " 토끼 ", name: "홍길동", experience_range: "50-100" },
      { nickname: "", name: "김철수", experience_range: null },
      { nickname: null, name: null, experience_range: "엉뚱함" },
    ]),
    [
      { nick: "토끼", count: 75 },
      { nick: "김철수", count: 0 },
      { nick: "이름 없음", count: 0 },
    ]
  );
});
