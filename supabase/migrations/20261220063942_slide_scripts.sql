-- 슬라이드 대본(2026-12-20 대표님) — 대본을 진행 화면 슬라이드와 1:1 로 맞추고, 한 장에 멘트 하나만 둔다.
--
-- 왜: 블록 대본(script_blocks — 코드 · 변형 77개)은 한 장면에 변형이 여러 개라 진행 중에 고르고 누를 게 많았다.
--     리모컨으로 진행 화면을 넘기면 대본도 같은 장으로 넘어가게 하려면 대본의 단위가 슬라이드여야 한다.
--
-- 무엇이 생기나
--   slide_script_versions   대본 버전. pages jsonb = { "<장 이름>": "멘트" } — 장 이름은 진행 화면 슬라이드 id(welcome · order · memory-4 · main-0 …)
--                           또는 슬라이드 뒤에 붙는 장(after-live · after-ending …). 목록은 코드(src/lib/slideScript.ts)에 있다.
--                           default_for 가 group / party 인 버전이 단체 / 회차의 기본. 특별 행사는 버전을 복사해 고친다.
--                           처음 비어 있으면 코드의 기본(블록 라이브러리에서 옮긴 멘트)으로 채운다(서버 ensureSlideVersions).
--   group_scripts.slide_version · slide_pages    이 단체가 쓰는 버전(없으면 단체 기본) · 이 단체에서만 고친 장.
--   session_scripts.slide_version · slide_pages  회차도 같다(없으면 일반 파티 기본).
--   진행 기록(group_script_runs · session_script_runs)은 그대로 쓴다 — 장 단위 기록은 variant = 'slide', code = 장 이름.
--
-- 예전 블록 대본(script_blocks · entries)은 지우지 않는다(화면에서만 내린다).
-- 보안: RLS 켬 · 정책 없음 · service_role 만.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   alter table public.group_scripts drop column if exists slide_version, drop column if exists slide_pages;
--   alter table public.session_scripts drop column if exists slide_version, drop column if exists slide_pages;
--   drop table if exists public.slide_script_versions;

create table if not exists public.slide_script_versions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 30),
  default_for text check (default_for is null or default_for in ('group', 'party')),
  pages jsonb not null default '{}'::jsonb check (jsonb_typeof(pages) = 'object'),
  idx integer not null default 0 check (idx between 0 and 9999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists slide_script_versions_default_key on public.slide_script_versions (default_for) where default_for is not null;
comment on table public.slide_script_versions is '진행자 슬라이드 대본 버전(스태프 전용). pages = 장 이름 → 멘트.';

alter table public.group_scripts
  add column if not exists slide_version uuid references public.slide_script_versions(id) on delete set null,
  add column if not exists slide_pages jsonb not null default '{}'::jsonb;
alter table public.session_scripts
  add column if not exists slide_version uuid references public.slide_script_versions(id) on delete set null,
  add column if not exists slide_pages jsonb not null default '{}'::jsonb;

alter table public.slide_script_versions enable row level security;
revoke all on public.slide_script_versions from public, anon, authenticated;
grant select, insert, update, delete on public.slide_script_versions to service_role;
