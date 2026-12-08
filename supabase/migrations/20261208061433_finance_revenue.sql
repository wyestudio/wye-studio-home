-- 재무 1단계 — 매출 현황(2026-12-08 대표님).
--
-- 무엇인가
--   매출은 저장하지 않고 예약(applications · group_booking_inquiries)에서 그때그때 계산한다(src/lib/financeRevenue.ts).
--   다만 예약 기록만으로는 알 수 없는 것 세 가지를 따로 적는다.
--     · 협찬 · 지인 할인처럼 **실제 받은 돈이 예약 금액과 다른 건**, 받았다가 돌려줄 예약금
--     · 취소 건에서 **실제로 환불한 금액** — 비어 있으면 규정(refundPolicy.ts)으로 계산한다
--     · 단체의 **총 이용 금액**(요금표 코드가 바뀌어도 지난 행사 금액이 달라지지 않게)과
--       카드로 받은 단체의 **통장에 들어온 금액**(카드 수수료를 거꾸로 계산)
--
-- 무엇이 생기나
--   application_money          파티 · 노말 예약 한 건의 돈 보정. applications 와 submit_application_v3 는 건드리지 않는다.
--                              reason        sponsor 협찬 · friend 지인 할인 · invite 초대 · other 기타. 비어 있으면 「환불 금액만 적은 건」
--                              received_krw  실제 받은 금액. 비어 있으면 예약 금액(applications.amount_krw) 그대로
--                              refundable_krw 그중 돌려줄 금액(협찬 예약금). 매출 = 받은 금액 − 돌려줄 금액
--                              returned_at   돌려준 날
--                              refund_amount_krw 취소 건의 실제 환불 금액
--   group_booking_inquiries    칸 4개 추가 — 전부 비어 있어도 된다(기존 동작에 영향 없음)
--                              total_krw        저장한 총 이용 금액. 금액이 바뀌는 서버 액션이 저장할 때마다 다시 적는다
--                              card_charged_krw 통장 입금액을 적은 그때의 카드 결제액
--                              card_settled_krw 통장에 들어온 금액(여러 번 나뉘어 들어와도 합계)
--                              card_settled_at  적은 시각
--
-- 개인정보 없음(금액 · 사유 · 메모만). 메모에 이름 · 연락처를 적지 않는다.
-- 보안: RLS 켬 · 정책 없음 · service_role 만(관리자 서버 전용).
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.application_money;
--   alter table public.group_booking_inquiries
--     drop column if exists total_krw, drop column if exists card_charged_krw,
--     drop column if exists card_settled_krw, drop column if exists card_settled_at;

create table if not exists public.application_money (
  application_id uuid primary key references public.applications(id) on delete cascade,
  reason text check (reason is null or reason in ('sponsor', 'friend', 'invite', 'other')),
  received_krw integer check (received_krw is null or received_krw between 0 and 100000000),
  refundable_krw integer not null default 0 check (refundable_krw >= 0),
  returned_at timestamptz,
  refund_amount_krw integer check (refund_amount_krw is null or refund_amount_krw between 0 and 100000000),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 사유를 골랐으면 받은 금액을 적는다(협찬은 0원이라도).
  constraint application_money_reason_needs_received check (reason is null or received_krw is not null),
  -- 돌려줄 금액은 받은 금액을 넘지 못한다.
  constraint application_money_refundable_le_received check (refundable_krw = 0 or (received_krw is not null and refundable_krw <= received_krw)),
  -- 돌려줄 금액이 없으면 「돌려줌」 날짜도 없다.
  constraint application_money_returned_needs_refundable check (returned_at is null or refundable_krw > 0)
);
comment on table public.application_money is '파티 · 노말 예약의 돈 보정(협찬 · 지인 할인 · 돌려줄 예약금 · 실제 환불 금액). 매출 계산(financeRevenue.ts)만 읽는다. applications 의 금액은 고치지 않는다. 개인정보 없음.';

alter table public.application_money enable row level security;
revoke all on public.application_money from anon, authenticated;
grant select, insert, update, delete on public.application_money to service_role;

alter table public.group_booking_inquiries
  add column if not exists total_krw integer,
  add column if not exists card_charged_krw integer,
  add column if not exists card_settled_krw integer,
  add column if not exists card_settled_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'group_booking_inquiries_total_krw_chk') then
    alter table public.group_booking_inquiries
      add constraint group_booking_inquiries_total_krw_chk check (total_krw is null or total_krw between 0 and 100000000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'group_booking_inquiries_card_money_chk') then
    alter table public.group_booking_inquiries
      add constraint group_booking_inquiries_card_money_chk check (
        (card_charged_krw is null or card_charged_krw between 0 and 100000000)
        and (card_settled_krw is null or card_settled_krw between 0 and 100000000)
        -- 통장 입금액을 적었으면 그때의 카드 결제액 · 적은 시각도 함께 있다.
        and ((card_settled_krw is null) = (card_charged_krw is null))
        and ((card_settled_krw is null) = (card_settled_at is null))
      );
  end if;
end $$;

comment on column public.group_booking_inquiries.total_krw is '저장한 총 이용 금액(재무). 금액이 바뀌는 서버 액션이 저장할 때마다 다시 적는다 — 요금표 코드가 바뀌어도 지난 행사 금액은 유지된다.';
comment on column public.group_booking_inquiries.card_settled_krw is '카드로 받은 단체의 통장 입금액 합계(재무). 카드 수수료 = card_charged_krw − card_settled_krw.';
