-- 파티룸 공유 캘린더(2026-11-29 대표님).
--
-- 무엇인가
--   파티룸 사장님과 "그 시간에 파티룸을 쓴다" 만 나눠 보는 캘린더. 손님 이름 · 인원은 받지 않는다.
--   우리 쪽은 관리자 화면(「예약 › 파티룸 캘린더」), 사장님 쪽은 비밀 링크 + 문자 인증번호(/partyroom/<링크>).
--   한쪽이 등록 · 변경 · 삭제하면 상대 쪽에 문자가 간다(받는 범위 · 안 받는 시간은 번호마다 고른다).
--
-- 무엇이 생기나
--   partyroom_rooms          파티룸. 사장님 링크 · 캘린더 구독 주소의 열쇠를 갖는다(여러 곳을 둘 수 있다)
--   partyroom_contacts       문자 받는 번호(우리 쪽 · 사장님 쪽). 번호는 암호화. 사장님 번호는 인증번호를 받는 기준이다
--   partyroom_contacts_send_view  서버 전용 — 문자를 보낼 때만 번호를 복호화해 읽는다
--   partyroom_sessions       사장님 휴대폰의 로그인(인증번호를 맞힌 기기). 90일
--   partyroom_events         일정. 가예약(점선) / 확정(실선), 세팅 · 이용 · 애프터파티 · 정리 구간
--   partyroom_event_logs     변경 기록(누가 · 언제 · 전 / 후). 양쪽이 같이 본다
--   partyroom_outbox         보낼 문자 · 보낸 문자. 안 받는 시간에 생긴 알림은 여기 모였다가 그 시간이 끝나면 나간다
--   함수(전부 서버 전용 — service_role 만 부른다)
--     partyroom_save_contact   번호 등록 · 수정(암호화해야 해서 함수로). 번호가 바뀌면 그 번호의 로그인을 끊는다
--     partyroom_find_contact   사장님이 적은 번호가 등록된 번호인지(해시로 비교 — 평문을 저장하지 않는다)
--
-- 정한 것(2026-11-29 대표님) — 자세한 배경은 src/lib/partyroom/rules.ts 머리 주석
--   · 우리 일정: 세팅 1시간 + 이용 3시간(+애프터파티) + 정리 1시간 반. 사장님 일정: 이용 시간 + 준비 · 청소(선택, 기본 0)
--   · 준비 · 세팅 · 청소끼리는 겹쳐도 된다. 이용 시간이 남의 어떤 구간과 겹치면 확정은 막고 가예약은 경고
--     — 판정은 서버 액션(rules.ts)이 한다. 동시에 두 사람이 같은 시간을 넣는 경쟁은 막지 않는다(둘이 쓰는 캘린더라 드묾)
--   · 가예약의 입금 기한은 보여주기만 하고 저절로 풀지 않는다. 기한 당일 등록한 쪽에 한 번 문자를 보낸다
--
-- 보안
--   · RLS 를 켜고 정책을 두지 않는다 = anon · authenticated 는 닿지 못한다. 서버(service_role)만 읽고 쓴다.
--   · 번호는 encrypt_pii() 로만 넣고, 찾을 때는 hash_phone() 으로 비교한다. 화면에는 끝 4자리만.
--   · 사장님 로그인 열쇠는 해시(sha256)만 저장한다 — 쿠키를 훔쳐도 DB 만 봐서는 만들 수 없다.
--   · 링크 · 구독 주소 열쇠는 평문으로 둔다: 관리자가 다시 복사해야 하고, 링크만으로는 인증번호 없이 아무것도 못 본다.
--     구독 주소(시간만 담김)는 그 자체가 열쇠라 켜고 끌 수 있고 언제든 새로 만들 수 있다.
--
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다. encrypt_pii · decrypt_pii · hash_phone 이 이미 있어야 한다(초기 스키마).
--
-- 되돌리기:
--   drop function if exists public.partyroom_find_contact(uuid, text, text);
--   drop function if exists public.partyroom_save_contact(uuid, uuid, text, text, text, text, smallint, smallint);
--   drop view if exists public.partyroom_contacts_send_view;
--   drop table if exists public.partyroom_outbox, public.partyroom_event_logs, public.partyroom_events,
--     public.partyroom_sessions, public.partyroom_contacts, public.partyroom_rooms;

-- ── 1. 파티룸 ───────────────────────────────────────────────────────
create table if not exists public.partyroom_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  -- 사장님 쪽을 부르는 이름(캘린더 · 문자에 나온다). 예: '뮤트스페이스'
  owner_label text not null default '파티룸' check (char_length(owner_label) between 1 and 20),
  -- /partyroom/<owner_link_token>. null 이면 사장님 링크가 꺼져 있다
  owner_link_token text unique check (owner_link_token is null or owner_link_token ~ '^[A-Za-z0-9_-]{20,64}$'),
  -- 휴대폰 캘린더 구독 주소. null 이면 꺼짐. 쪽마다 따로 켠다
  us_ics_token text unique check (us_ics_token is null or us_ics_token ~ '^[A-Za-z0-9_-]{20,64}$'),
  owner_ics_token text unique check (owner_ics_token is null or owner_ics_token ~ '^[A-Za-z0-9_-]{20,64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.partyroom_rooms is '파티룸 공유 캘린더의 파티룸. 서버만 읽는다.';

-- ── 2. 문자 받는 번호 ───────────────────────────────────────────────
create table if not exists public.partyroom_contacts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.partyroom_rooms(id) on delete cascade,
  side text not null check (side in ('us', 'owner')),
  -- 누구 번호인지(화면에만 쓴다). 예: '대표님', '사장님', '매니저님'
  label text not null check (char_length(label) between 1 and 20),
  phone_enc bytea not null,
  phone_hash text not null,
  phone_last4 text not null check (phone_last4 ~ '^[0-9]{4}$'),
  -- 받는 범위: all = 가예약부터 전부, confirmed = 확정된 것만. none = 문자 안 받음
  notify_scope text not null default 'all' check (notify_scope in ('all', 'confirmed', 'none')),
  -- 사장님이 처음 들어와 범위를 고른 시각. null 이면 첫 화면에서 고르게 한다(그전에는 all 로 보낸다)
  scope_chosen_at timestamptz,
  -- 안 받는 시간(한국 시각, 0시부터 분). 둘 다 null 이면 24시간 받는다. 22:00 → 08:00 처럼 자정을 넘겨도 된다
  quiet_start smallint check (quiet_start between 0 and 1439),
  quiet_end smallint check (quiet_end between 0 and 1439),
  -- 인증번호(사장님 쪽만 쓴다). 코드는 해시만, 보낸 횟수는 1시간 창으로 센다
  otp_hash text,
  otp_expires_at timestamptz,
  otp_sent_at timestamptz,
  otp_window_start timestamptz,
  otp_window_count integer not null default 0 check (otp_window_count between 0 and 1000),
  verify_fails integer not null default 0 check (verify_fails between 0 and 1000),
  verify_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partyroom_contacts_quiet_pair check ((quiet_start is null) = (quiet_end is null)),
  constraint partyroom_contacts_quiet_span check (quiet_start is null or quiet_start <> quiet_end),
  constraint partyroom_contacts_unique_phone unique (room_id, phone_hash)
);
create index if not exists partyroom_contacts_room_idx on public.partyroom_contacts (room_id, side);
comment on table public.partyroom_contacts is '파티룸 캘린더 문자 받는 번호. 번호는 암호화, 화면에는 끝 4자리만. 서버만 읽는다.';

-- 문자를 보낼 때만 쓰는 서버 전용 뷰.
create or replace view public.partyroom_contacts_send_view as
select id, room_id, side, label, public.decrypt_pii(phone_enc) as phone
from public.partyroom_contacts;

-- ── 3. 사장님 로그인(인증번호를 맞힌 기기) ──────────────────────────
create table if not exists public.partyroom_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  contact_id uuid not null references public.partyroom_contacts(id) on delete cascade,
  room_id uuid not null references public.partyroom_rooms(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists partyroom_sessions_contact_idx on public.partyroom_sessions (contact_id);

-- ── 4. 일정 ─────────────────────────────────────────────────────────
create table if not exists public.partyroom_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.partyroom_rooms(id) on delete cascade,
  -- 누가 쓰는 시간인가: us = 우주이스케이프, owner = 파티룸(사장님 손님)
  side text not null check (side in ('us', 'owner')),
  -- tentative = 가예약(점선, 예약금 전), confirmed = 확정(실선)
  status text not null check (status in ('tentative', 'confirmed')),
  -- 손님(단체)이 실제로 쓰는 시간. 애프터파티는 따로 센다
  use_start timestamptz not null,
  use_end timestamptz not null,
  afterparty_minutes integer not null default 0 check (afterparty_minutes between 0 and 600 and afterparty_minutes % 30 = 0),
  -- 앞 준비(세팅) · 뒤 정리(청소). 우리 일정은 기본 60 · 90, 사장님 일정은 기본 0
  prep_minutes integer not null default 0 check (prep_minutes between 0 and 600 and prep_minutes % 30 = 0),
  cleanup_minutes integer not null default 0 check (cleanup_minutes between 0 and 600 and cleanup_minutes % 30 = 0),
  -- 가예약의 입금 기한(한국 날짜). 확정이면 비운다
  deposit_due date,
  -- 서로 보는 메모 / 우리끼리 메모(우리 일정에만 — 사장님 화면 · 문자 · 구독 주소에 절대 내려가지 않는다)
  shared_memo text check (shared_memo is null or char_length(shared_memo) <= 200),
  internal_memo text check (internal_memo is null or char_length(internal_memo) <= 500),
  created_by text not null check (char_length(created_by) between 1 and 40),
  updated_by text not null check (char_length(updated_by) between 1 and 40),
  -- 삭제해도 줄은 남긴다(변경 기록 · "그때 비어 있었나" 를 되짚으려고). 화면은 deleted_at is null 만 본다
  deleted_at timestamptz,
  -- 입금 기한 당일 알림을 보낸 시각(한 번만)
  due_reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partyroom_events_use_order check (use_end > use_start),
  constraint partyroom_events_use_max check (use_end - use_start <= interval '24 hours'),
  constraint partyroom_events_half_hour check (
    extract(epoch from use_start)::bigint % 1800 = 0 and extract(epoch from use_end)::bigint % 1800 = 0
  ),
  constraint partyroom_events_due_only_tentative check (status = 'tentative' or deposit_due is null),
  constraint partyroom_events_internal_only_us check (side = 'us' or internal_memo is null)
);
create index if not exists partyroom_events_room_time_idx on public.partyroom_events (room_id, use_start) where deleted_at is null;
create index if not exists partyroom_events_due_idx on public.partyroom_events (deposit_due)
  where deleted_at is null and status = 'tentative' and due_reminded_at is null;
comment on table public.partyroom_events is '파티룸 캘린더 일정. 손님 정보는 없다. 서버만 읽는다.';

-- ── 5. 변경 기록 ────────────────────────────────────────────────────
create table if not exists public.partyroom_event_logs (
  id bigint generated always as identity primary key,
  event_id uuid not null references public.partyroom_events(id) on delete cascade,
  room_id uuid not null references public.partyroom_rooms(id) on delete cascade,
  actor_side text not null check (actor_side in ('us', 'owner')),
  actor_label text not null check (char_length(actor_label) between 1 and 40),
  action text not null check (action in ('created', 'updated', 'confirmed', 'tentative', 'deleted')),
  -- 바뀌기 전 / 후의 일정 값. 우리끼리 메모도 들어 있어서, 사장님 화면에 줄 때는 서버가 그 칸을 뺀다
  before jsonb check (before is null or jsonb_typeof(before) = 'object'),
  after jsonb check (after is null or jsonb_typeof(after) = 'object'),
  created_at timestamptz not null default now()
);
create index if not exists partyroom_event_logs_event_idx on public.partyroom_event_logs (event_id, created_at desc);

-- ── 6. 문자 보낼 것 · 보낸 것 ────────────────────────────────────────
create table if not exists public.partyroom_outbox (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.partyroom_rooms(id) on delete cascade,
  contact_id uuid not null references public.partyroom_contacts(id) on delete cascade,
  kind text not null check (kind in ('event', 'due', 'otp')),
  body text not null check (char_length(body) between 1 and 2000),
  -- 이 시각부터 보낸다(안 받는 시간이면 그 시간이 끝나는 시각)
  send_after timestamptz not null default now(),
  sent_at timestamptz,
  -- 결과 한 줄(발송 완료 · 테스트 환경 미발송 · 오류 글). 개인정보는 넣지 않는다
  result text check (result is null or char_length(result) <= 300),
  attempts integer not null default 0 check (attempts between 0 and 100),
  created_at timestamptz not null default now()
);
create index if not exists partyroom_outbox_pending_idx on public.partyroom_outbox (send_after) where sent_at is null;
create index if not exists partyroom_outbox_room_idx on public.partyroom_outbox (room_id, created_at desc);

-- ── 7. 권한 ─────────────────────────────────────────────────────────
alter table public.partyroom_rooms enable row level security;
alter table public.partyroom_contacts enable row level security;
alter table public.partyroom_sessions enable row level security;
alter table public.partyroom_events enable row level security;
alter table public.partyroom_event_logs enable row level security;
alter table public.partyroom_outbox enable row level security;

revoke all on public.partyroom_rooms, public.partyroom_contacts, public.partyroom_sessions,
  public.partyroom_events, public.partyroom_event_logs, public.partyroom_outbox,
  public.partyroom_contacts_send_view
  from anon, authenticated;

grant select, insert, update, delete on public.partyroom_rooms to service_role;
grant select, delete on public.partyroom_contacts to service_role;
-- 번호(암호화 칸)는 함수만 쓴다. 나머지 칸은 서버가 바로 고친다(범위 · 안 받는 시간 · 인증번호 기록)
grant update (label, notify_scope, scope_chosen_at, quiet_start, quiet_end, otp_hash, otp_expires_at, otp_sent_at,
  otp_window_start, otp_window_count, verify_fails, verify_locked_until, updated_at)
  on public.partyroom_contacts to service_role;
grant select on public.partyroom_contacts_send_view to service_role;
grant select, insert, update, delete on public.partyroom_sessions to service_role;
grant select, insert, update on public.partyroom_events to service_role;
grant select, insert on public.partyroom_event_logs to service_role;
grant select, insert, update on public.partyroom_outbox to service_role;

-- ── 8. 함수 ─────────────────────────────────────────────────────────

-- 번호 등록 · 수정. p_id 가 null 이면 새로 넣는다. p_phone 이 null 이면 번호는 그대로 두고 나머지만 고친다.
-- 번호가 바뀌면 그 번호로 로그인한 기기를 전부 끊는다(인증 기준이 바뀌었으니까).
create or replace function public.partyroom_save_contact(
  p_id uuid,
  p_room uuid,
  p_side text,
  p_label text,
  p_phone text,
  p_scope text,
  p_quiet_start smallint,
  p_quiet_end smallint
) returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid := p_id;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_label text := trim(coalesce(p_label, ''));
begin
  if p_side not in ('us', 'owner') then raise exception '쪽 값이 올바르지 않아요.'; end if;
  if char_length(v_label) not between 1 and 20 then raise exception '이름은 1~20자로 적어주세요.'; end if;
  if p_scope not in ('all', 'confirmed', 'none') then raise exception '받는 범위가 올바르지 않아요.'; end if;
  if p_phone is not null and v_phone !~ '^01[016789][0-9]{7,8}$' then
    raise exception '휴대폰 번호를 확인해주세요.';
  end if;

  if v_id is null then
    if p_phone is null then raise exception '휴대폰 번호를 적어주세요.'; end if;
    insert into public.partyroom_contacts (room_id, side, label, phone_enc, phone_hash, phone_last4, notify_scope, quiet_start, quiet_end)
    values (p_room, p_side, v_label, public.encrypt_pii(v_phone), public.hash_phone(v_phone), right(v_phone, 4),
            p_scope, p_quiet_start, p_quiet_end)
    returning id into v_id;
    return v_id;
  end if;

  update public.partyroom_contacts
     set label = v_label,
         notify_scope = p_scope,
         quiet_start = p_quiet_start,
         quiet_end = p_quiet_end,
         updated_at = now()
   where id = v_id and room_id = p_room and side = p_side;
  if not found then raise exception '번호를 찾을 수 없어요.'; end if;

  if p_phone is not null then
    update public.partyroom_contacts
       set phone_enc = public.encrypt_pii(v_phone),
           phone_hash = public.hash_phone(v_phone),
           phone_last4 = right(v_phone, 4),
           otp_hash = null, otp_expires_at = null, verify_fails = 0, verify_locked_until = null
     where id = v_id and phone_hash is distinct from public.hash_phone(v_phone);
    if found then
      delete from public.partyroom_sessions where contact_id = v_id;
    end if;
  end if;
  return v_id;
exception
  when unique_violation then
    raise exception '이미 등록된 번호예요.';
end;
$$;

-- 사장님이 적은 번호가 이 파티룸 · 이 쪽에 등록된 번호인지. 맞으면 id, 아니면 null.
create or replace function public.partyroom_find_contact(p_room uuid, p_side text, p_phone text)
returns uuid
language sql
security definer
set search_path = public, extensions
stable
as $$
  select id from public.partyroom_contacts
   where room_id = p_room and side = p_side
     and phone_hash = public.hash_phone(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'))
   limit 1;
$$;

revoke all on function public.partyroom_save_contact(uuid, uuid, text, text, text, text, smallint, smallint) from public, anon, authenticated;
revoke all on function public.partyroom_find_contact(uuid, text, text) from public, anon, authenticated;
grant execute on function public.partyroom_save_contact(uuid, uuid, text, text, text, text, smallint, smallint) to service_role;
grant execute on function public.partyroom_find_contact(uuid, text, text) to service_role;
