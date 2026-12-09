import assert from "node:assert/strict";
import { closureSlots, overlapsBusy } from "@/lib/groupPricing";
import { test } from "node:test";
import {
  CLOSURE_BUFFER_MS,
  GCAL_KINDS,
  gcalEventBody,
  gcalHolds,
  ownerClosureOf,
  ownerClosureRow,
  MINUTE,
  blockLabel,
  bundleMessages,
  changeActionOf,
  defaultInput,
  dueMessage,
  eventMessage,
  eventsOnDate,
  findOverlaps,
  fromKst,
  inQuiet,
  isWeekendKey,
  kstDateKey,
  ownerSmsWanted,
  scopeWants,
  segmentsLine,
  sendAfter,
  validateEventInput,
  visibleChanged,
  type PartyroomEvent,
} from "@/lib/partyroom/rules";

// 2026-12-05(토) 한국 시각 기준으로 만든다.
const ev = (over: Partial<PartyroomEvent> & { start?: string; minutes?: number; date?: string } = {}): PartyroomEvent => {
  const { start = "19:30", minutes = 180, date = "2026-12-05", ...rest } = over;
  const useStart = fromKst(date, start);
  return {
    id: Math.random().toString(36).slice(2),
    side: "us",
    status: "confirmed",
    useStart,
    useEnd: useStart + minutes * MINUTE,
    afterpartyMinutes: 0,
    prepMinutes: 60,
    cleanupMinutes: 90,
    depositDue: null,
    sharedMemo: null,
    internalMemo: null,
    createdBy: "관리자",
    updatedBy: "관리자",
    createdAt: 0,
    updatedAt: 0,
    ...rest,
  };
};
const owner = (over: Partial<PartyroomEvent> & { start?: string; minutes?: number; date?: string } = {}) =>
  ev({ side: "owner", prepMinutes: 0, cleanupMinutes: 0, ...over });

test("우리 기본 일정은 세팅 1시간 + 이용 3시간 + 정리 1시간 반 = 5시간 반", () => {
  const input = defaultInput("us", "2026-12-05");
  const v = validateEventInput(input, "us");
  assert.ok("ok" in v);
  const e = { ...v.ok, side: "us" as const };
  assert.equal(blockLabel(e), "12/5(토) 18:30~24:00");
  assert.equal(segmentsLine(e), "세팅 18:30~19:30 · 단체 이용 19:30~22:30 · 정리 22:30~24:00");
});

test("애프터파티는 이용 뒤에 붙고 정리가 그만큼 밀린다 — 자정을 넘기면 '다음 날'", () => {
  const e = ev({ afterpartyMinutes: 60 });
  assert.equal(blockLabel(e), "12/5(토) 18:30~다음 날 01:00");
  assert.equal(segmentsLine(e), "세팅 18:30~19:30 · 단체 이용 19:30~22:30 · 애프터파티 22:30~23:30 · 정리 23:30~다음 날 01:00");
});

test("사장님 일정은 준비 · 청소가 0 이면 이용 시간만, 이름도 '손님 이용 · 청소'", () => {
  assert.equal(segmentsLine(owner({ start: "12:00", minutes: 240 })), "손님 이용 12:00~16:00");
  assert.equal(segmentsLine(owner({ start: "12:00", minutes: 240, cleanupMinutes: 60 })), "손님 이용 12:00~16:00 · 청소 16:00~17:00");
});

test("겹침 — 준비 · 청소끼리는 info, 이용이 확정과 겹치면 block, 가예약과 겹치면 warn", () => {
  // 사장님 손님 13:00~17:00 + 청소 1시간(~18:00). 우리 세팅 17:30~ 는 청소와만 겹친다.
  const theirs = owner({ start: "13:00", minutes: 240, cleanupMinutes: 60 });
  const ours = ev({ start: "18:30", prepMinutes: 60 }); // 세팅 17:30
  assert.deepEqual(findOverlaps(ours, [theirs]).map((o) => o.level), ["info"]);

  // 우리 세팅이 사장님 손님 이용 시간(~17:00)에 걸리면 이용과 겹친 것 — 확정이면 막는다.
  const early = ev({ start: "17:30", prepMinutes: 60 }); // 세팅 16:30
  assert.deepEqual(findOverlaps(early, [theirs]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(early, [{ ...theirs, status: "tentative" }]).map((o) => o.level), ["warn"]);

  // 끝과 시작이 딱 맞닿으면 겹치지 않는다.
  const touching = ev({ start: "19:00", prepMinutes: 60 }); // 세팅 18:00 = 청소 끝 18:00
  assert.deepEqual(findOverlaps(touching, [theirs]), []);

  // 자기 자신은 비교하지 않는다(수정할 때).
  assert.deepEqual(findOverlaps(theirs, [theirs]), []);
});

test("겹침 — 우리 일정끼리는 이용 사이 1시간이면 되고, 사장님 일정과는 정리 1시간 반을 그대로 본다", () => {
  // 우리 15:30~18:30 (정리 ~20:00) 뒤에 우리 19:30 단체 — 간격 1시간이면 겹치지 않는다(2026-12-02 대표님).
  const first = ev({ start: "15:30" });
  const second = ev({ start: "19:30" });
  assert.deepEqual(findOverlaps(second, [first]), []);
  assert.deepEqual(findOverlaps(first, [second]), []);

  // 간격이 1시간보다 짧으면 여전히 이용과 겹친다.
  const tooClose = ev({ start: "19:00" });
  assert.deepEqual(findOverlaps(tooClose, [first]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(first, [tooClose]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(tooClose, [{ ...first, status: "tentative" }]).map((o) => o.level), ["warn"]);

  // 애프터파티가 있으면 애프터파티 끝에서 1시간.
  const withAp = ev({ start: "15:30", afterpartyMinutes: 60 }); // 손님 ~19:30
  assert.deepEqual(findOverlaps(ev({ start: "20:30" }), [withAp]), []);
  assert.deepEqual(findOverlaps(ev({ start: "20:00" }), [withAp]).map((o) => o.level), ["block"]);

  // 우리끼리는 적어 둔 세팅 · 정리와 상관없이 이용 사이 1시간.
  const noClean = ev({ start: "15:30", cleanupMinutes: 0 });
  assert.deepEqual(findOverlaps(ev({ start: "18:30", prepMinutes: 0 }), [noClean]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(ev({ start: "19:30", prepMinutes: 120 }), [ev({ start: "15:30", cleanupMinutes: 180 })]), []);

  // 사장님 손님 19:30 시작이면 우리 18:30 끝 + 정리 1시간 반(~20:00)과 겹친다 — 사장님 일정과는 1시간 반 그대로.
  const theirs = owner({ start: "19:30", minutes: 180 });
  assert.deepEqual(findOverlaps(theirs, [first]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(first, [theirs]).map((o) => o.level), ["block"]);
  assert.deepEqual(findOverlaps(owner({ start: "20:00", minutes: 180 }), [first]), []);
});

test("겹침 — 애프터파티도 이용 시간으로 본다", () => {
  const ours = ev({ start: "19:30", afterpartyMinutes: 120, cleanupMinutes: 0 }); // 손님 ~24:30
  const nextMorning = owner({ date: "2026-12-06", start: "00:00", minutes: 120 });
  assert.deepEqual(findOverlaps(ours, [nextMorning]).map((o) => o.level), ["block"]);
});

test("받는 범위 — '확정만' 은 확정이 걸린 변화만", () => {
  assert.equal(scopeWants("confirmed", null, "tentative"), false); // 가예약 등록
  assert.equal(scopeWants("confirmed", "tentative", "tentative"), false); // 가예약 시간 변경
  assert.equal(scopeWants("confirmed", "tentative", null), false); // 가예약 삭제
  assert.equal(scopeWants("confirmed", "tentative", "confirmed"), true); // 가예약 → 확정
  assert.equal(scopeWants("confirmed", "confirmed", null), true); // 확정 취소
  assert.equal(scopeWants("confirmed", "confirmed", "tentative"), true); // 확정 → 가예약
  assert.equal(scopeWants("all", null, "tentative"), true);
  assert.equal(scopeWants("none", null, "confirmed"), false);
});

test("우리끼리 메모만 고치면 알리지 않는다", () => {
  const a = ev({ internalMemo: "A" });
  const memoOnly: PartyroomEvent = { ...a, internalMemo: "B" };
  assert.equal(visibleChanged(a, memoOnly), false);
  assert.equal(visibleChanged(a, { ...a, sharedMemo: "애프터파티 있음" }), true);
  assert.equal(changeActionOf(a, { ...a, status: "tentative" }), "tentative");
});

test("문자 — 시간이 바뀌면 전 / 후, 우리끼리 메모는 절대 들어가지 않는다", () => {
  const before = ev({ status: "tentative", depositDue: "2026-12-02", internalMemo: "비밀" });
  const after = { ...before, useStart: before.useStart + 30 * MINUTE, useEnd: before.useEnd + 30 * MINUTE };
  const text = eventMessage({ side: "us", ownerLabel: "뮤트스페이스", before, after, link: "https://x" });
  assert.equal(
    text,
    [
      "[파티룸 캘린더] 우주이스케이프 가예약 일정 변경",
      "전: 12/5(토) 18:30~24:00",
      "후: 12/5(토) 19:00~다음 날 00:30",
      "세팅 19:00~20:00 · 단체 이용 20:00~23:00 · 정리 23:00~다음 날 00:30",
      "입금 기한 12/2(수)",
      "보기: https://x",
    ].join("\n")
  );
  assert.ok(!text.includes("비밀"));

  const created = eventMessage({ side: "owner", ownerLabel: "뮤트스페이스", before: null, after: owner({ start: "13:00", minutes: 240 }), link: "L" });
  assert.match(created, /^\[파티룸 캘린더\] 뮤트스페이스 확정 등록\n12\/5\(토\) 13:00~17:00\n손님 이용 13:00~17:00\n보기: L$/);

  const removed = eventMessage({ side: "us", ownerLabel: "P", before: ev(), after: null, link: "L" });
  assert.equal(removed, "[파티룸 캘린더] 우주이스케이프 확정 삭제\n12/5(토) 18:30~24:00\n보기: L");

  assert.match(dueMessage({ side: "us", ownerLabel: "P", event: ev(), link: "L" }), /오늘이 가예약 입금 기한/);
});

test("안 받는 시간 — 자정을 넘기는 구간과 끝나는 시각", () => {
  assert.equal(inQuiet(23 * 60, 22 * 60, 8 * 60), true);
  assert.equal(inQuiet(7 * 60 + 59, 22 * 60, 8 * 60), true);
  assert.equal(inQuiet(8 * 60, 22 * 60, 8 * 60), false);
  assert.equal(inQuiet(12 * 60, null, null), false);
  // 12/5 23:10 → 12/6 08:00 에 보낸다
  assert.equal(sendAfter(fromKst("2026-12-05", "23:10"), 22 * 60, 8 * 60), fromKst("2026-12-06", "08:00"));
  // 12/6 03:00 → 같은 날 08:00
  assert.equal(sendAfter(fromKst("2026-12-06", "03:00"), 22 * 60, 8 * 60), fromKst("2026-12-06", "08:00"));
  // 안 받는 시간이 아니면 지금
  const noon = fromKst("2026-12-06", "12:00");
  assert.equal(sendAfter(noon, 22 * 60, 8 * 60), noon);
});

test("입력 검사 — 30분 단위 · 기한은 이용 날짜까지 · 사장님은 애프터파티 없음 · 확정이면 기한을 비운다", () => {
  const base = defaultInput("us", "2026-12-05");
  assert.ok("error" in validateEventInput({ ...base, start: "19:15" }, "us"));
  assert.ok("error" in validateEventInput({ ...base, useMinutes: 170 }, "us"));
  assert.ok("error" in validateEventInput({ ...base, depositDue: "2026-12-06" }, "us"));
  assert.ok("error" in validateEventInput({ ...defaultInput("owner", "2026-12-05"), afterpartyMinutes: 60 }, "owner"));
  const confirmed = validateEventInput({ ...base, status: "confirmed", depositDue: "2026-12-01" }, "us");
  assert.ok("ok" in confirmed && confirmed.ok.depositDue === null);
  const ownerMemo = validateEventInput({ ...defaultInput("owner", "2026-12-05"), internalMemo: "x" }, "owner");
  assert.ok("ok" in ownerMemo && ownerMemo.ok.internalMemo === null);
});

test("날짜 칸 — 전날 시작해 자정을 넘긴 일정은 다음 날 칸에 '전날부터' 로", () => {
  const late = ev({ afterpartyMinutes: 60 }); // 12/5 18:30 ~ 12/6 01:00
  assert.deepEqual(eventsOnDate([late], "2026-12-05").map((x) => x.carried), [false]);
  assert.deepEqual(eventsOnDate([late], "2026-12-06").map((x) => x.carried), [true]);
  assert.deepEqual(eventsOnDate([ev()], "2026-12-06"), []); // 24:00 정각에 끝나면 다음 날에는 없다
});

test("모아 보내기 — 길면 뒤를 자르고 건수", () => {
  assert.equal(bundleMessages(["a"]), "a");
  assert.equal(bundleMessages(["a", "b"]), "a\n\nb");
  assert.equal(bundleMessages(["x".repeat(500), "y".repeat(500), "z"], 900), `${"x".repeat(500)}\n\n외 2건 — 캘린더에서 확인해주세요.`);
});

test("주말은 토 · 일만 — 금요일은 넣지 않는다", () => {
  assert.equal(isWeekendKey("2026-12-04"), false); // 금
  assert.equal(isWeekendKey("2026-12-05"), true); // 토
  assert.equal(isWeekendKey("2026-12-06"), true); // 일
  assert.equal(isWeekendKey("2026-12-07"), false); // 월
  assert.equal(isWeekendKey("2027-01-16"), true); // 토
});

test("우리 주말 일정은 사장님께 문자를 보내지 않는다", () => {
  // 등록 · 삭제
  assert.equal(ownerSmsWanted(null, "2026-12-05"), false); // 토 등록
  assert.equal(ownerSmsWanted("2026-12-06", null), false); // 일 삭제
  assert.equal(ownerSmsWanted(null, "2026-12-04"), true); // 금 등록은 보낸다
  // 주말 안에서 옮기기
  assert.equal(ownerSmsWanted("2026-12-05", "2026-12-06"), false);
  // 평일 ↔ 주말로 옮기면 평일 칸이 바뀌므로 보낸다
  assert.equal(ownerSmsWanted("2026-12-04", "2026-12-05"), true);
  assert.equal(ownerSmsWanted("2026-12-05", "2026-12-07"), true);
});

test("자정을 넘기는 일정은 이용 시작 날짜로 본다 — 금요일 밤 시작이면 보낸다", () => {
  const friNight = fromKst("2026-12-04", "23:00");
  const satDawn = fromKst("2026-12-05", "01:30");
  assert.equal(ownerSmsWanted(null, kstDateKey(friNight)), true);
  assert.equal(ownerSmsWanted(null, kstDateKey(satDawn)), false);
});

test("사장님 확정 일정 → 우리 예약 막을 구간 — 우리 세팅 · 정리가 손님 이용과 안 겹치게", () => {
  // 사장님 14:00~17:00, 준비 · 청소 없음 → 마감 13:30~17:00(버퍼 포함 12:30~18:00)
  const base = { useStart: fromKst("2026-12-05", "14:00"), useEnd: fromKst("2026-12-05", "17:00"), afterpartyMinutes: 0, prepMinutes: 0, cleanupMinutes: 0 };
  assert.deepEqual(ownerClosureRow(base), { date: "2026-12-05", time: "13:30", minutes: 210 });
  // 우리 일정이 18:00 에 시작하면(세팅 17:00~) 겹치지 않고, 17:30 이면 세팅이 손님 이용과 겹친다 — 버퍼 포함 끝이 18:00
  const c = ownerClosureOf(base);
  assert.equal(c.end + CLOSURE_BUFFER_MS, fromKst("2026-12-05", "18:00"));
  // 우리 일정이 12:30 에 끝나면(정리 ~14:00) 괜찮다 — 버퍼 포함 시작이 12:30
  assert.equal(c.start - CLOSURE_BUFFER_MS, fromKst("2026-12-05", "12:30"));
  // 준비 2시간 · 청소 2시간이면 그 구간까지 우리 이용이 못 들어간다 → 마감 13:00~18:00
  assert.deepEqual(ownerClosureRow({ ...base, prepMinutes: 120, cleanupMinutes: 120 }), { date: "2026-12-05", time: "13:00", minutes: 300 });
  // 자정 근처 — 00:00 시작이면 전날 23:30 부터 막는다(날짜도 전날)
  assert.deepEqual(ownerClosureRow({ ...base, useStart: fromKst("2026-12-06", "00:00"), useEnd: fromKst("2026-12-06", "03:00") }), { date: "2026-12-05", time: "23:30", minutes: 210 });
});

test("사장님 확정 일정 → 고객 단체 견적에서 실제로 막히는 시각(closureSlots + overlapsBusy)", () => {
  // 사장님 14:00~17:00 확정. 우리 단체 3시간(180분) 견적
  const row = ownerClosureRow({ useStart: fromKst("2026-12-05", "14:00"), useEnd: fromKst("2026-12-05", "17:00"), afterpartyMinutes: 0, prepMinutes: 0, cleanupMinutes: 0 });
  const busy = closureSlots([{ date: row.date, time: row.time, minutes: row.minutes }]);
  const blocked = (t: string) => overlapsBusy(busy, "2026-12-05", t, 180);
  assert.equal(blocked("09:30"), false); // 12:30 끝 → 정리 14:00 까지, 손님 이용 전
  assert.equal(blocked("10:00"), true); // 13:00 끝 → 정리가 손님 이용과 겹침
  assert.equal(blocked("15:30"), true);
  assert.equal(blocked("17:30"), true); // 세팅 16:30 부터 → 손님 이용과 겹침
  assert.equal(blocked("18:00"), false); // 세팅 17:00 부터 — 괜찮다
});

test("자정을 넘기는 사장님 일정 — 다음 날 오전 예약도 막히고, 전날 밤 예약이 자정을 넘겨도 막힌다", () => {
  // 운영 실제 사례 모양: 12/3 19:00 ~ 12/4 14:30
  const row = ownerClosureRow({ useStart: fromKst("2026-12-03", "19:00"), useEnd: fromKst("2026-12-04", "14:30"), afterpartyMinutes: 0, prepMinutes: 0, cleanupMinutes: 0 });
  assert.deepEqual(row, { date: "2026-12-03", time: "18:30", minutes: 1200 });
  const busy = closureSlots([{ date: row.date, time: row.time, minutes: row.minutes }]);
  assert.deepEqual(busy, [
    { date: "2026-12-03", start: "17:30", end: "00:00" },
    { date: "2026-12-04", start: "00:00", end: "15:30" },
  ]);
  assert.equal(overlapsBusy(busy, "2026-12-04", "11:30", 180), true); // 다음 날 오전
  assert.equal(overlapsBusy(busy, "2026-12-04", "15:30", 180), false); // 손님 퇴장 + 우리 세팅 1시간 뒤
  assert.equal(overlapsBusy(busy, "2026-12-03", "13:00", 180), false); // 같은 날 낮 단체(정리 17:30 까지)
  assert.equal(overlapsBusy(busy, "2026-12-03", "15:00", 180), true);
  // 전날 밤 늦게 시작해 자정을 넘기는 우리 일정 → 다음 날 칸과 겹친다
  const morning = closureSlots([{ date: "2026-12-10", time: "01:00", minutes: 180 }]);
  assert.equal(overlapsBusy(morning, "2026-12-09", "22:30", 240), true);
  assert.equal(overlapsBusy(morning, "2026-12-09", "19:30", 180), false);
});

test("12/21 — 앞쪽 30분 줄이면 13:00 시작까지 받는다(대표님)", () => {
  const e = { useStart: fromKst("2026-12-21", "17:00"), useEnd: fromKst("2026-12-21", "22:00"), afterpartyMinutes: 0, prepMinutes: 0, cleanupMinutes: 0 };
  const plain = closureSlots([{ ...ownerClosureRow(e), time: ownerClosureRow(e).time }]);
  assert.equal(overlapsBusy(plain, "2026-12-21", "12:30", 180), false);
  assert.equal(overlapsBusy(plain, "2026-12-21", "13:00", 180), true);
  const row = ownerClosureRow(e, 30);
  assert.deepEqual(row, { date: "2026-12-21", time: "17:00", minutes: 300 });
  const trimmed = closureSlots([row]);
  assert.equal(overlapsBusy(trimmed, "2026-12-21", "13:00", 180), false);
  assert.equal(overlapsBusy(trimmed, "2026-12-21", "13:30", 180), true);
  // 레크를 뺀 150분 견적은 13:30 까지
  assert.equal(overlapsBusy(trimmed, "2026-12-21", "13:30", 150), false);
});

test("구글 캘린더 본문 — 메모 없이 누가 · 상태 · 시간, id 는 uuid 에서 '-' 를 뺀 값", () => {
  const e = {
    id: "0b4e7c9e-1234-4abc-9def-0123456789ab",
    side: "owner" as const,
    status: "tentative" as const,
    useStart: fromKst("2026-12-21", "17:00"),
    useEnd: fromKst("2026-12-21", "22:00"),
    afterpartyMinutes: 0,
    prepMinutes: 30,
    cleanupMinutes: 60,
    depositDue: null,
    sharedMemo: "비밀 메모",
    internalMemo: "우리끼리",
    createdBy: "a",
    updatedBy: "a",
    createdAt: 0,
    updatedAt: 0,
  };
  const body = gcalEventBody(e, "어바웃모브");
  assert.equal(body.id, "0b4e7c9e12344abc9def0123456789ab");
  assert.match(body.id, /^[0-9a-v]{5,1024}$/);
  assert.equal(body.summary, "[파티룸] 어바웃모브 가예약");
  assert.equal(body.status, "tentative");
  assert.equal(body.start.dateTime, new Date(fromKst("2026-12-21", "16:30")).toISOString());
  assert.equal(body.end.dateTime, new Date(fromKst("2026-12-21", "23:00")).toISOString());
  assert.ok(!body.description.includes("비밀") && !body.description.includes("우리끼리"));
  assert.equal(gcalEventBody({ ...e, side: "us", status: "confirmed" }, "어바웃모브").summary, "[파티룸] 우주이스케이프 확정");
});

test("구글 캘린더 두 가지 — 전체는 양쪽 다, 「우리 일정만」 은 사장님 쪽 일정을 넣지 않는다", () => {
  assert.deepEqual([...GCAL_KINDS], ["all", "us"]);
  assert.equal(gcalHolds("all", "us"), true);
  assert.equal(gcalHolds("all", "owner"), true);
  assert.equal(gcalHolds("us", "us"), true);
  assert.equal(gcalHolds("us", "owner"), false);
});
