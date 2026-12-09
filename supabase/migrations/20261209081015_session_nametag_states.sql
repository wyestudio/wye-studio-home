-- 파티모드 회차의 명찰 제작기 저장본 — 단체의 group_nametag_states 와 같은 모양, 회차(session)마다 한 줄.
--
--   state  제작기에서 고친 명찰(이름 · 방수 · 글자 위치/크기 · 에디션 · 기준). src/lib/groupNametag.ts 의 cleanNametagState 가 거른 값만.
--          ⚠️ 닉네임이 빈 참가자는 실명이 들어간다(대표님 결정 2026-12-09) — 개인정보다. 서버(service_role)만 읽고 쓴다.
--          회차가 지워지면 같이 지워진다.
--
-- 받는 길: 어드민 회차 상세 › 「명찰 생성」(src/app/(site)/admin/sessions/[id]/nametagActions.ts).
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.session_nametag_states;

create table if not exists public.session_nametag_states (
  session_id uuid primary key references public.sessions(id) on delete cascade,
  state jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 300000),
  updated_at timestamptz not null default now()
);
comment on table public.session_nametag_states is '파티모드 회차의 명찰 제작기 저장본(닉네임이 없으면 실명 포함). 회차마다 한 줄.';

alter table public.session_nametag_states enable row level security;
revoke all on public.session_nametag_states from public, anon, authenticated;
grant select, insert, update, delete on public.session_nametag_states to service_role;
