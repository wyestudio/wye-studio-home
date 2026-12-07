-- 보안 점검(2026-12-07) 조치
--
-- 1. 개인정보를 돌려주거나 비용이 나가는 함수를 브라우저(anon 키)에서 직접 부를 수 없게 한다.
--    anon 키는 브라우저 번들에 공개된 값이라, 열어 두면 서버의 시도 제한을 건너뛰고
--    /rest/v1/rpc/... 로 무제한 호출할 수 있다(테스트 DB 에서 조회 300회가 3초에 통과했다).
--    이제 서버가 service_role 로만 부르고, 부르기 전에 아래 시도 제한을 거친다.
-- 2. 시도 제한 기록을 DB 에 둔다 ← 서버 메모리에 두면 Vercel 인스턴스마다 따로 세어 제한이 새고,
--    재배포 때마다 초기화된다.
-- 3. 이벤트 트리거 전용 함수 rls_auto_enable 을 API 에서 부를 수 없게 하고,
--    search_path 가 비어 있던 함수 6개에 고정값을 준다.
--
-- 되돌리기: 맨 아래 「되돌리기」 블록.

-- ── 1. 시도 제한 ──────────────────────────────────────────────────────
create table if not exists public.rate_limit_hits (
  id bigint generated always as identity primary key,
  bucket text not null check (char_length(bucket) between 1 and 40),
  -- 원문 IP·전화번호를 두지 않는다. 서버가 만든 해시만 받는다.
  subject text not null check (char_length(subject) between 1 and 80),
  hit_at timestamptz not null default now()
);
create index if not exists rate_limit_hits_lookup_idx on public.rate_limit_hits (bucket, subject, hit_at);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;
comment on table public.rate_limit_hits is
  '공개 진입점(조회·취소·신청·로그인)의 시도 기록. 서버만 쓴다. 하루 지난 기록은 rate_limit_take 가 지운다.';

-- p_window 안에 p_max 번 이상 기록이 있으면 false(막음). 아니면 한 번 기록하고 true.
-- 같은 (bucket, subject) 를 동시에 쳐도 넘치지 않게 트랜잭션 잠금을 건다.
create or replace function public.rate_limit_take(p_bucket text, p_subject text, p_max integer, p_window interval)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_bucket || '|' || p_subject, 0));
  select count(*) into v_count from public.rate_limit_hits
   where bucket = p_bucket and subject = p_subject and hit_at > now() - p_window;
  if v_count >= p_max then
    return false;
  end if;
  insert into public.rate_limit_hits (bucket, subject) values (p_bucket, p_subject);
  -- 표가 끝없이 자라지 않게 가끔(약 1%) 하루 지난 기록을 지운다.
  if random() < 0.01 then
    delete from public.rate_limit_hits where hit_at < now() - interval '1 day';
  end if;
  return true;
end;
$$;

-- 로그인 성공처럼 "기록을 지워 줘야 하는" 경우.
create or replace function public.rate_limit_clear(p_bucket text, p_subject text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.rate_limit_hits where bucket = p_bucket and subject = p_subject;
$$;

-- 기록하지 않고 세기만 한다(로그인처럼 "틀렸을 때만" 기록하는 곳).
create or replace function public.rate_limit_count(p_bucket text, p_subject text, p_window interval)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from public.rate_limit_hits
   where bucket = p_bucket and subject = p_subject and hit_at > now() - p_window;
$$;

revoke all on function public.rate_limit_count(text, text, interval) from public, anon, authenticated;
grant execute on function public.rate_limit_count(text, text, interval) to service_role;
revoke all on function public.rate_limit_take(text, text, integer, interval) from public, anon, authenticated;
revoke all on function public.rate_limit_clear(text, text) from public, anon, authenticated;
grant execute on function public.rate_limit_take(text, text, integer, interval) to service_role;
grant execute on function public.rate_limit_clear(text, text) to service_role;

-- ── 2. 공개 RPC 잠그기 — 서버(service_role)만 부른다 ──────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.lookup_application_v4(text, text)',
    'public.cancel_application(text, text, text, text, text)',
    'public.check_active_applications_v2(text[], uuid)',
    'public.preview_coupon(text, uuid, integer, integer, text)',
    'public.preview_coupons(text[], uuid, integer, integer, text)',
    'public.submit_application_v3(uuid, text, boolean, boolean, jsonb, text, boolean, boolean, uuid, text[])',
    'public.submit_group_booking_inquiry(integer, text, text, date, text, text, text, jsonb)',
    'public.submit_group_booking_inquiry_v2(integer, text, text, text, date, text, jsonb, integer, integer, text, text, text, text, text, text, text, jsonb)',
    'public.submit_review_payback_application(text, text, text, text, text, text, text, text, jsonb)',
    'public.submit_sponsorship_dating_application(text, integer, text, text, text, text, text, integer, integer, text, text, text, jsonb)',
    'public.submit_sponsorship_group_application(text, integer, text, text, text, text, text, integer, integer, text, integer, text, text, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 이벤트 트리거 전용 — API 로 부를 이유가 없다.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- ── 3. search_path 고정 ──────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('set_cancelled_at', 'active_promotion', 'promotion_unit_price',
                         'resolve_promotion_price', 'xmas_game_round_spec', 'xmas_game_make_deck')
       and p.proconfig is null
  loop
    execute format('alter function %s set search_path = public, extensions', r.sig);
  end loop;
end $$;

-- ── 되돌리기 ─────────────────────────────────────────────────────────
-- 위 배열의 각 함수에: grant execute on function <sig> to anon, authenticated;
-- grant execute on function public.rls_auto_enable() to public;
-- drop function public.rate_limit_take(text, text, integer, interval);
-- drop function public.rate_limit_clear(text, text);
-- drop function public.rate_limit_count(text, text, interval);
-- drop table public.rate_limit_hits;
