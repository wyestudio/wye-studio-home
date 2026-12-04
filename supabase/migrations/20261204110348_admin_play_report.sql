-- 어드민 「방문 분석」 의 놀이 칸 — 홈 마스코트 · 눈사람 만들기를 몇 명이 몇 번 했나.
-- 기록 이름: mascot_select(눌러서 커서로 고름) · mascot_throw(평소 홈, 끌어서 던짐) ·
--            mascot_drag(크리스마스 홈, 흔들기 · 썰매 옮기기) · snowball_roll(눈덩이를 굴려 봄, 새로 고칠 때까지 한 번) ·
--            snowman_made(아기 눈사람 하나 완성). 마스코트 이름은 meta.sectionLabel(woodju · is · kape).
-- 우리 기기는 admin_visit_overview 와 같은 기준으로 뺀다(internal 기록이 하나라도 있는 브라우저 전부).
create or replace function public.admin_play_report(p_since timestamptz, p_until timestamptz, p_internal boolean default false)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  with staff as (
    select distinct visitor_id from visit_events where internal
  ),
  ev as (
    select e.visitor_id, e.name, e.path, e.meta ->> 'sectionLabel' as who
    from visit_events e
    where e.at >= p_since and e.at < p_until
      and e.kind = 'event'
      and e.name in ('mascot_select', 'mascot_throw', 'mascot_drag', 'snowball_roll', 'snowman_made')
      and (coalesce(p_internal, false) or not exists (select 1 from staff s where s.visitor_id = e.visitor_id))
  )
  select jsonb_build_object(
    'mascots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'select_people', (select count(distinct visitor_id) from ev where name = 'mascot_select' and who = m.id),
               'select_times', (select count(*) from ev where name = 'mascot_select' and who = m.id),
               'play_people', (select count(distinct visitor_id) from ev where name in ('mascot_throw', 'mascot_drag') and who = m.id),
               'play_times', (select count(*) from ev where name in ('mascot_throw', 'mascot_drag') and who = m.id)
             ) order by m.ord)
      from (values ('woodju', 1), ('is', 2), ('kape', 3)) as m(id, ord)
    ), '[]'::jsonb),
    'roll_people', (select count(distinct visitor_id) from ev where name = 'snowball_roll'),
    'roll_times', (select count(*) from ev where name = 'snowball_roll'),
    'roll_home', (select count(distinct visitor_id) from ev where name = 'snowball_roll' and path = '/'),
    'roll_other', (select count(distinct visitor_id) from ev where name = 'snowball_roll' and path is distinct from '/'),
    'made_people', (select count(distinct visitor_id) from ev where name = 'snowman_made'),
    'made_times', (select count(*) from ev where name = 'snowman_made')
  );
$function$;

revoke all on function public.admin_play_report(timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.admin_play_report(timestamptz, timestamptz, boolean) to service_role;
