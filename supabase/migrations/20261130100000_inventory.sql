-- 재고 현황(2026-11-30 대표님).
--
-- 무엇인가
--   빡빡하지 않게 — 살 때 적고, 행사 뒤 눈대중으로 맞추고, 다음 행사 전에 뭘 사야 하는지 알려 주는 정도의 재고 관리.
--   필요량 = 앞으로 14일 안 확정 단체의 인원 × 1인당 소모량(또는 팀당 · 행사당). 부족하면 홈 할 일과 사무실 체크리스트(재고 줄)에 뜬다.
--
-- 무엇이 생기나
--   inventory_items   품목. 이름 · 단위 · 분류 · 현재 수량(qty) · 소모 기준(use_basis · use_qty) · 주문 묶음(pack_qty) · 최소 보유(min_qty)
--                     · 치명(없으면 행사 불가) · 자주 사는 것 · 메모 · 마지막 실사 시각(counted_at — 없으면 수량을 모르는 것)
--   inventory_moves   기록. purchase 구매(+) · count 실사(= 센 수량) · use 사용(−, 단체에 연결 가능) · adjust 조정(±). 금액은 구매에만.
--                     qty 는 적은 수량, before_qty · after_qty 는 적용 전 · 후의 품목 수량(되짚을 때).
--   기본 품목 21개 — 비어 있을 때만 넣는다. 수량이 null 인 품목은 「실사 전」.
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만(관리자 서버 전용).
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop table if exists public.inventory_moves, public.inventory_items;

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  unit text not null default '개' check (char_length(unit) between 1 and 12),
  category text not null default 'other' check (category in ('drink', 'supply', 'print', 'prize', 'goods', 'other')),
  qty numeric(12,2) not null default 0,
  use_basis text not null default 'none' check (use_basis in ('none', 'per_person', 'per_team', 'per_event')),
  use_qty numeric(12,3) not null default 0 check (use_qty >= 0),
  pack_qty integer check (pack_qty is null or pack_qty > 0),
  min_qty numeric(12,2) not null default 0 check (min_qty >= 0),
  critical boolean not null default false,
  frequent boolean not null default false,
  note text check (note is null or char_length(note) <= 200),
  counted_at timestamptz,
  idx integer not null default 0 check (idx between 0 and 9999),
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists inventory_items_name_key on public.inventory_items (lower(name));
comment on table public.inventory_items is '재고 품목. qty 는 마지막 실사 + 그 뒤 기록의 합(서버 액션이 기록과 함께 고친다). counted_at 이 없으면 수량을 모르는 것.';

create table if not exists public.inventory_moves (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  kind text not null check (kind in ('purchase', 'count', 'use', 'adjust')),
  qty numeric(12,2) not null,
  before_qty numeric(12,2) not null,
  after_qty numeric(12,2) not null,
  price integer check (price is null or (price >= 0 and price <= 100000000)),
  vendor text check (vendor is null or char_length(vendor) <= 40),
  memo text check (memo is null or char_length(memo) <= 200),
  moved_on date not null default (now() at time zone 'Asia/Seoul')::date,
  inquiry_id uuid references public.group_booking_inquiries(id) on delete set null,
  actor text not null default '어드민' check (char_length(actor) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists inventory_moves_item_idx on public.inventory_moves (item_id, created_at desc);
create index if not exists inventory_moves_date_idx on public.inventory_moves (moved_on desc);
comment on table public.inventory_moves is '재고 기록(구매 · 실사 · 사용 · 조정). 사용은 단체에 연결해 행사당 사용량을 모은다. 개인정보 없음.';

alter table public.inventory_items enable row level security;
alter table public.inventory_moves enable row level security;
revoke all on public.inventory_items, public.inventory_moves from anon, authenticated;
grant select, insert, update, delete on public.inventory_items to service_role;
grant select, insert, delete on public.inventory_moves to service_role;

-- 기본 품목 — 비어 있을 때만. 값은 src/lib/inventory.ts DEFAULT_INVENTORY 와 같다(테스트가 이름 · 단위를 대조한다).
insert into public.inventory_items (idx, name, unit, category, use_basis, use_qty, pack_qty, min_qty, critical, frequent, note, qty, counted_at)
select v.idx, v.name, v.unit, v.category, v.use_basis, v.use_qty, v.pack_qty, v.min_qty, v.critical, v.frequent, v.note,
       coalesce(v.qty, 0), case when v.qty is null then null else now() end
from (
  values
    (0, '얼음', '개(3kg)', 'drink', 'per_person', 0.07, 1, 1, true, true, '20명 기준 4kg ≈ 1.3개. 냉동실이 작아 거의 매번 쿠팡 주문(3 · 6 · 9 · 12kg)', null),
    (1, '쿨피스 에이드(코드시크블러썸)', '개(300ml)', 'drink', 'per_team', 0.5, 12, 6, false, true, '2팀당 1개. 12개 단위 주문', null),
    (2, '코드시크블러썸 파우더', '개(100g)', 'drink', 'none', 0, 5, 1, false, false, '5개입. 조금씩 씀', 3),
    (3, '코드시크블러썸 건조 레몬', '봉(200g)', 'drink', 'none', 0, null, 0, false, false, '200g 한 봉으로 오래 씀 — 파악 필요', null),
    (4, '아이스티', '개(2.1L)', 'drink', 'none', 0, null, 0, false, true, '개당 주문. 시간대별 수요가 달라 행사 뒤 사용량을 적어 평균을 낸다', null),
    (5, '커피', '개(1L)', 'drink', 'none', 0, null, 0, false, true, '개당 주문. 행사 뒤 사용량을 적어 평균을 낸다', null),
    (6, '검정 빨대', '개', 'supply', 'per_person', 1.5, 500, 100, false, false, '500개 단위. 지난번 1000개', null),
    (7, '아이스컵 14oz + 평뚜껑 세트', '세트', 'supply', 'per_person', 1.5, 500, 100, false, false, '500세트 단위 — 남은 수 파악 필요', null),
    (8, '컵홀더', '세트', 'supply', 'per_person', 1, 1000, 100, false, false, '1000세트 단위', 750),
    (9, '뽑기판(500개짜리)', '판', 'supply', 'per_person', 0.02, 5, 1, false, false, '20명이면 200회쯤 뽑힘(1인 10회). 5판 단위, 오픈 후 아직 안 갈았음', 5),
    (10, '하리보 골드베렌(코인마켓 4등)', '개', 'prize', 'none', 0, 93, 90, false, true, '1kg 봉 ≈ 93개. 타임당 꽤 나감 — 사용량 적어 평균 내기. 여분통 없음 · 주문 필요', 186),
    (11, '크리스마스 사탕(3종)', '개', 'prize', 'none', 0, null, 0, false, false, '이벤트 한정. 추가 주문 안 할 가능성 큼 — 3종은 추후 나눔', null),
    (12, '다과(트레이더스)', '회분', 'prize', 'none', 0, null, 0, false, false, '한 번에 10~20만 원어치, 두 달 정도 씀. 영수증 금액만 기록', null),
    (13, '비하인드스토리 캐릭터카드', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (14, '맥세이프 그립톡(2위 상품)', '개', 'goods', 'none', 0, null, 0, false, false, '조만간 주문', null),
    (15, '그립톡', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (16, '키캡키링', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (17, '아크릴키링', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (18, '떡메모지', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (19, '랜덤스티커', '개', 'goods', 'none', 0, null, 0, false, false, null, null),
    (20, '테마티켓', '개', 'goods', 'none', 0, null, 0, false, false, null, null)
) as v(idx, name, unit, category, use_basis, use_qty, pack_qty, min_qty, critical, frequent, note, qty)
where not exists (select 1 from public.inventory_items);
