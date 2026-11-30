-- 사장님(어바웃모브)이 확정한 파티룸 일정 시간에는 우리 예약을 받지 않는다(2026-11-30 대표님).
--
-- 무엇이 달라지나
--   · partyroom_rooms.blocks_our_bookings — 이 파티룸의 사장님 확정 일정으로 우리 예약을 막을지. 기본 켬(지금 파티룸은 어바웃모브 하나).
--   · group_booking_closures.partyroom_event_id — 그 마감 줄을 만든 사장님 일정. 일정이 지워지면 줄도 지운다.
--   · 트리거 partyroom_sync_owner_closure — partyroom_events 가 바뀔 때마다(등록 · 수정 · 삭제(소프트) · 가예약 ↔ 확정)
--     사장님 쪽 · 확정 · 안 지움 · 앞으로의 일정이면 마감 줄을 넣거나 고치고, 아니면 지운다.
--     어느 화면에서 바꿔도(사장님 링크 · SQL) 같은 결과다.
--   · 마감 줄은 고객 단체 견적 화면 · 접수 함수(api/group-booking)가 이미 읽는다. 겹치는 빈 파티 · 노말 회차는
--     서버(partyroom/server.ts)가 저장 뒤에 닫는다(신청자가 있으면 닫지 않고 마감 메모에 남긴다).
--   · 이미 들어 있는 사장님 확정 일정도 이 마이그레이션 끝에서 한 번 맞춘다.
--
-- 막는 구간 — src/lib/partyroom/rules.ts ownerClosureOf 와 같은 식(테스트가 그 식을 본다):
--   마감 시작 = min(준비 시작 + 60분, 이용 시작 − 30분), 마감 끝 = max(청소 끝 − 60분, 이용(+애프터파티) 끝)
--   고객 화면은 여기에 앞뒤 60분을 더해 막는다 → 우리 이용은 사장님 준비 ~ 청소와, 우리 세팅 · 정리는 손님 이용과 안 겹친다.
--
-- 가예약(점선)은 막지 않는다 — 「자리 확정」 일 때만.
--
-- ⚠️ 운영에는 **코드 배포 전에** 적용해도 된다(옛 코드는 새 칸을 모른 채 마감 줄을 그대로 읽는다).
--
-- 되돌리기:
--   drop trigger if exists partyroom_sync_owner_closure on public.partyroom_events;
--   drop function if exists public.partyroom_sync_owner_closure();
--   delete from public.group_booking_closures where partyroom_event_id is not null;
--   alter table public.group_booking_closures drop column if exists partyroom_event_id;
--   alter table public.partyroom_rooms drop column if exists blocks_our_bookings;

alter table public.partyroom_rooms
  add column if not exists blocks_our_bookings boolean not null default true;
comment on column public.partyroom_rooms.blocks_our_bookings is
  '사장님이 확정한 일정 시간에 우리 예약(단체 견적 · 회차)을 막는가. 켜면 트리거가 group_booking_closures 에 줄을 넣는다.';

alter table public.group_booking_closures
  add column if not exists partyroom_event_id uuid references public.partyroom_events(id) on delete cascade;
create unique index if not exists group_booking_closures_partyroom_idx
  on public.group_booking_closures (partyroom_event_id) where partyroom_event_id is not null;
comment on column public.group_booking_closures.partyroom_event_id is
  '이 마감을 만든 사장님(파티룸) 확정 일정. 트리거 partyroom_sync_owner_closure 가 넣고 지운다.';

create or replace function public.partyroom_sync_owner_closure()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  e public.partyroom_events;
  v_blocks boolean;
  v_label text;
  t0 timestamptz;
  t1 timestamptz;
  core_end timestamptz;
  loc timestamp;
  v_minutes integer;
begin
  if tg_op = 'DELETE' then
    delete from public.group_booking_closures where partyroom_event_id = old.id;
    return old;
  end if;
  e := new;
  select r.blocks_our_bookings, r.owner_label into v_blocks, v_label from public.partyroom_rooms r where r.id = e.room_id;
  core_end := e.use_end + make_interval(mins => e.afterparty_minutes);

  if e.side <> 'owner' or e.status <> 'confirmed' or e.deleted_at is not null
     or not coalesce(v_blocks, false) or core_end < now() then
    delete from public.group_booking_closures where partyroom_event_id = e.id;
    return new;
  end if;

  t0 := least(e.use_start - make_interval(mins => e.prep_minutes) + interval '60 minutes', e.use_start - interval '30 minutes');
  t1 := greatest(core_end + make_interval(mins => e.cleanup_minutes) - interval '60 minutes', core_end);
  v_minutes := least(1440, greatest(10, ceil(extract(epoch from (t1 - t0)) / 60)::integer));
  loc := t0 at time zone 'Asia/Seoul';

  insert into public.group_booking_closures (date, start_time, minutes, note, partyroom_event_id)
  values (
    loc::date,
    to_char(loc, 'HH24:MI'),
    v_minutes,
    format('%s 확정 일정 %s ~ %s (사장님 손님 이용)', coalesce(v_label, '파티룸'),
      to_char(e.use_start at time zone 'Asia/Seoul', 'MM/DD HH24:MI'),
      to_char(core_end at time zone 'Asia/Seoul', 'HH24:MI')),
    e.id
  )
  on conflict (partyroom_event_id) where partyroom_event_id is not null
  do update set date = excluded.date, start_time = excluded.start_time, minutes = excluded.minutes, note = excluded.note;
  return new;
end;
$$;
revoke all on function public.partyroom_sync_owner_closure() from public, anon, authenticated;

drop trigger if exists partyroom_sync_owner_closure on public.partyroom_events;
create trigger partyroom_sync_owner_closure
  after insert or update or delete on public.partyroom_events
  for each row execute function public.partyroom_sync_owner_closure();

-- 이미 있는 사장님 일정도 한 번 맞춘다(값은 그대로, 트리거만 돌린다).
update public.partyroom_events set updated_at = updated_at where side = 'owner' and deleted_at is null;
