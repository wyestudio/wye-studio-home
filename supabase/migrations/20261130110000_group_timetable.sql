-- 단체 타임테이블 · 레크리에이션 · 미니게임 기록(2026-11-30 대표님).
--
-- 무엇이 생기나
--   group_activity_catalog   레크 · 미니게임 목록(단체 도구 › 레크 · 미니게임). 이름 · 버전(초성퀴즈의 한국영화 / 방탈출 테마명 / 라면명)
--                            · 기본 소요 · 점수 방식(winner 1등만 · ranking 순위 10/7/5/3/1 · points 문제당 1점 · custom 자유 점수) · 점수(1등 점수 또는 문제 수)
--   group_activities         단체마다 고른 게임과 결과(jsonb — winners · ranking · scores, 팀은 팀 편성 순서). 레크 2 · 미니게임 2칸이 기본, 자유롭게 늘리고 뺀다
--   group_timetables         단체마다 타임테이블(segments jsonb — 구간 키 · 묶음 · 이름 · 길이 · 실제 시간 · 담당 · 메모 · 자동 여부)과 토글(flags — 시상식 · 생파)
--                            저장이 없으면 옵션으로 그때그때 만들어 보여준다. 옵션이 바뀌면 자동 구간만 다시 맞춘다(코드 mergeTimetable)
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.group_activities, public.group_timetables, public.group_activity_catalog;

create table if not exists public.group_activity_catalog (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('recreation', 'minigame')),
  name text not null check (char_length(name) between 1 and 40),
  variants text[] not null default '{}',
  default_minutes integer check (default_minutes is null or default_minutes between 0 and 600),
  score_mode text not null check (score_mode in ('winner', 'ranking', 'points', 'custom')),
  points integer not null default 0 check (points between 0 and 99),
  idx integer not null default 0 check (idx between 0 and 999),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists group_activity_catalog_name_key on public.group_activity_catalog (kind, lower(name));
comment on table public.group_activity_catalog is '레크리에이션 · 미니게임 목록. 숨기면 새로 고를 수 없지만 옛 기록은 남는다.';

create table if not exists public.group_activities (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.group_booking_inquiries(id) on delete cascade,
  kind text not null check (kind in ('recreation', 'minigame')),
  idx integer not null check (idx between 0 and 99),
  catalog_id uuid references public.group_activity_catalog(id) on delete set null,
  variant text check (variant is null or char_length(variant) <= 30),
  result jsonb not null default '{}'::jsonb,
  memo text check (memo is null or char_length(memo) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists group_activities_inquiry_idx on public.group_activities (inquiry_id, kind, idx);
comment on table public.group_activities is '단체별 레크 · 미니게임 기록. result: {winners:[팀], ranking:[[팀],…], scores:{팀:점수}} — 팀은 팀 편성 순서(0부터).';

create table if not exists public.group_timetables (
  inquiry_id uuid primary key references public.group_booking_inquiries(id) on delete cascade,
  segments jsonb not null default '[]'::jsonb,
  flags jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.group_timetables is '단체별 타임테이블. 없으면 옵션으로 자동 생성해 보여준다.';

alter table public.group_activity_catalog enable row level security;
alter table public.group_activities enable row level security;
alter table public.group_timetables enable row level security;
revoke all on public.group_activity_catalog, public.group_activities, public.group_timetables from anon, authenticated;
grant select, insert, update, delete on public.group_activity_catalog to service_role;
grant select, insert, update, delete on public.group_activities to service_role;
grant select, insert, update, delete on public.group_timetables to service_role;

-- 기본 목록(2026-11-30 대표님) — 비어 있을 때만. src/lib/groupActivities.ts DEFAULT_CATALOG 와 같다(테스트가 대조한다).
insert into public.group_activity_catalog (idx, kind, name, score_mode, points, default_minutes, variants)
select v.idx, v.kind, v.name, v.score_mode, v.points, v.default_minutes, v.variants::text[]
from (
  values
    (0, 'recreation', '목격! 기억!', 'winner', 5, 12, '{}'),
    (1, 'recreation', '너도?! 나도?!', 'custom', 0, 10, '{}'),
    (2, 'recreation', '스톱! 앤 고!', 'ranking', 0, 15, '{}'),
    (3, 'recreation', '첫인상 빙고', 'winner', 0, 15, '{}'),
    (4, 'minigame', '캐릭터 퀴즈', 'points', 15, 10, '{}'),
    (5, 'minigame', '상식 퀴즈', 'points', 15, 10, '{}'),
    (6, 'minigame', '초성퀴즈', 'points', 15, 10, '{"한국영화","방탈출 테마명","라면명"}'),
    (7, 'minigame', '브랜드 로고 맞추기', 'points', 15, 10, '{}'),
    (8, 'minigame', '소리퀴즈', 'points', 15, 10, '{}')
) as v(idx, kind, name, score_mode, points, default_minutes, variants)
where not exists (select 1 from public.group_activity_catalog);
