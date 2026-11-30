-- 단체 대본(2026-11-30 대표님) — 공통 라이브러리 + 단체별 대본 + 진행 기록.
--
-- 무엇이 생기나
--   script_blocks       대본 라이브러리. 코드(A01 …) + 변형(variant)이 한 블록. steps jsonb = [{kind: speech|cue|note|spoiler|timer, text, seconds?}].
--                       단계(stage) · 예상 소요(seconds) · 상태(ready / needs_review 초안 / needs_script 대본 없음) · 쓰는 모드(group · party) · 출처.
--                       처음 비어 있으면 코드의 기본 라이브러리(src/lib/scriptLibrary*.ts — 대표님 자료 A01~I02)로 채워진다(서버 ensureScriptLibrary).
--   group_scripts       단체마다 하나. entries jsonb = [{code, variant, enabled, steps?, title?, custom?}] — steps 가 있으면 그 단체에서 고친 것.
--                       settings jsonb = 진행자 · 스태프 · 가이드집 · 자물쇠 · 시즌 · 엔딩 분기 · 치환값 덮어쓰기. 없으면 단체 데이터로 자동 조립해 보여준다.
--   group_script_runs   진행 모드가 적는 블록별 시작 · 끝 시각(실제 소요). 타임테이블 구간의 실제 시간을 채우는 재료.
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만. 정답 · 해설(spoiler)이 들어 있다 — 공개 화면 · 참가자 화면에 절대 내보내지 않는다.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.group_script_runs, public.group_scripts, public.script_blocks;

create table if not exists public.script_blocks (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^[A-Z][0-9]{2}$' or code ~ '^custom-[a-z0-9]{1,20}$'),
  variant text check (variant is null or variant ~ '^[a-z0-9_]{1,30}$'),
  variant_label text check (variant_label is null or char_length(variant_label) <= 40),
  title text not null check (char_length(title) between 1 and 60),
  stage text not null check (stage in ('opening', 'icebreak', 'teams', 'warmup', 'intro', 'live', 'ending', 'results', 'closing')),
  steps jsonb not null default '[]'::jsonb,
  seconds integer check (seconds is null or seconds between 0 and 7200),
  status text not null default 'ready' check (status in ('ready', 'needs_review', 'needs_script')),
  modes text[] not null default '{group,party}',
  source text check (source is null or char_length(source) <= 120),
  idx integer not null default 0 check (idx between 0 and 9999),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists script_blocks_code_variant_key on public.script_blocks (code, coalesce(variant, ''));
comment on table public.script_blocks is '진행자 대본 라이브러리(스태프 전용 — 정답 · 해설 포함). 코드 + 변형이 한 블록.';

create table if not exists public.group_scripts (
  inquiry_id uuid primary key references public.group_booking_inquiries(id) on delete cascade,
  entries jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.group_scripts is '단체별 대본 — 라이브러리 블록의 순서 · 포함 여부 · 그 단체에서 고친 줄. 없으면 자동 조립.';

create table if not exists public.group_script_runs (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.group_booking_inquiries(id) on delete cascade,
  code text not null check (char_length(code) <= 40),
  variant text check (variant is null or char_length(variant) <= 30),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists group_script_runs_inquiry_idx on public.group_script_runs (inquiry_id, started_at);
comment on table public.group_script_runs is '진행 모드의 블록별 실제 소요(시작 · 끝). 타임테이블 실제 시간의 재료.';

alter table public.script_blocks enable row level security;
alter table public.group_scripts enable row level security;
alter table public.group_script_runs enable row level security;
revoke all on public.script_blocks, public.group_scripts, public.group_script_runs from anon, authenticated;
grant select, insert, update, delete on public.script_blocks to service_role;
grant select, insert, update, delete on public.group_scripts to service_role;
grant select, insert, delete on public.group_script_runs to service_role;
