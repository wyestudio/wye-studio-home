-- 재무 2단계 — 지출 관리(2026-12-08 대표님).
--
-- 무엇인가
--   지출은 카드 · 통장 내역 파일을 Claude 에게 주면 반영되고, 관리자에서는 확인 · 급한 건 직접 입력만 한다.
--   저장은 **DB 함수 하나(finance_import_expenses)로만** 한다 — 값 검증 · 중복 제거(지문) · 반영 기록 · 감사 기록을 한 번에.
--   손님 이름 · 계좌번호 · 적요 원문은 저장하지 않는다. 건너뛴 거래는 지문만 남긴다.
--
-- 무엇이 생기나
--   finance_expenses          지출 한 건. amount_krw 는 0 이 아닌 값(카드 취소 · 환급은 마이너스로 상쇄).
--                             category 큰 분류 9가지, subcategory 는 소모품(supplies)만 세부 3가지
--                               drink_snack 음료 · 다과(쿠팡) / goods 굿즈 / event_supplies 행사 · 방탈출 용품(다이소)
--                             book_month 다른 달에 잡을 때만 'YYYY-MM'. source statement 내역 / receipt 영수증 / manual 직접 / legacy 예전 자료
--                             source_fingerprint 같은 거래를 두 번 넣지 않는 지문(unique). deleted_at 「지움」 표시(복구 가능)
--   finance_expense_targets   「어느 회차용」 — 비어 있으면 공통. kind session(회차 id) · group(단체 id) · mode(group/party/normal).
--                             여러 줄이면 그 사이에서 균등 분할(회차당 비용 화면이 읽는다)
--   finance_vendor_rules      가맹점별 기억(다음에 같은 가맹점이 나오면 묻지 않기). action expense / skip_personal / not_expense
--   finance_imports           내역을 반영한 기록 — 계좌별 period_to 의 최댓값이 「어디까지 반영됐는지」
--   finance_skipped           건너뛴 거래의 지문. 금액 · 상대 이름 · 적요는 저장하지 않는다
--   finance_fingerprint()     지문 = sha256(계좌|거래 일시 또는 승인번호|금액|가맹점(공백 제거 · 소문자)). 미리보기와 저장이 같은 규칙을 쓴다
--   finance_import_expenses() 내역 한 벌을 반영한다(아래 설명)
--
-- 보안: RLS 켬 · 정책 없음 · service_role 만(관리자 서버 전용). 함수는 public 에서 실행 권한을 뺀다.
-- 개인정보 없음(금액 · 가맹점 · 분류 · 메모만). 메모에 이름 · 연락처를 적지 않는다.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다.
--
-- 되돌리기:
--   drop function if exists public.finance_import_expenses(text, date, date, jsonb, jsonb, text);
--   drop function if exists public.finance_fingerprint(text, text, integer, text);
--   drop table if exists public.finance_expense_targets;
--   drop table if exists public.finance_expenses;
--   drop table if exists public.finance_vendor_rules;
--   drop table if exists public.finance_imports;
--   drop table if exists public.finance_skipped;

create table if not exists public.finance_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  book_month text check (book_month is null or book_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount_krw integer not null check (amount_krw <> 0 and amount_krw between -100000000 and 100000000),
  category text not null check (category in ('rent', 'supplies', 'props', 'labor', 'ads', 'subscription', 'fee', 'meal_transport', 'other')),
  subcategory text check (subcategory is null or subcategory in ('drink_snack', 'goods', 'event_supplies')),
  vendor text check (vendor is null or char_length(vendor) <= 80),
  memo text check (memo is null or char_length(memo) <= 200),
  pay_method text not null default 'card' check (pay_method in ('card', 'transfer', 'cash', 'other')),
  source text not null check (source in ('statement', 'receipt', 'manual', 'legacy')),
  source_account text check (source_account is null or source_account in ('kakaobank', 'wooricard', 'other')),
  source_fingerprint text unique,
  vat_deductible boolean not null default true,
  has_receipt boolean not null default false,
  needs_review boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 세부 분류는 소모품에만 있다.
  constraint finance_expenses_subcategory_supplies check (subcategory is null or category = 'supplies'),
  -- 내역에서 들어온 건은 어느 계좌 · 어느 거래인지 반드시 있다(중복 제거의 근거).
  constraint finance_expenses_statement_has_fingerprint check (source <> 'statement' or (source_account is not null and source_fingerprint is not null))
);
create index if not exists finance_expenses_spent_on_idx on public.finance_expenses (spent_on);
comment on table public.finance_expenses is '지출 한 건(재무 2단계). 저장은 서버 액션(직접 입력)과 finance_import_expenses(내역 반영)만 한다. 개인정보 없음.';

create table if not exists public.finance_expense_targets (
  expense_id uuid not null references public.finance_expenses(id) on delete cascade,
  kind text not null check (kind in ('session', 'group', 'mode')),
  ref text not null check (char_length(ref) between 1 and 64),
  primary key (expense_id, kind, ref),
  constraint finance_expense_targets_mode_ref check (kind <> 'mode' or ref in ('group', 'party', 'normal'))
);
create index if not exists finance_expense_targets_ref_idx on public.finance_expense_targets (kind, ref);
comment on table public.finance_expense_targets is '지출의 「어느 회차용」. 줄이 없으면 공통. 여러 줄이면 그 사이에서 균등 분할.';

create table if not exists public.finance_vendor_rules (
  id uuid primary key default gen_random_uuid(),
  vendor_key text not null unique check (char_length(vendor_key) between 1 and 80),
  action text not null check (action in ('expense', 'skip_personal', 'not_expense')),
  category text check (category is null or category in ('rent', 'supplies', 'props', 'labor', 'ads', 'subscription', 'fee', 'meal_transport', 'other')),
  subcategory text check (subcategory is null or subcategory in ('drink_snack', 'goods', 'event_supplies')),
  vat_deductible boolean,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_vendor_rules_expense_has_category check (action <> 'expense' or category is not null)
);
comment on table public.finance_vendor_rules is '가맹점별 기억 — 지출 반영 때 처음 보는 가맹점만 묻기 위한 것. vendor_key = 가맹점 이름을 다듬은 값(공백 제거 · 소문자).';

create table if not exists public.finance_imports (
  id uuid primary key default gen_random_uuid(),
  account text not null check (account in ('kakaobank', 'wooricard', 'other')),
  period_from date not null,
  period_to date not null,
  rows_total integer not null check (rows_total >= 0),
  rows_added integer not null check (rows_added >= 0),
  rows_duplicate integer not null check (rows_duplicate >= 0),
  rows_skipped integer not null check (rows_skipped >= 0),
  created_at timestamptz not null default now(),
  constraint finance_imports_period check (period_from <= period_to)
);
comment on table public.finance_imports is '내역을 반영한 기록. 계좌별 period_to 의 최댓값이 「어디까지 반영됐는지」(지출 관리 화면 · 홈 할 일).';

create table if not exists public.finance_skipped (
  fingerprint text primary key,
  account text not null check (account in ('kakaobank', 'wooricard', 'other')),
  reason text not null check (reason in ('personal', 'not_expense')),
  created_at timestamptz not null default now()
);
comment on table public.finance_skipped is '건너뛴 거래의 지문(개인 거래 · 환불 · 이체). 다음에 다시 묻지 않기 위한 것. 금액 · 이름 · 적요는 저장하지 않는다.';

alter table public.finance_expenses enable row level security;
alter table public.finance_expense_targets enable row level security;
alter table public.finance_vendor_rules enable row level security;
alter table public.finance_imports enable row level security;
alter table public.finance_skipped enable row level security;
revoke all on public.finance_expenses, public.finance_expense_targets, public.finance_vendor_rules, public.finance_imports, public.finance_skipped from anon, authenticated;
grant select, insert, update, delete on public.finance_expenses, public.finance_expense_targets, public.finance_vendor_rules, public.finance_imports, public.finance_skipped to service_role;

-- 지문. 미리보기(「이미 있는 건」 세기)와 저장이 같은 규칙을 써야 숫자가 맞는다.
create or replace function public.finance_fingerprint(p_account text, p_ref text, p_amount_krw integer, p_vendor text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(
    sha256(convert_to(p_account || '|' || trim(p_ref) || '|' || p_amount_krw::text || '|' || lower(regexp_replace(coalesce(p_vendor, ''), '\s+', '', 'g')), 'utf8')),
    'hex'
  );
$$;
revoke all on function public.finance_fingerprint(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.finance_fingerprint(text, text, integer, text) to service_role;

-- 내역 한 벌을 반영한다. 한 트랜잭션이라 중간에 틀린 값이 있으면 아무것도 저장되지 않는다.
--   p_rows    [{ ref, spent_on, amount_krw, vendor, category, subcategory?, memo?, pay_method?, book_month?, vat_deductible?, has_receipt?, needs_review?, targets?: [{kind, ref}] }]
--             ref = 거래 일시(파일에 적힌 그대로) 또는 카드 승인번호 — 같은 날 같은 가게 같은 금액도 가른다
--   p_skipped [{ ref, amount_krw, vendor, reason: personal | not_expense }] — 지문만 남긴다
--   돌려주는 값 { import_id, total, added, duplicate, skipped }
create or replace function public.finance_import_expenses(
  p_account text,
  p_period_from date,
  p_period_to date,
  p_rows jsonb,
  p_skipped jsonb default '[]'::jsonb,
  p_actor text default 'Claude'
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row jsonb;
  v_target jsonb;
  v_fp text;
  v_ref text;
  v_vendor text;
  v_amount integer;
  v_id uuid;
  v_import_id uuid;
  v_n integer := 0;
  v_added integer := 0;
  v_dup integer := 0;
  v_skip integer := 0;
begin
  if p_account is null or p_account not in ('kakaobank', 'wooricard', 'other') then
    raise exception 'account 가 올바르지 않습니다: %', p_account;
  end if;
  if p_period_from is null or p_period_to is null or p_period_from > p_period_to then
    raise exception '기간(period_from ~ period_to)이 올바르지 않습니다';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_typeof(coalesce(p_skipped, '[]'::jsonb)) <> 'array' then
    raise exception 'rows · skipped 는 배열이어야 합니다';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_n := v_n + 1;
    v_ref := nullif(trim(v_row->>'ref'), '');
    v_vendor := nullif(trim(v_row->>'vendor'), '');
    v_amount := (v_row->>'amount_krw')::integer;
    if v_ref is null then
      raise exception '% 번째 줄: ref(거래 일시 또는 승인번호)가 없습니다', v_n;
    end if;
    if v_amount is null then
      raise exception '% 번째 줄: amount_krw 가 없습니다', v_n;
    end if;
    v_fp := public.finance_fingerprint(p_account, v_ref, v_amount, v_vendor);
    if exists (select 1 from public.finance_expenses where source_fingerprint = v_fp)
       or exists (select 1 from public.finance_skipped where fingerprint = v_fp) then
      v_dup := v_dup + 1;
      continue;
    end if;

    insert into public.finance_expenses (
      spent_on, book_month, amount_krw, category, subcategory, vendor, memo, pay_method,
      source, source_account, source_fingerprint, vat_deductible, has_receipt, needs_review
    ) values (
      (v_row->>'spent_on')::date,
      nullif(v_row->>'book_month', ''),
      v_amount,
      coalesce(nullif(v_row->>'category', ''), 'other'),
      nullif(v_row->>'subcategory', ''),
      v_vendor,
      nullif(v_row->>'memo', ''),
      coalesce(nullif(v_row->>'pay_method', ''), case when p_account = 'wooricard' then 'card' else 'transfer' end),
      'statement',
      p_account,
      v_fp,
      coalesce((v_row->>'vat_deductible')::boolean, p_account = 'wooricard'),
      coalesce((v_row->>'has_receipt')::boolean, false),
      coalesce((v_row->>'needs_review')::boolean, false)
    ) returning id into v_id;

    for v_target in select * from jsonb_array_elements(coalesce(v_row->'targets', '[]'::jsonb)) loop
      insert into public.finance_expense_targets (expense_id, kind, ref)
      values (v_id, v_target->>'kind', v_target->>'ref')
      on conflict do nothing;
    end loop;
    v_added := v_added + 1;
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p_skipped, '[]'::jsonb)) loop
    v_ref := nullif(trim(v_row->>'ref'), '');
    v_amount := (v_row->>'amount_krw')::integer;
    if v_ref is null or v_amount is null then
      raise exception '건너뛸 줄에 ref 또는 amount_krw 가 없습니다';
    end if;
    v_fp := public.finance_fingerprint(p_account, v_ref, v_amount, nullif(trim(v_row->>'vendor'), ''));
    insert into public.finance_skipped (fingerprint, account, reason)
    values (v_fp, p_account, coalesce(nullif(v_row->>'reason', ''), 'personal'))
    on conflict do nothing;
    if found then
      v_skip := v_skip + 1;
    end if;
  end loop;

  insert into public.finance_imports (account, period_from, period_to, rows_total, rows_added, rows_duplicate, rows_skipped)
  values (p_account, p_period_from, p_period_to, v_n + jsonb_array_length(coalesce(p_skipped, '[]'::jsonb)), v_added, v_dup, v_skip)
  returning id into v_import_id;

  -- 감사 기록. 요약에 금액을 넣지 않는다(재무 기록은 잠금 안 「기록 보기」 에서만 보인다).
  insert into public.audit_logs (actor_name, action, target_type, target_id, summary, detail)
  values (
    coalesce(nullif(p_actor, ''), 'Claude'),
    'finance.import',
    'finance',
    v_import_id::text,
    format('지출 내역 반영 — 새로 %s건 · 이미 있던 %s건 · 건너뜀 %s건', v_added, v_dup, v_skip),
    jsonb_build_object('account', p_account, 'period_from', p_period_from, 'period_to', p_period_to, 'added', v_added, 'duplicate', v_dup, 'skipped', v_skip)
  );

  return jsonb_build_object('import_id', v_import_id, 'total', v_n, 'added', v_added, 'duplicate', v_dup, 'skipped', v_skip);
end;
$$;
revoke all on function public.finance_import_expenses(text, date, date, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.finance_import_expenses(text, date, date, jsonb, jsonb, text) to service_role;
