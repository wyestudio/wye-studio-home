-- 회차(일반 파티 · 노말) 대본(2026-11-30 대표님) — 단체 대본과 같은 라이브러리(script_blocks)를 회차에도 붙인다.
--
-- 무엇이 생기나
--   session_scripts       회차마다 하나. entries · settings 는 group_scripts 와 같은 모양(블록 순서 · 포함 · 고친 줄 / 진행자 · 레크 · 시즌 …).
--                         없으면 파티 기본(첫인상 빙고 → 랜덤 팀 배정 → 휴식 · 수거 → 팀명 → 목격! 기억! → 1부 → 코인마켓 · 자율 퇴장)으로 자동 조립해 보여준다.
--   session_script_runs   진행 모드의 블록별 실제 소요(시작 · 끝).
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만(정답 · 해설이 들어 있는 대본이다).
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.session_script_runs, public.session_scripts;

create table if not exists public.session_scripts (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  entries jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.session_scripts is '회차별 대본 — 라이브러리 블록의 순서 · 포함 여부 · 그 회차에서 고친 줄. 없으면 파티 기본으로 자동 조립.';

create table if not exists public.session_script_runs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  code text not null check (char_length(code) <= 40),
  variant text check (variant is null or char_length(variant) <= 30),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists session_script_runs_session_idx on public.session_script_runs (session_id, started_at);
comment on table public.session_script_runs is '회차 진행 모드의 블록별 실제 소요(시작 · 끝).';

alter table public.session_scripts enable row level security;
alter table public.session_script_runs enable row level security;
revoke all on public.session_scripts, public.session_script_runs from anon, authenticated;
grant select, insert, update, delete on public.session_scripts to service_role;
grant select, insert, delete on public.session_script_runs to service_role;
