-- 파티룸 캘린더 → 구글 캘린더 「우리 일정만」 (2026-12-09 대표님 — 팀원마다 보고 싶은 범위가 다르다).
--
-- 처음부터 있던 캘린더(gcal_calendar_id)는 양쪽 일정을 전부 담는다. 여기에 파티룸마다 캘린더를 하나 더 둔다:
-- 사장님 쪽 일정은 빼고 우리 일정만(가예약 포함) 담는 캘린더. 서비스 계정이 따로 만들고, 따로 정한 이메일에 「보기」 로 공유한다.
-- 두 캘린더는 서로 상관없이 맞춘다 — 한쪽이 실패해도 다른 쪽은 반영되고, 실패한 쪽만 15분 cron 이 다시 보낸다.
--
--   partyroom_rooms.gcal_us_share_emails   「우리 일정만」 을 공유할 이메일(관리자 DB 값 — 코드 · 저장소에 적지 않는다)
--   partyroom_rooms.gcal_us_shared_emails  이미 공유한 이메일(목록에서 빠지면 공유를 거둔다)
--   partyroom_rooms.gcal_us_calendar_id    서비스 계정이 만든 「우리 일정만」 캘린더 id. 공유할 이메일이 생기면 처음 한 번 만든다
--   partyroom_events.gcal_us_synced_at     「우리 일정만」 캘린더에 마지막으로 반영한 시각. 비어 있으면 아직 안 보낸 것이라,
--                                          캘린더를 새로 만든 날 지금까지의 우리 일정이 cron 한두 번에 채워진다
--   partyroom_events.gcal_us_error         「우리 일정만」 캘린더 마지막 실패 내용
--
-- 보안: 기존 표의 RLS · 권한을 그대로 따른다(anon · authenticated 는 닿지 못한다). 새 함수 · 표는 없다.
-- ⚠️ 코드보다 먼저 적용한다(새 코드가 이 칸을 읽는다).
--
-- 되돌리기:
--   alter table public.partyroom_events drop column if exists gcal_us_synced_at, drop column if exists gcal_us_error;
--   alter table public.partyroom_rooms drop column if exists gcal_us_calendar_id, drop column if exists gcal_us_share_emails, drop column if exists gcal_us_shared_emails;
--   (구글 쪽 캘린더는 서비스 계정 소유라 남는다 — 필요하면 API 로 지운다)

alter table public.partyroom_rooms
  add column if not exists gcal_us_calendar_id text check (gcal_us_calendar_id is null or char_length(gcal_us_calendar_id) <= 200),
  add column if not exists gcal_us_share_emails text[] not null default '{}',
  add column if not exists gcal_us_shared_emails text[] not null default '{}';
comment on column public.partyroom_rooms.gcal_us_share_emails is '구글 캘린더 「우리 일정만」 을 「보기」 로 공유할 이메일. 관리자 DB 값 — 코드에 적지 않는다.';

alter table public.partyroom_events
  add column if not exists gcal_us_synced_at timestamptz,
  add column if not exists gcal_us_error text check (gcal_us_error is null or char_length(gcal_us_error) <= 200);
comment on column public.partyroom_events.gcal_us_synced_at is '구글 캘린더 「우리 일정만」 에 마지막으로 반영한 시각. 우리 일정에만 쓴다. updated_at 보다 오래됐으면 15분 cron 이 다시 보낸다.';
