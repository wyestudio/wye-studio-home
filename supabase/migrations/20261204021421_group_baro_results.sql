-- BAR-O(현장 앱)가 단체 회차를 마칠 때 보내는 결과(2026-12-04 대표님).
--
--   group_baro_results   회차(run) 하나에 한 줄. 단체 예약(inquiry)에 붙는다. 한 단체에 회차가 둘 이상일 수 있다(다시 진행).
--     payload            받는 쪽(src/lib/baroGroupResult.ts 의 cleanBaroGroupResult)이 걸러 낸 값만 — 팀 · 방탈출 · 미니게임 · 포인트 조정.
--                        닉네임 말고 개인정보(출생년도 등)는 담지 않는다.
--     sealed_at          BAR-O 가 회차를 끝낸 시각. 늦게 도착한 옛 전송이 새 기록을 덮지 않게 비교한다.
--
-- 받는 길: POST /api/baro-result/group (열쇠 BARO_RESULT_SECRET). 상점 구매는 BAR-O 가 기록하지 않아 없다.
-- 보안: RLS 를 켜고 정책을 두지 않는다. 서버(service_role)만 읽고 쓴다.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.group_baro_results;

create table if not exists public.group_baro_results (
  run_id text primary key check (length(run_id) between 1 and 64),
  inquiry_id uuid not null references public.group_booking_inquiries(id) on delete cascade,
  sealed_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 100000),
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists group_baro_results_inquiry_idx on public.group_baro_results (inquiry_id, sealed_at desc);
comment on table public.group_baro_results is 'BAR-O 가 보낸 단체 회차 결과(팀 · 방탈출 · 미니게임 · 포인트 조정). 회차(run)마다 한 줄.';

alter table public.group_baro_results enable row level security;
revoke all on public.group_baro_results from anon, authenticated;
grant select, insert, update, delete on public.group_baro_results to service_role;
