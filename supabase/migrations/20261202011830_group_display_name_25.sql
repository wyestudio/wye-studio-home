-- 화면 표시 모임명 한도 24자 → 25자 (2026-12-02 대표님).
--   토스증권 단체가 신청서에 적은 표시 모임명 「AI User Journey Silo 플레이샵」 이 25자라 넣을 수 없었다.
--
-- 바뀌는 것
--   group_booking_inquiries.display_name 의 길이 제약 1~24 → 1~25
--   submit_group_leader_form() 의 표시 모임명 검사 24 → 25 (함수 본문은 20261127055357_group_leader_form.sql 그대로, 그 두 글자만 바꿈)
--
-- ⚠️ 운영에는 코드(leaderSchema.ts 의 DISPLAY_NAME_MAX = 25) 배포 전에 적용한다. 반대 순서면 25자 답이 DB 에서 막힌다.
--
-- 되돌리기(25자 값이 있으면 먼저 줄인다):
--   alter table public.group_booking_inquiries drop constraint group_booking_inquiries_display_name_check;
--   alter table public.group_booking_inquiries add constraint group_booking_inquiries_display_name_check
--     check (display_name is null or char_length(display_name) between 1 and 24);
--   그리고 20261127055357_group_leader_form.sql 의 submit_group_leader_form 을 다시 실행한다.

alter table public.group_booking_inquiries drop constraint if exists group_booking_inquiries_display_name_check;
alter table public.group_booking_inquiries add constraint group_booking_inquiries_display_name_check
  check (display_name is null or char_length(display_name) between 1 and 25);

create or replace function public.submit_group_leader_form(
  p_token text,
  p_answers jsonb,
  p_phone text,
  p_leader_name text,
  p_group_name text,
  p_group_kind text,
  p_group_kind_note text,
  p_display_name text,
  p_welcome_text text,
  p_pending jsonb,
  p_template_version integer,
  p_ip_hash text
) returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_inquiry uuid;
  v_row public.group_leader_responses%rowtype;
  v_has boolean;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_name text := nullif(trim(coalesce(p_leader_name, '')), '');
  v_group text := trim(coalesce(p_group_name, ''));
  v_kind text := nullif(trim(coalesce(p_group_kind, '')), '');
  v_kind_note text := nullif(trim(coalesce(p_group_kind_note, '')), '');
  v_display text := nullif(trim(coalesce(p_display_name, '')), '');
  v_welcome text := nullif(trim(coalesce(p_welcome_text, '')), '');
  v_method text;
  v_contact text;
  v_phone_enc bytea;
begin
  v_inquiry := public.group_form_guard(p_token, 'leader', p_ip_hash);

  select * into v_row from public.group_leader_responses where inquiry_id = v_inquiry for update;
  v_has := found;
  if v_has and v_row.locked then
    raise exception '이미 제출한 신청서예요. 고칠 내용은 수정 요청으로 남겨주세요.';
  end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception '답변을 확인해주세요.';
  end if;
  if char_length(v_group) < 2 or char_length(v_group) > 30 or v_group ~ '[[:cntrl:]]' then
    raise exception '모임 이름은 2~30자로 적어주세요.';
  end if;
  if v_kind is not null and char_length(v_kind) > 20 then
    raise exception '모임 성격을 다시 골라주세요.';
  end if;
  if v_kind_note is not null and char_length(v_kind_note) > 50 then
    raise exception '기타 내용은 50자까지 쓸 수 있어요.';
  end if;
  if v_display is not null and (char_length(v_display) > 25 or v_display ~ '[[:cntrl:]]') then
    raise exception '화면 표시 모임명은 25자까지 쓸 수 있어요.';
  end if;
  if v_welcome is not null and (char_length(v_welcome) > 40 or v_welcome ~ '[[:cntrl:]]') then
    raise exception '환영 문구는 40자까지 쓸 수 있어요.';
  end if;
  if v_name is not null and (char_length(v_name) < 2 or char_length(v_name) > 20 or v_name ~ '[0-9[:cntrl:]]') then
    raise exception '이름은 한글이나 영문으로 입력해주세요.';
  end if;
  if p_pending is not null and jsonb_typeof(p_pending) <> 'array' then
    raise exception '답변을 확인해주세요.';
  end if;

  -- 휴대폰 번호
  if v_phone <> '' then
    if v_phone !~ '^010\d{8}$' then
      raise exception '010으로 시작하는 11자리 번호를 입력해주세요.';
    end if;
    v_phone_enc := public.encrypt_pii(v_phone);
  elsif v_has then
    v_phone_enc := v_row.phone_enc;
  else
    select contact_method, regexp_replace(public.decrypt_pii(contact_enc), '\D', '', 'g')
      into v_method, v_contact
      from public.group_booking_inquiries where id = v_inquiry;
    if v_method in ('phone', 'sms') and v_contact ~ '^010\d{8}$' then
      v_phone_enc := public.encrypt_pii(v_contact);
    else
      raise exception '010으로 시작하는 11자리 번호를 입력해주세요.';
    end if;
  end if;

  if v_has then
    update public.group_leader_responses
       set answers = p_answers,
           phone_enc = v_phone_enc,
           leader_name_enc = case when v_name is null then leader_name_enc else public.encrypt_pii(v_name) end,
           template_version = coalesce(p_template_version, 1),
           pending = coalesce(p_pending, '[]'::jsonb),
           updated_at = now(),
           submit_count = least(1000, submit_count + 1),
           locked = true,
           edit_request = null,
           edit_requested_at = null,
           verify_fails = 0,
           verify_locked_until = null
     where inquiry_id = v_inquiry;
  else
    insert into public.group_leader_responses (inquiry_id, template_version, answers, phone_enc, leader_name_enc, pending)
    values (
      v_inquiry, coalesce(p_template_version, 1), p_answers, v_phone_enc,
      case when v_name is null then null else public.encrypt_pii(v_name) end,
      coalesce(p_pending, '[]'::jsonb)
    );
  end if;

  -- 금액 · 일정과 상관없는 값만 단체 정보에 바로 반영한다.
  update public.group_booking_inquiries
     set group_name = v_group,
         group_kind = coalesce(v_kind, group_kind),
         group_kind_note = case when v_kind is null then group_kind_note else v_kind_note end,
         display_name = coalesce(v_display, display_name),
         welcome_text = v_welcome,
         updated_at = now()
   where id = v_inquiry;

  insert into public.group_booking_history (inquiry_id, kind, summary, actor)
  values (v_inquiry, 'info', case when v_has then '모임장 신청서 수정 제출' else '모임장 신청서 제출' end, '모임장');

  return case when v_has then 'updated' else 'created' end;
end;
$$;

revoke all on function public.submit_group_leader_form(text, jsonb, text, text, text, text, text, text, text, jsonb, integer, text) from public, anon, authenticated;
grant execute on function public.submit_group_leader_form(text, jsonb, text, text, text, text, text, text, text, jsonb, integer, text) to service_role;
