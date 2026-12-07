-- 어드민 로그인 강화(보안 점검 2차)
--
-- 1. admin_sessions — 로그인 한 번마다 한 줄. 쿠키에는 이 id 만 서명해 담는다.
--    revoked_at 을 채우면 그 쿠키는 서명이 맞아도 더 이상 통하지 않는다(강제 로그아웃).
-- 2. admin_mfa_devices — 2단계 인증(OTP 앱) 기기. 기기마다 이름을 붙여, 감사로그에
--    "어느 기기로 들어온 사람이" 했는지 남긴다(공유 비밀번호라 사람을 가를 방법이 이것뿐이다).
--    비밀값은 개인정보와 같은 키(encrypt_pii)로 암호화해 둔다.
-- 3. 모든 표와 함수는 서버(service_role)만 쓴다.
--
-- 되돌리기: 맨 아래 블록.

create table if not exists public.admin_mfa_devices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  secret_enc bytea not null,
  last_step bigint not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  disabled_at timestamptz
);
alter table public.admin_mfa_devices enable row level security;
revoke all on public.admin_mfa_devices from anon, authenticated;

create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid references public.admin_mfa_devices(id) on delete set null,
  device_name text,
  ip text,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index if not exists admin_sessions_active_idx on public.admin_sessions (expires_at) where revoked_at is null;
alter table public.admin_sessions enable row level security;
revoke all on public.admin_sessions from anon, authenticated;
-- 이 프로젝트는 새 표에 서버 키 권한을 자동으로 주지 않는다 — 직접 준다.
grant select, insert, update, delete on public.admin_sessions, public.admin_mfa_devices to service_role;

-- 기기 등록: 비밀값을 암호화해 저장한다.
create or replace function public.admin_mfa_add_device(p_name text, p_secret text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
begin
  insert into public.admin_mfa_devices (name, secret_enc)
  values (p_name, public.encrypt_pii(p_secret))
  returning id into v_id;
  return v_id;
end;
$$;

-- 로그인 확인용: 켜져 있는 기기와 복호화한 비밀값.
create or replace function public.admin_mfa_active_devices()
returns table (id uuid, name text, secret text, last_step bigint)
language sql
security definer
set search_path = public, extensions
as $$
  select d.id, d.name, public.decrypt_pii(d.secret_enc), d.last_step
    from public.admin_mfa_devices d
   where d.disabled_at is null;
$$;

-- 같은 코드를 두 번 쓰지 못하게 한다. 지난번보다 뒤의 시간 칸일 때만 true.
create or replace function public.admin_mfa_mark_used(p_device uuid, p_step bigint)
returns boolean
language sql
security definer
set search_path = public
as $$
  with u as (
    update public.admin_mfa_devices
       set last_step = p_step, last_used_at = now()
     where id = p_device and disabled_at is null and last_step < p_step
    returning 1
  )
  select exists (select 1 from u);
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_mfa_add_device(text, text)',
    'public.admin_mfa_active_devices()',
    'public.admin_mfa_mark_used(uuid, bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- ── 되돌리기 ─────────────────────────────────────────────────────────
-- drop function public.admin_mfa_mark_used(uuid, bigint);
-- drop function public.admin_mfa_active_devices();
-- drop function public.admin_mfa_add_device(text, text);
-- drop table public.admin_sessions;
-- drop table public.admin_mfa_devices;
