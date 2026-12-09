-- BAR-O 개인 회차(파티 · 노말)의 문제별 결과를 회차 단위로 남긴다 (데이터 자산 보고서 P0-3)
--
-- 1. baro_runs — 회차(run) 하나에 한 줄. 받는 길: POST /api/baro-result (열쇠 BARO_RESULT_SECRET).
--      payload  받는 쪽(src/lib/baroGroupResult.ts 의 cleanBaroRunTeams)이 걸러 낸 팀별 기록 —
--               점수 · 등급 · 푼 문제 · 힌트 · 정답 보기와 그 시각(solvedOrder · hintLog · answerLog, epoch ms).
--               닉네임 · 실명은 담지 않는다(팀명만).
--      sealed_at 회차를 끝낸 시각. 보내 오면 늦게 도착한 옛 전송이 새 기록을 덮지 않게 비교한다.
--    ⚠️ theme_rankings 는 공개 화면이 모든 칸을 읽는 표라 문제별 기록을 거기 두지 않는다.
--       이 표는 RLS 를 켜고 정책을 두지 않는다 — 서버(service_role)만 읽고 쓴다.
-- 2. theme_rankings.run_id — 순위표 한 줄이 어느 회차인지. 기존 BAR-O 줄은 external_ref(runId:seat)에서 채운다.
--
-- 단체 회차의 시각은 group_baro_results.payload 의 teams[] 에 들어가므로 표를 바꾸지 않는다.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   alter table public.theme_rankings drop column if exists run_id;
--   drop table if exists public.baro_runs;

create table if not exists public.baro_runs (
  run_id text primary key check (length(run_id) between 1 and 64),
  play_mode text not null check (play_mode in ('party', 'normal')),
  played_on date not null,
  start_time text check (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  sealed_at timestamptz,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 100000),
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists baro_runs_played_on_idx on public.baro_runs (played_on, start_time);
comment on table public.baro_runs is 'BAR-O 가 보낸 개인 회차(파티 · 노말) 결과 — 팀별 문제 풀이 · 힌트 · 정답 보기와 그 시각. 회차(run)마다 한 줄.';

alter table public.baro_runs enable row level security;
revoke all on public.baro_runs from public, anon, authenticated;
grant select, insert, update, delete on public.baro_runs to service_role;

alter table public.theme_rankings add column if not exists run_id text;
update public.theme_rankings
   set run_id = split_part(external_ref, ':', 1)
 where source = 'baro' and run_id is null and external_ref like '%:%';
create index if not exists theme_rankings_run_idx on public.theme_rankings (run_id) where run_id is not null;
comment on column public.theme_rankings.run_id is 'BAR-O 회차 id — baro_runs.run_id 와 잇는다. 어드민 직접 입력 줄은 null.';
