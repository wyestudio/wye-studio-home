-- 사장님 확정 일정으로 막는 구간을 일정마다 앞쪽에서 줄일 수 있게(2026-11-30 대표님 — 12/21 은 13:00 시작까지 받기).
--
-- partyroom_events.block_start_trim_minutes — 우리 예약 막기를 앞쪽에서 몇 분 줄이나(0~240, 기본 0).
--   12/21 어바웃모브 17:00 손님 이용 → 기본은 우리 단체 12:30 시작까지(정리 90분이 17:00 전에 끝나게).
--   30분 줄이면 13:00 시작까지 받는다(우리 정리가 사장님 손님 이용과 30분 겹치는 것은 대표님이 감수하기로 함).
--   사장님 화면 · 문자에는 나오지 않는다(우리끼리 값). 사장님이 그 일정을 고쳐도 값은 남는다.
-- 트리거 partyroom_sync_owner_closure 가 마감 시작을 그만큼 늦춘다. 나머지는 20261130130000 과 같다. (20261130150000 은 유력 고객 보드가 쓴다 — 번호를 피했다).
--
-- 되돌리기: alter table public.partyroom_events drop column if exists block_start_trim_minutes; (그리고 20261130130000 의 함수로 되돌린다)

alter table public.partyroom_events
  add column if not exists block_start_trim_minutes integer not null default 0 check (block_start_trim_minutes between 0 and 240);
comment on column public.partyroom_events.block_start_trim_minutes is
  '사장님 확정 일정으로 우리 예약을 막을 때 앞쪽에서 줄이는 분(대표님이 일정마다 정함). 우리끼리 값 — 사장님 쪽에는 안 보인다.';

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

  t0 := least(e.use_start - make_interval(mins => e.prep_minutes) + interval '60 minutes', e.use_start - interval '30 minutes')
        + make_interval(mins => e.block_start_trim_minutes);
  t1 := greatest(core_end + make_interval(mins => e.cleanup_minutes) - interval '60 minutes', core_end);
  if t0 >= t1 then t0 := t1 - interval '10 minutes'; end if;
  v_minutes := least(1440, greatest(10, ceil(extract(epoch from (t1 - t0)) / 60)::integer));
  loc := t0 at time zone 'Asia/Seoul';

  insert into public.group_booking_closures (date, start_time, minutes, note, partyroom_event_id)
  values (
    loc::date,
    to_char(loc, 'HH24:MI'),
    v_minutes,
    format('%s 확정 일정 %s ~ %s (사장님 손님 이용)%s', coalesce(v_label, '파티룸'),
      to_char(e.use_start at time zone 'Asia/Seoul', 'MM/DD HH24:MI'),
      to_char(core_end at time zone 'Asia/Seoul', 'HH24:MI'),
      case when e.block_start_trim_minutes > 0 then format(' · 앞쪽 %s분 줄여 받음', e.block_start_trim_minutes) else '' end),
    e.id
  )
  on conflict (partyroom_event_id) where partyroom_event_id is not null
  do update set date = excluded.date, start_time = excluded.start_time, minutes = excluded.minutes, note = excluded.note;
  return new;
end;
$$;
revoke all on function public.partyroom_sync_owner_closure() from public, anon, authenticated;
