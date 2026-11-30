-- 파티룸 캘린더 → 구글 캘린더(2026-12-01 대표님 — 폰 홈 화면 위젯에 바로 보이게).
--
-- 서비스 계정(구글 시트 연동과 같은 계정)이 파티룸마다 구글 캘린더를 직접 만들고, 정한 이메일에 「보기」 로 공유한다.
-- 일정 저장 · 삭제 직후 바로 보내고, 실패 · SQL 변경은 15분 cron(unpaid-alert → runPartyroomJobs)이 다시 맞춘다. 사이트 → 구글 한쪽 방향.
--
--   partyroom_rooms.gcal_share_emails   공유할 이메일(관리자 DB 값 — 코드 · 저장소에 적지 않는다). 비어 있고 캘린더도 없으면 쓰지 않는다
--   partyroom_rooms.gcal_shared_emails  이미 공유한 이메일(목록에서 빠지면 공유를 거둔다)
--   partyroom_rooms.gcal_calendar_id    서비스 계정이 만든 캘린더 id
--   partyroom_events.gcal_synced_at     마지막으로 구글에 반영한 시각(updated_at 보다 오래됐으면 다시 보낸다)
--   partyroom_events.gcal_error         마지막 실패 내용(관리자 화면에 보인다)
--
-- 보안: 기존 표의 RLS · 권한을 그대로 따른다(anon · authenticated 는 닿지 못한다).
-- ⚠️ 코드보다 먼저 적용한다(새 코드가 이 칸을 읽는다).
--
-- 되돌리기:
--   alter table public.partyroom_events drop column if exists gcal_synced_at, drop column if exists gcal_error;
--   alter table public.partyroom_rooms drop column if exists gcal_calendar_id, drop column if exists gcal_share_emails, drop column if exists gcal_shared_emails;
--   (구글 쪽 캘린더는 서비스 계정 소유라 남는다 — 필요하면 API 로 지운다)

alter table public.partyroom_rooms
  add column if not exists gcal_calendar_id text check (gcal_calendar_id is null or char_length(gcal_calendar_id) <= 200),
  add column if not exists gcal_share_emails text[] not null default '{}',
  add column if not exists gcal_shared_emails text[] not null default '{}';
comment on column public.partyroom_rooms.gcal_share_emails is '구글 캘린더를 「보기」 로 공유할 이메일. 관리자 DB 값 — 코드에 적지 않는다.';

alter table public.partyroom_events
  add column if not exists gcal_synced_at timestamptz,
  add column if not exists gcal_error text check (gcal_error is null or char_length(gcal_error) <= 200);
comment on column public.partyroom_events.gcal_synced_at is '마지막으로 구글 캘린더에 반영한 시각. updated_at 보다 오래됐으면 15분 cron 이 다시 보낸다.';
