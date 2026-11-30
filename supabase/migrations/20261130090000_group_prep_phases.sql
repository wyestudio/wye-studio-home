-- 단체 준비 체크리스트 — 세 묶음 · 담당자 목록 · 기한(2026-11-30 대표님).
--
-- 무엇이 달라지나
--   · 체크리스트 양식 · 항목에 **묶음**(phase)이 생긴다: office(사무실 사전 준비) · venue(파티룸 현장 세팅) · after(행사 후 정리).
--     기존 줄은 전부 office 다.
--   · 양식 항목마다 **기한 규칙**(due_kind + due_offset): days_before(행사 n일 전 18:00) · before_start(시작 n분 전) · after_end(종료 n분 뒤).
--     단체의 체크리스트를 만들 때 그 단체의 일시로 실제 시각(items.due_at)을 계산해 넣고, 일정이 바뀌면 안 끝난 줄만 다시 계산한다(코드).
--     기한이 지난 미완료 줄은 홈 「오늘 할 일」 에 올라간다. 알림 문자는 없다.
--   · **스태프 목록**(staff_members) — 담당자를 목록에서 고른다. 기본 NOIS · MAKE · TING. 「단체 도구 › 스태프」 에서 고친다.
--     담당자 칸(owner)은 그대로 글자다 — 스태프 이름을 넣는다(스태프를 지워도 옛 체크리스트가 깨지지 않게 FK 를 두지 않는다).
--   · 기본 양식을 대표님 목록(사무실 15 · 파티룸 23 · 정리 11)으로 바꾼다 — **개편 전 기본 7줄 그대로일 때만**. 운영자가 고친 양식은 건드리지 않는다.
--   · 이미 만들어진 단체의 항목에는 기한을 D-1 18:00(사무실 기본 규칙)으로 채운다 — 행사 날짜가 있는 단체만.
--
-- 보안: staff_members 도 RLS 켬 · 정책 없음 · service_role 만.
--
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다(코드가 phase · due_at · staff_members 를 읽는다).
--
-- 되돌리기:
--   drop table if exists public.staff_members;
--   alter table public.group_checklist_items drop column if exists phase, drop column if exists due_kind,
--     drop column if exists due_offset, drop column if exists due_at;
--   alter table public.group_checklist_templates drop column if exists phase, drop column if exists due_kind, drop column if exists due_offset;
--   (양식 줄은 「체크리스트 양식」 화면에서 다시 고른다)

-- ── 1. 스태프 목록 ──────────────────────────────────────────────
create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 20),
  idx integer not null default 0 check (idx between 0 and 999),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists staff_members_name_key on public.staff_members (lower(name));
comment on table public.staff_members is '스태프 목록(담당자 고르기 · 대본 진행자 · 리포트 머리글). 공유 비밀번호 관리자라 로그인 계정과는 무관하다.';

alter table public.staff_members enable row level security;
revoke all on public.staff_members from anon, authenticated;
grant select, insert, update, delete on public.staff_members to service_role;

insert into public.staff_members (name, idx)
select v.name, v.idx
from (values ('NOIS', 0), ('MAKE', 1), ('TING', 2)) as v(name, idx)
where not exists (select 1 from public.staff_members);

-- ── 2. 양식 · 항목에 묶음 · 기한 ────────────────────────────────
alter table public.group_checklist_templates
  add column if not exists phase text not null default 'office',
  add column if not exists due_kind text not null default 'days_before',
  add column if not exists due_offset integer not null default 1;
alter table public.group_checklist_templates drop constraint if exists group_checklist_templates_phase_check;
alter table public.group_checklist_templates add constraint group_checklist_templates_phase_check check (phase in ('office', 'venue', 'after'));
alter table public.group_checklist_templates drop constraint if exists group_checklist_templates_due_kind_check;
alter table public.group_checklist_templates add constraint group_checklist_templates_due_kind_check check (due_kind in ('days_before', 'before_start', 'after_end'));
alter table public.group_checklist_templates drop constraint if exists group_checklist_templates_due_offset_check;
alter table public.group_checklist_templates add constraint group_checklist_templates_due_offset_check check (due_offset between 0 and 1440);

alter table public.group_checklist_items
  add column if not exists phase text not null default 'office',
  add column if not exists due_kind text,
  add column if not exists due_offset integer,
  add column if not exists due_at timestamptz;
alter table public.group_checklist_items drop constraint if exists group_checklist_items_phase_check;
alter table public.group_checklist_items add constraint group_checklist_items_phase_check check (phase in ('office', 'venue', 'after'));
alter table public.group_checklist_items drop constraint if exists group_checklist_items_due_kind_check;
alter table public.group_checklist_items add constraint group_checklist_items_due_kind_check
  check (due_kind is null or due_kind in ('days_before', 'before_start', 'after_end'));
alter table public.group_checklist_items drop constraint if exists group_checklist_items_due_offset_check;
alter table public.group_checklist_items add constraint group_checklist_items_due_offset_check check (due_offset is null or due_offset between 0 and 1440);
-- 홈이 「기한 지난 미완료」 를 자주 센다.
create index if not exists group_checklist_items_due_idx on public.group_checklist_items (due_at) where done_at is null;

comment on column public.group_checklist_items.phase is '묶음 — office 사무실 사전 준비 · venue 파티룸 현장 세팅 · after 행사 후 정리';
comment on column public.group_checklist_items.due_at is '기한(실제 시각). 양식의 규칙(due_kind · due_offset)과 단체 일시로 계산. 일정이 바뀌면 안 끝난 줄만 다시 계산한다';

-- 이미 만들어진 단체의 항목 — 사무실 기본 규칙(D-1 18:00)으로 기한을 채운다. 행사 날짜가 없는 단체는 비워 둔다.
update public.group_checklist_items i
   set due_kind = 'days_before', due_offset = 1,
       due_at = ((g.event_date - 1)::text || ' 18:00')::timestamp at time zone 'Asia/Seoul'
  from public.group_booking_inquiries g
 where g.id = i.inquiry_id
   and g.event_date is not null
   and i.due_at is null;

-- ── 3. 기본 양식 바꾸기 — 개편 전 기본 7줄 그대로(또는 비어 있음)일 때만 ─────
do $$
declare
  legacy constant text[] := array[
    '오프닝 PPT 모임명 · 환영 문구', '레크리에이션 구성', '다과 · 음료 준비', '팀 편성 확정', '미니게임 편성', '명찰 출력', '플레이 리포트 틀 만들기'
  ];
  n integer;
  untouched boolean;
begin
  select count(*) into n from public.group_checklist_templates;
  untouched := (n = 0) or (
    n = 7
    and not exists (select 1 from public.group_checklist_templates where owner is not null or not (label = any(legacy)))
  );
  if not untouched then
    raise notice '체크리스트 양식이 고쳐져 있어 기본 양식을 바꾸지 않는다(% 줄).', n;
    return;
  end if;
  delete from public.group_checklist_templates;
  insert into public.group_checklist_templates (phase, idx, label, due_kind, due_offset)
  values
    ('office', 0, '모임별 A3 · A4 출력', 'days_before', 1),
    ('office', 1, '오프닝 PPT', 'days_before', 1),
    ('office', 2, '레크 구성', 'days_before', 1),
    ('office', 3, '미니게임 편성', 'days_before', 1),
    ('office', 4, '팀 편성 방식 확정', 'days_before', 1),
    ('office', 5, '명찰 출력', 'days_before', 1),
    ('office', 6, '출력물 컷팅', 'days_before', 1),
    ('office', 7, '컵홀더 그림 그리기', 'days_before', 1),
    ('office', 8, '대본 짜기', 'days_before', 1),
    ('office', 9, '재고 현황 파악', 'days_before', 3),
    ('office', 10, '재고 파악 후 필요한 것 주문', 'days_before', 3),
    ('office', 11, '태블릿 대여', 'days_before', 1),
    ('office', 12, '준비물 챙기기', 'days_before', 1),
    ('office', 13, '스탑앤고 · 빙고 부족하면 출력하기', 'days_before', 1),
    ('office', 14, '태블릿 충전', 'days_before', 1),
    ('venue', 100, '테이블 배치', 'before_start', 0),
    ('venue', 101, '핸드워시 세팅', 'before_start', 0),
    ('venue', 102, '상자 물품 구성 채우기(지문 · 부기보드 · 게임패드)', 'before_start', 0),
    ('venue', 103, '레크리에이션 준비 물품 배치', 'before_start', 0),
    ('venue', 104, '방탈출 세트 점검', 'before_start', 0),
    ('venue', 105, '게임패드 충전', 'before_start', 0),
    ('venue', 106, '조명 충전', 'before_start', 0),
    ('venue', 107, '조명 배치', 'before_start', 0),
    ('venue', 108, '마이크 3종 충전', 'before_start', 0),
    ('venue', 109, '음향 연결', 'before_start', 0),
    ('venue', 110, '스크린 화면 켜고 화면 연결', 'before_start', 0),
    ('venue', 111, '노트북 화면 정리', 'before_start', 0),
    ('venue', 112, '명찰 · 컵홀더 배치', 'before_start', 0),
    ('venue', 113, '다과 세팅', 'before_start', 0),
    ('venue', 114, '빔프 세팅', 'before_start', 0),
    ('venue', 115, '게임패드 기본 세팅', 'before_start', 0),
    ('venue', 116, '보물찾기 세팅', 'before_start', 0),
    ('venue', 117, '테마 비관련 물품 천 덮기', 'before_start', 0),
    ('venue', 118, '음악 · BGM 세팅', 'before_start', 0),
    ('venue', 119, '얼음컵 세팅', 'before_start', 0),
    ('venue', 120, '음료 세팅(커피 · 아이스티 · 에이드 · 비타음료)', 'before_start', 0),
    ('venue', 121, '네온사인 세팅', 'before_start', 0),
    ('venue', 122, '사회자용 준비물품 세팅(보물찾기 · 지문 · 메모지 · 부기보드 등)', 'before_start', 0),
    ('after', 200, '밖에 안내판 들고 오기', 'after_end', 90),
    ('after', 201, '지문집 · 약도 낙서 확인 및 지우기', 'after_end', 90),
    ('after', 202, '방탈출 물품 정리 · 회수(나가실 때 확인 종이도)', 'after_end', 90),
    ('after', 203, '재고 현황 파악', 'after_end', 90),
    ('after', 204, '냉장고 물품 정리', 'after_end', 90),
    ('after', 205, '설거지', 'after_end', 90),
    ('after', 206, '테이블 원위치', 'after_end', 90),
    ('after', 207, '네온사인 정리', 'after_end', 90),
    ('after', 208, '조명 · 마이크 충전', 'after_end', 90),
    ('after', 209, '쓰레기 정리 · 버리기', 'after_end', 90),
    ('after', 210, '스크린 화면 · 조명 · 냉장고 끄기', 'after_end', 90);
end $$;
