-- 단체 팀 편성을 최대 8팀까지(2026-12-10 대표님 — 전에는 6팀).
-- admin_save_group_teams 의 팀 수 검사만 6 → 8 로 바꾼다. 나머지는 운영 정의(pg_get_functiondef, md5 8f939e4e99a519dc69e6e308efd47b37)와 한 글자도 다르지 않다.
-- 코드 쪽 한도는 src/lib/groupTeams.ts TEAM_MAX. 진행 화면(파티모드 HTML)의 팀 배정 페이지 · STOP & GO 는 7조까지라 8팀이면 진행 화면 탭이 미리 알린다.
--
-- 팀 번호(idx) 제약도 0~5 에서 0~7 로 넓힌다 — 함수만 바꾸면 7번째 팀부터 group_teams_idx_check 에 막힌다(테스트 DB 에서 확인).
--
-- 되돌리기: 아래 8 을 6 으로, idx 제약을 0~5 로 바꿔 다시 실행한다(코드 TEAM_MAX 도 같이).

alter table public.group_teams drop constraint if exists group_teams_idx_check;
alter table public.group_teams add constraint group_teams_idx_check check (idx between 0 and 7);

CREATE OR REPLACE FUNCTION public.admin_save_group_teams(p_inquiry_id uuid, p_teams jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t jsonb;
  v_idx integer := 0;
  v_team uuid;
  v_name text;
  v_slogan text;
  v_member text;
  v_pos integer;
  v_seen uuid[] := '{}';
  v_pid uuid;
begin
  if not exists (select 1 from public.group_booking_inquiries where id = p_inquiry_id) then
    raise exception '단체를 찾을 수 없습니다.';
  end if;
  -- 같은 단체의 편성을 둘이 동시에 고쳐도 섞이지 않게 줄을 잡는다.
  perform 1 from public.group_booking_inquiries where id = p_inquiry_id for update;

  delete from public.group_teams where inquiry_id = p_inquiry_id;
  if p_teams is null then
    return;
  end if;
  if jsonb_typeof(p_teams) <> 'array' or jsonb_array_length(p_teams) < 1 or jsonb_array_length(p_teams) > 8 then
    raise exception '팀은 1~8팀까지 둘 수 있습니다.';
  end if;

  for t in select * from jsonb_array_elements(p_teams) loop
    v_name := nullif(trim(coalesce(t->>'name', '')), '');
    v_slogan := nullif(trim(coalesce(t->>'slogan', '')), '');
    if v_name is not null and (char_length(v_name) > 16 or v_name ~ '[[:cntrl:]]') then
      raise exception '팀명은 16자까지 쓸 수 있어요.';
    end if;
    if v_slogan is not null and (char_length(v_slogan) > 30 or v_slogan ~ '[[:cntrl:]]') then
      raise exception '팀 구호는 30자까지 쓸 수 있어요.';
    end if;
    insert into public.group_teams (inquiry_id, idx, name, slogan)
    values (p_inquiry_id, v_idx, v_name, v_slogan)
    returning id into v_team;

    v_pos := 0;
    if jsonb_typeof(t->'members') = 'array' then
      for v_member in select jsonb_array_elements_text(t->'members') loop
        if v_member !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception '참가자를 찾을 수 없습니다.';
        end if;
        v_pid := v_member::uuid;
        if v_pid = any (v_seen) then
          raise exception '한 사람이 두 팀에 들어 있습니다.';
        end if;
        -- 그 단체의 참가자만 넣는다.
        if not exists (select 1 from public.group_participants where id = v_pid and inquiry_id = p_inquiry_id) then
          raise exception '참가자를 찾을 수 없습니다. 화면을 새로고침한 뒤 다시 해주세요.';
        end if;
        v_seen := v_seen || v_pid;
        insert into public.group_team_members (participant_id, team_id, pos) values (v_pid, v_team, v_pos);
        v_pos := v_pos + 1;
      end loop;
    end if;
    v_idx := v_idx + 1;
  end loop;
end;
$function$;

comment on function public.admin_save_group_teams(uuid, jsonb) is '단체 팀 편성 전체를 바꿔 넣는다(1~8팀, 2026-12-10 8팀으로 늘림). null 이면 편성을 지운다.';
