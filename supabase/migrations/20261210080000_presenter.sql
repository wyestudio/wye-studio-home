-- 파티모드 진행 화면(대표님이 만든 WYE Studio 단일 HTML)을 단체 · 회차에 붙인다(2026-12-10 대표님).
--
-- 무엇이 생기나
--   group_presentations     단체마다 한 줄 — 진행 화면 상태(state jsonb: 스킨 · 진행 순서 · 포인트 등급 · 게임 · 환영 문구 · 페이지 교체 그림 · 추첨 결과 …).
--                           관리자 탭(진행 화면)에서 고른 값과, 진행 화면이 저장한 편집이 같은 줄에 들어간다.
--   session_presentations   파티모드 회차마다 한 줄. 같은 모양. 노말모드 회차는 쓰지 않는다.
--   admin-tools 버킷        진행 화면 자산(배경 그림 · 오디오 · 글꼴 · 템플릿 · 목록)을 올릴 수 있게 허용 종류를 넓힌다.
--                           파일은 presenter/<판>/… 에 scripts/admin-tools/upload-presenter.mjs 로 사람이 올린다(마이그레이션으로는 안 올라간다).
--
-- 왜 8MB 인가: 환영 1 · 2 페이지를 PNG/PDF 로 바꾸면 그림이 webp(960×540, 보통 100~300KB)로 상태 안에 들어간다.
--   저장 코드(src/lib/presenter.ts cleanPresenterState)가 그림 한 장 4MB · 전체 8MB 로 다시 자른다.
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만. 상태에는 닉네임 · 방수 · 팀명만 있고 이름 · 연락처는 없다(회차는 닉네임이 없으면 이름 — 명찰과 같은 결정).
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.group_presentations, public.session_presentations;
--   update storage.buckets set allowed_mime_types = array['text/html'] where id = 'admin-tools';

create table if not exists public.group_presentations (
  inquiry_id uuid primary key references public.group_booking_inquiries(id) on delete cascade,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 8388608),
  updated_at timestamptz not null default now()
);
comment on table public.group_presentations is '단체별 파티모드 진행 화면(WYE Studio HTML) 상태. 관리자 탭의 설정과 진행 화면이 저장한 편집이 함께 들어간다.';

create table if not exists public.session_presentations (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 8388608),
  updated_at timestamptz not null default now()
);
comment on table public.session_presentations is '파티모드 회차별 진행 화면 상태. group_presentations 와 같은 모양.';

alter table public.group_presentations enable row level security;
alter table public.session_presentations enable row level security;
revoke all on public.group_presentations, public.session_presentations from public, anon, authenticated;
grant select, insert, update, delete on public.group_presentations to service_role;
grant select, insert, update, delete on public.session_presentations to service_role;

-- 진행 화면 자산. 한도(50MB)는 그대로 — free 플랜의 파일 상한이다. 분리 스크립트가 50MB 넘는 파일을 만들면 멈춘다.
update storage.buckets
set allowed_mime_types = array[
  'text/html', 'application/json',
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml',
  'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg',
  'font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'application/octet-stream'
]
where id = 'admin-tools';
