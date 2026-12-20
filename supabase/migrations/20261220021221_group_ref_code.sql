-- 단체 참조 번호(ref_code) — 단체 하나를 밖에서 가리키는 짧은 번호(영문 소문자 · 숫자 8자리).
-- 첫 쓰임은 방문기(네이버 블로그) 링크의 utm_content = 'blog_' || ref_code (src/lib/groupBlogLink.ts, 2026-12-20 대표님).
--
-- id(uuid) 앞 8자리를 그대로 쓰지 않는 이유: 무작위라 언젠가 겹칠 수 있다. 여기서는 번호를 한 번 뽑아 저장하고
-- 중복 불가(unique)로 막는다. 한 번 정한 번호는 바뀌지 않는다 — 이미 올린 글의 링크가 엉뚱한 단체를 가리키게 된다.
--
-- 이미 있는 단체는 id 앞 8자리로 채운다(운영 33건 · 테스트 모두 서로 달랐다, 2026-12-20 확인).

alter table public.group_booking_inquiries add column if not exists ref_code text;

update public.group_booking_inquiries set ref_code = left(id::text, 8) where ref_code is null;

-- 새 단체에는 쓰이지 않은 번호를 뽑아 넣고, 고치려 하면 원래 번호로 되돌린다.
create or replace function public.group_ref_code_fill()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  c text;
begin
  if tg_op = 'UPDATE' then
    new.ref_code := old.ref_code;
    return new;
  end if;
  loop
    c := left(replace(gen_random_uuid()::text, '-', ''), 8);
    exit when not exists (select 1 from public.group_booking_inquiries where ref_code = c);
  end loop;
  new.ref_code := c;
  return new;
end;
$$;

-- 트리거로만 돈다. 직접 부를 이유가 없다.
revoke all on function public.group_ref_code_fill() from public, anon, authenticated;

drop trigger if exists group_ref_code_fill on public.group_booking_inquiries;
create trigger group_ref_code_fill
  before insert or update of ref_code on public.group_booking_inquiries
  for each row execute function public.group_ref_code_fill();

alter table public.group_booking_inquiries alter column ref_code set not null;
alter table public.group_booking_inquiries add constraint group_booking_inquiries_ref_code_key unique (ref_code);
alter table public.group_booking_inquiries add constraint group_booking_inquiries_ref_code_shape check (ref_code ~ '^[0-9a-f]{8}$');

-- 어드민이 읽는 뷰 끝에 ref_code 를 더한다(나머지는 2026-12-20 운영 정의 그대로).
create or replace view public.admin_group_booking_inquiries_view as
 SELECT id,
    created_at,
    headcount,
    contact_method,
    decrypt_pii(contact_enc) AS contact,
    preferred_date,
    preferred_time,
    group_kind,
    note,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    utm_term,
    referrer,
    landing_path,
    status,
    admin_memo,
    updated_at,
        CASE
            WHEN (organizer_name_enc IS NULL) THEN NULL::text
            ELSE decrypt_pii(organizer_name_enc)
        END AS organizer_name,
    group_name,
    group_kind_note,
    options,
    unit_price,
    estimate_total,
    team_style,
    repeat_player,
    occasion,
    stage,
    event_date,
    event_time,
    event_minutes,
    is_student_group,
    student_count,
    pay_type,
    deposit_amount,
    deposit_paid_at,
    balance_paid_at,
    deposit_returned_at,
    cancelled_at,
    cancel_reason,
    refund_amount,
    display_name,
    welcome_text,
    source,
    messages_copied,
    ref_code
   FROM group_booking_inquiries;
