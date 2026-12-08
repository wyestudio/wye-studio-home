-- 재무 3단계 — 회차당 비용의 「분류마다 어느 모드가 쓰나」 (2026-12-08 대표님 2 · 3차 답).
--
-- 무엇인가
--   소모품 세부 3가지 · 대관료 · 광고비를 어느 모드(단체 · 파티 · 노말)의 회차에 나눌지 한 번만 체크해 둔다.
--   노말은 다과 · 음료를 안 주니 「음료 · 다과」 와 「대관료」 를 빼 두면, 노말 회차에는 굿즈 · 행사 · 방탈출 용품 · 광고비만 붙는다.
--   줄이 없는 분류는 코드의 기본값(src/lib/financeCost.ts DEFAULT_COST_SHARES)을 쓴다 — 표가 비어 있어도 화면은 뜬다.
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만(재무 잠금 안 화면 전용). 금액 · 개인정보 없음.
-- 운영에는 코드 배포 전에 적용한다.
--
-- 되돌리기:
--   drop table if exists public.finance_cost_shares;

create table if not exists public.finance_cost_shares (
  cost_key text primary key check (cost_key in ('supplies/drink_snack', 'supplies/goods', 'supplies/event_supplies', 'rent', 'ads')),
  use_group boolean not null default true,
  use_party boolean not null default true,
  use_normal boolean not null default true,
  updated_at timestamptz not null default now()
);
comment on table public.finance_cost_shares is '회차당 비용 — 분류마다 어느 모드의 회차에 나누는지(한 번만 설정). 줄이 없으면 코드 기본값.';

alter table public.finance_cost_shares enable row level security;
revoke all on public.finance_cost_shares from anon, authenticated;
grant select, insert, update, delete on public.finance_cost_shares to service_role;
