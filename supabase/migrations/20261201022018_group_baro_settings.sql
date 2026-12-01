-- 단체 대관을 BAR-O(현장 앱, wye-studio-webapp)가 불러올 때 쓰는 단체별 설정 두 칸(2026-12-01 대표님).
--
-- 무엇이 생기나
--   group_booking_inquiries.baro_team_mode      preset(팀 편성 탭의 편성을 그대로) / draw(현장에서 추첨). 기본 draw
--   group_booking_inquiries.baro_timer_minutes  방탈출 제한 시간(분). 비우면 BAR-O 기본값
--
-- 읽는 곳: /api/baro-sessions(단체 상세) · 어드민 단체 상세 › 팀 편성 탭. 어드민 뷰는 바꾸지 않는다(표에서 직접 읽는다).
--
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   alter table public.group_booking_inquiries drop column if exists baro_team_mode, drop column if exists baro_timer_minutes;

alter table public.group_booking_inquiries
  add column if not exists baro_team_mode text not null default 'draw'
    check (baro_team_mode in ('preset', 'draw')),
  add column if not exists baro_timer_minutes integer
    check (baro_timer_minutes is null or baro_timer_minutes between 1 and 180);

comment on column public.group_booking_inquiries.baro_team_mode is
  'BAR-O 팀 방식. preset: 팀 편성 탭의 편성을 그대로 보낸다 / draw: 명단만 보내고 현장에서 추첨한다.';
comment on column public.group_booking_inquiries.baro_timer_minutes is
  'BAR-O 방탈출 제한 시간(분). null 이면 BAR-O 기본값.';
