-- 방문 발자취 · 방문 분석에서 우리 기기를 **기기 단위로** 빼고, 화면의 「우리 기기도 보기」 로 켤 수 있게(2026-12-01 대표님).
--
-- 전에는 기록 한 줄씩 internal 을 보고 뺐다 → /internal 을 늦게 켠 기기는 켜기 전 기록이 손님으로 남았다.
-- 이제 internal 기록이 하나라도 있는 브라우저(visitor_id)는 그 기록 전부를 우리 기기로 본다.
-- 관리자가 지난 기록을 우리 기기로 바꿀 때도 같은 기준이다(visit_events.internal = true).
--
-- 세 함수에 p_internal(기본 false)을 붙인다. 기본값이 있어 예전 코드도 그대로 불린다.
-- 매개변수가 늘면 다른 함수가 되므로 예전 것을 지우고 새로 만든다.

create index if not exists visit_events_internal_visitor on public.visit_events (visitor_id) where internal;

drop function if exists public.admin_visitor_list(timestamptz, text, integer, integer);
drop function if exists public.admin_visit_overview(timestamptz, timestamptz);
drop function if exists public.admin_page_report(timestamptz, timestamptz, text);

-- 방문 발자취 목록
create or replace function public.admin_visitor_list(
  p_since timestamptz, p_filter text, p_limit integer, p_offset integer, p_internal boolean default false
)
returns table(
  visitor_id uuid, first_at timestamptz, last_at timestamptz, visits integer, pages integer, clicks integer,
  first_path text, first_source text, last_path text, stage integer, group_stage integer,
  applied boolean, customer_name text, phone_hash text, group_inquiry_id uuid, internal boolean, total_count bigint
)
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $function$
#variable_conflict use_column
begin
  return query
  with active as (
    select distinct ve.visitor_id as v from visit_events ve where ve.at >= p_since
  ),
  per as (
    select e.visitor_id as v,
           min(e.at) as f_at, max(e.at) as l_at,
           count(distinct e.visit_id)::int as n_visits,
           count(*) filter (where e.kind = 'page')::int as n_pages,
           count(*) filter (where e.kind = 'click')::int as n_clicks,
           max(case e.name
                 when '신청 완료' then 6 when '신청 제출단계' then 5 when '신청 약관동의' then 4
                 when '신청 시작' then 3 when 'detail_apply_click' then 2 when 'detail_session_pick' then 1
                 else 0 end) filter (where e.kind = 'event') as st,
           max(case e.name when 'group_quote_submit' then 2 when 'group_quote_start' then 1 else 0 end)
             filter (where e.kind = 'event') as gst,
           bool_or(e.internal) as inner_flag
    from visit_events e join active a on a.v = e.visitor_id
    group by e.visitor_id
  ),
  firsts as (
    select distinct on (e.visitor_id) e.visitor_id as v, e.name as f_path, e.meta ->> 'src' as f_src
    from visit_events e join active a on a.v = e.visitor_id
    where e.kind = 'page'
    order by e.visitor_id, e.at
  ),
  lasts as (
    select distinct on (e.visitor_id) e.visitor_id as v, e.name as l_path
    from visit_events e join active a on a.v = e.visitor_id
    where e.kind = 'page'
    order by e.visitor_id, e.at desc
  ),
  links as (
    select vl.visitor_id as v,
           (array_agg(vl.application_id order by vl.created_at desc) filter (where vl.application_id is not null))[1] as app_id,
           (array_agg(vl.group_inquiry_id order by vl.created_at desc) filter (where vl.group_inquiry_id is not null))[1] as g_id
    from visitor_links vl join active a on a.v = vl.visitor_id
    group by vl.visitor_id
  ),
  base as (
    select p.*, f.f_path, f.f_src, l.l_path, k.app_id, k.g_id,
           decrypt_pii(rep.name_enc) as c_name, rep.phone_hash as c_hash
    from per p
    left join firsts f on f.v = p.v
    left join lasts l on l.v = p.v
    left join links k on k.v = p.v
    left join lateral (
      select aa.name_enc, aa.phone_hash from application_attendees aa
      where aa.application_id = k.app_id order by aa.is_representative desc limit 1
    ) rep on true
    where (coalesce(p_internal, false) or not coalesce(p.inner_flag, false))
      and case coalesce(p_filter, 'all')
            when 'applied' then k.app_id is not null or k.g_id is not null
            -- 신청을 시작했는데 끝내지 않은 사람
            when 'dropped' then coalesce(p.st, 0) between 3 and 5 and k.app_id is null
            -- 회차를 골랐거나 신청하기를 눌렀지만 신청 폼에는 안 간 사람
            when 'picked' then coalesce(p.st, 0) between 1 and 2 and k.app_id is null
            when 'group' then coalesce(p.gst, 0) > 0 or k.g_id is not null
            else true
          end
  ),
  counted as (select count(*) as n from base)
  select b.v, b.f_at, b.l_at, b.n_visits, b.n_pages, b.n_clicks, b.f_path, coalesce(b.f_src, '직접'), b.l_path,
         coalesce(b.st, 0), coalesce(b.gst, 0), b.app_id is not null, b.c_name, b.c_hash, b.g_id, b.inner_flag, c.n
  from base b, counted c
  order by b.l_at desc
  limit greatest(1, least(p_limit, 200))
  offset greatest(0, p_offset);
end;
$function$;

-- 방문 분석(관리자 홈 · 방문 분석 · 페이지 보고서)
create or replace function public.admin_visit_overview(p_since timestamptz, p_until timestamptz, p_internal boolean default false)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  with staff as (
    select distinct visitor_id from visit_events where internal
  ),
  ev as (
    select * from visit_events e
    where e.at >= p_since and e.at < p_until
      and (coalesce(p_internal, false) or not exists (select 1 from staff s where s.visitor_id = e.visitor_id))
  ),
  who as (select distinct visitor_id from ev),
  step as (
    -- 사람마다 이 기간에 닿은 단계
    select visitor_id,
           bool_or(kind = 'page' and name = '/') as home,
           bool_or(kind = 'page' and name ~ '^/themes/[^/]+$') as theme,
           bool_or(kind = 'event' and name = 'detail_session_pick') as pick,
           bool_or(kind = 'event' and name = 'detail_sold_out_click') as sold_out,
           bool_or((kind = 'event' and name = 'detail_apply_click') or (kind = 'page' and name ~ '^/themes/[^/]+/apply$')) as apply_click,
           bool_or(kind = 'event' and name = '신청 시작') as start,
           bool_or(kind = 'event' and name = '신청 약관동의') as consent,
           bool_or(kind = 'event' and name = '신청 제출단계') as submit_step,
           bool_or(kind = 'event' and name = '신청 완료') as done,
           bool_or(kind = 'page' and name = '/group') as group_page,
           bool_or(kind = 'event' and name = 'group_quote_start') as group_start,
           bool_or(kind = 'event' and name = 'group_quote_submit') as group_submit,
           bool_or(kind = 'page' and meta ->> 'dev' = 'mobile') as mobile,
           bool_or(kind = 'page' and meta ->> 'dev' = 'desktop') as desktop,
           (array_agg(meta ->> 'src' order by at) filter (where kind = 'page' and meta ? 'src'))[1] as src
    from ev
    group by visitor_id
  ),
  vis as (
    -- 방문(30분 쉬면 새 방문) 하나하나 — 머문 시간 · 본 화면 수 · 나간 화면
    select visit_id,
           extract(epoch from max(at) - min(at)) as secs,
           count(*) filter (where kind = 'page') as pages,
           -- 화면을 떠난 기록(page_leave)은 '무엇을 했다' 가 아니다 — 세면 이탈률이 0 이 된다
           count(*) filter (where kind <> 'page' and name <> 'page_leave') as acts,
           (array_agg(name order by at desc, id desc) filter (where kind = 'page'))[1] as last_page
    from ev
    group by visit_id
  )
  select jsonb_build_object(
    'visitors', (select count(*) from who),
    'visits', (select count(distinct visit_id) from ev),
    'pageviews', (select count(*) from ev where kind = 'page'),
    'new_visitors', (
      select count(*) from who w
      where not exists (select 1 from visit_events o where o.visitor_id = w.visitor_id and o.at < p_since)
    ),
    'mobile', (select count(*) from step where mobile),
    'applied_db', (
      select count(*) from applications
      where created_at >= p_since and created_at < p_until and (coalesce(p_internal, false) or not is_internal)
    ),
    'funnel', (
      select jsonb_build_object(
        'home', count(*) filter (where home),
        'theme', count(*) filter (where theme),
        'pick', count(*) filter (where pick),
        'sold_out', count(*) filter (where sold_out),
        'apply_click', count(*) filter (where apply_click),
        'start', count(*) filter (where start),
        'consent', count(*) filter (where consent),
        'submit_step', count(*) filter (where submit_step),
        'done', count(*) filter (where done),
        'group_page', count(*) filter (where group_page),
        'group_start', count(*) filter (where group_start),
        'group_submit', count(*) filter (where group_submit)
      ) from step
    ),
    'pages', (
      -- secs: 그 화면에 머문 시간의 중간값(방문마다 page_leave 를 더한 값)
      select coalesce(jsonb_agg(x order by x.visitors desc, x.views desc), '[]') from (
        select p.name, p.visitors, p.views, d.secs from (
          select name, count(distinct visitor_id) as visitors, count(*) as views
          from ev where kind = 'page' group by name order by 2 desc, 3 desc limit 10
        ) p
        left join (
          select path, round(percentile_cont(0.5) within group (order by s)) as secs from (
            select visit_id, path, sum((meta ->> 'secs')::numeric) as s
            from ev where kind = 'event' and name = 'page_leave' group by 1, 2
          ) z group by path
        ) d on d.path = p.name
      ) x
    ),
    'clicks', (
      -- 가려진 영역의 이름 없는 클릭은 뺀다 — 무엇을 눌렀는지 알 수 없다
      select coalesce(jsonb_agg(x order by x.visitors desc, x.clicks desc), '[]') from (
        select name, path, count(distinct visitor_id) as visitors, count(*) as clicks
        from ev where kind = 'click' and name <> '(가려진 영역)'
        group by name, path order by 3 desc, 4 desc limit 15
      ) x
    ),
    'sources', (
      select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select meta ->> 'src' as src, count(distinct visitor_id) as visitors
        from ev where kind = 'page' and meta ? 'src' group by 1 order by 2 desc limit 10
      ) x
    ),
    'hours', (
      -- 한국 시간 0~23시별 방문자(기간 전체를 시각으로 겹쳐 센다)
      select coalesce(jsonb_object_agg(h, n), '{}') from (
        select extract(hour from at at time zone 'Asia/Seoul')::int as h, count(distinct visitor_id) as n
        from ev group by 1
      ) x
    ),
    'days', (
      select coalesce(jsonb_object_agg(d, n), '{}') from (
        select to_char(at at time zone 'Asia/Seoul', 'YYYY-MM-DD') as d, count(distinct visitor_id) as n
        from ev group by 1
      ) x
    ),
    'engagement', (
      select jsonb_build_object(
        -- 머문 시간은 기록이 둘 이상인 방문만 — 화면 하나 열고 닫은 방문은 시간을 잴 수 없다
        'median_secs', coalesce(round(percentile_cont(0.5) within group (order by secs) filter (where pages + acts > 1)), 0),
        'pages_per_visit', coalesce(round(avg(pages), 1), 0),
        'bounce', count(*) filter (where pages <= 1 and acts = 0),
        'visits', count(*)
      ) from vis
    ),
    'exits', (
      select coalesce(jsonb_agg(x order by x.visits desc), '[]') from (
        select last_page as name, count(*) as visits from vis where last_page is not null
        group by 1 order by 2 desc limit 8
      ) x
    ),
    'by_source', (
      select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select coalesce(src, '알 수 없음') as src, count(*) as visitors,
               count(*) filter (where pick) as pick,
               count(*) filter (where start) as start,
               count(*) filter (where done) as done
        from step group by 1 order by 2 desc limit 10
      ) x
    ),
    'by_device', (
      select jsonb_object_agg(dev, j) from (
        select dev, jsonb_build_object(
                 'visitors', count(*),
                 'theme', count(*) filter (where theme),
                 'pick', count(*) filter (where pick),
                 'apply_click', count(*) filter (where apply_click),
                 'start', count(*) filter (where start),
                 'consent', count(*) filter (where consent),
                 'submit_step', count(*) filter (where submit_step),
                 'done', count(*) filter (where done)
               ) as j
        from (select *, case when mobile then 'mobile' when desktop then 'desktop' end as dev from step) d
        where dev is not null
        group by dev
      ) x
    ),
    'since_first', (select min(at) from visit_events),
    -- 이 기간에 다녀간 우리 기기 수 — 화면의 「우리 기기도 보기」 옆에 적는다
    'staff_visitors', (
      select count(distinct e.visitor_id) from visit_events e
      where e.at >= p_since and e.at < p_until and exists (select 1 from staff s where s.visitor_id = e.visitor_id)
    )
  );
$function$;

-- 페이지 보고서
create or replace function public.admin_page_report(p_since timestamptz, p_until timestamptz, p_path text, p_internal boolean default false)
returns jsonb
language sql
security definer
set search_path to 'public'
as $function$
  with staff as (
    select distinct visitor_id from visit_events where internal
  ),
  ev as (
    select * from visit_events e
    where e.at >= p_since and e.at < p_until
      and (coalesce(p_internal, false) or not exists (select 1 from staff s where s.visitor_id = e.visitor_id))
  ),
  pg as (select * from ev where path = p_path),
  stay as (
    select visit_id, visitor_id,
           sum((meta ->> 'secs')::numeric) as secs,
           max((meta ->> 'scroll')::numeric) as scroll
    from pg where kind = 'event' and name = 'page_leave'
    group by 1, 2
  ),
  vis as (
    select visit_id,
           (array_agg(name order by at, id) filter (where kind = 'page'))[1] as first_page,
           (array_agg(name order by at desc, id desc) filter (where kind = 'page'))[1] as last_page
    from ev group by visit_id
  )
  select jsonb_build_object(
    'visitors', (select count(distinct visitor_id) from ev where kind = 'page' and name = p_path),
    'views', (select count(*) from ev where kind = 'page' and name = p_path),
    'entries', (select count(*) from vis where first_page = p_path),
    'exits', (select count(*) from vis where last_page = p_path),
    'median_secs', (select coalesce(round(percentile_cont(0.5) within group (order by secs)), 0) from stay),
    'scroll', (
      select jsonb_build_object(
        'n', count(*),
        'p25', count(*) filter (where s >= 25),
        'p50', count(*) filter (where s >= 50),
        'p75', count(*) filter (where s >= 75),
        'p100', count(*) filter (where s >= 95)
      ) from (select visitor_id, max(scroll) as s from stay group by 1) x
    ),
    'sections', (
      select coalesce(jsonb_agg(x order by x.idx nulls last, x.visitors desc), '[]') from (
        select coalesce(meta ->> 'sectionLabel', meta ->> 'sectionKey') as label,
               min((meta ->> 'sectionIndex')::int) as idx,
               count(distinct visitor_id) as visitors
        from pg where kind = 'event' and name in ('detail_section_view', 'group_section_view')
        group by 1
      ) x
    ),
    'clicks', (
      select coalesce(jsonb_agg(x order by x.visitors desc, x.clicks desc), '[]') from (
        select name, count(distinct visitor_id) as visitors, count(*) as clicks,
               round(percentile_cont(0.5) within group (order by (meta ->> 'y')::numeric)) as y
        from pg where kind = 'click' and name <> '(가려진 영역)'
        group by name order by 2 desc, 3 desc limit 20
      ) x
    ),
    'fields', (
      select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select meta ->> 'sectionLabel' as field, count(distinct visitor_id) as visitors
        from pg where kind = 'event' and name = 'field_filled' group by 1
      ) x
    ),
    'mascots', (
      select coalesce(jsonb_agg(x order by x.visitors desc), '[]') from (
        select meta ->> 'sectionLabel' as mascot,
               count(distinct visitor_id) filter (where name = 'mascot_select') as visitors,
               count(*) filter (where name = 'mascot_select') as times,
               count(distinct visitor_id) filter (where name = 'mascot_throw') as throwers
        from pg where kind = 'event' and name in ('mascot_select', 'mascot_throw') group by 1
      ) x
    ),
    'events', (
      select coalesce(jsonb_object_agg(name, n), '{}') from (
        select name, count(distinct visitor_id) as n
        from pg
        where kind = 'event'
          and name not in ('page_leave', 'field_filled', 'mascot_select', 'mascot_throw', 'detail_section_view', 'group_section_view')
        group by 1
      ) x
    )
  );
$function$;

revoke all on function public.admin_visitor_list(timestamptz, text, integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.admin_visit_overview(timestamptz, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.admin_page_report(timestamptz, timestamptz, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_visitor_list(timestamptz, text, integer, integer, boolean) to service_role;
grant execute on function public.admin_visit_overview(timestamptz, timestamptz, boolean) to service_role;
grant execute on function public.admin_page_report(timestamptz, timestamptz, text, boolean) to service_role;
