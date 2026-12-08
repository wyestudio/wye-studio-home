-- 단체 유입 경로 — 관리자 「분석 › 단체 유입 경로」(2026-12-08 대표님).
--
-- 단체 신청(견적 · 직접 등록)마다 "어디서 들어왔나" 를 셀 재료를 한 번에 돌려준다.
--   · 방문 기록(visit_events): visitor_links 로 신청에 묶인 브라우저의 **처음 들어온 곳**(first_src) · 신청 직전 들어온 곳(submit_src) · 방문 횟수
--   · 신청서에 담긴 추적값(utm_* · referrer · landing_path)
--   · 모임장 신청서의 「어떻게 알게 되셨나요」 답(leader_channel · 기타 적은 말 · 검색어)
-- 채널로 묶는 규칙(검색 · 인스타그램 · ChatGPT · 입소문 · 출처 모름)은 화면(src/lib/groupChannels.ts)이 맡는다 —
-- 기준을 바꿀 때 DB 를 다시 올리지 않게. admin_group_leads 와 같은 방식.
--
-- 둘째 묶음(visitors): p_since 이후 단체 쪽(/group · group_* 기록)을 본 브라우저를 처음 들어온 곳별로 세고,
-- 그중 단체 신청까지 간 수를 같이 돌려준다(퍼널). 직원 기기(/internal 기록이 있는 브라우저)는 뺀다.
--
-- 손님 이름 · 번호는 돌려주지 않는다. 단체 이름(display_name · group_name)과 신청 id · 방문자 id 만.
-- 방문 기록은 2026-11-04 부터만 있어 그 전 신청은 신청서 값 · 모임장 답만 남는다.

create or replace function public.admin_group_channels(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
  with link as (
    -- 신청마다 가장 먼저 묶인 브라우저 하나
    select distinct on (vl.group_inquiry_id) vl.group_inquiry_id as gi, vl.visitor_id as v
    from visitor_links vl
    where vl.group_inquiry_id is not null
    order by vl.group_inquiry_id, vl.created_at
  ),
  pages as (
    select e.visitor_id, e.visit_id, e.at, e.meta ->> 'src' as src
    from visit_events e join link on link.v = e.visitor_id
    where e.kind = 'page'
  ),
  firsts as (
    select distinct on (p.visitor_id) p.visitor_id, p.src, p.at
    from pages p
    order by p.visitor_id, p.at
  ),
  inq as (
    select i.id, i.created_at,
      coalesce(i.display_name, i.group_name) as name,
      i.headcount, i.status, i.stage, i.source,
      (i.cancelled_at is not null) as cancelled,
      coalesce(i.total_krw, i.estimate_total) as amount,
      i.utm_source, i.utm_medium, i.utm_campaign, i.referrer, i.landing_path,
      r.answers ->> 'channel' as leader_channel,
      r.answers ->> 'channel__other' as leader_channel_other,
      r.answers ->> 'keyword' as leader_keyword,
      f.src as first_src,
      f.at as first_at,
      (select p.src from pages p
        where p.visitor_id = link.v and p.at <= i.created_at + interval '10 minutes'
        order by p.at desc limit 1) as submit_src,
      (select count(distinct p.visit_id) from pages p
        where p.visitor_id = link.v and p.at <= i.created_at + interval '10 minutes')::int as visits,
      link.v as visitor_id
    from group_booking_inquiries i
    left join group_leader_responses r on r.inquiry_id = i.id
    left join link on link.gi = i.id
    left join firsts f on f.visitor_id = link.v
    order by i.created_at desc
    limit 2000
  ),
  g as (
    select e.visitor_id as v
    from visit_events e
    where e.at >= p_since and (e.path like '/group%' or e.name like 'group\_%')
    group by e.visitor_id
  ),
  staff as (
    select distinct e.visitor_id as v
    from visit_events e join g on g.v = e.visitor_id
    where e.internal
  ),
  gv as (
    select g.v from g where not exists (select 1 from staff s where s.v = g.v)
  ),
  gfirst as (
    select distinct on (e.visitor_id) e.visitor_id as v, coalesce(e.meta ->> 'src', '직접') as src
    from visit_events e join gv on gv.v = e.visitor_id
    where e.kind = 'page'
    order by e.visitor_id, e.at
  ),
  vis as (
    select gf.src,
      count(*)::int as visitors,
      count(*) filter (where exists (
        select 1 from visitor_links vl where vl.visitor_id = gf.v and vl.group_inquiry_id is not null))::int as inquired
    from gfirst gf
    group by gf.src
  )
  select jsonb_build_object(
    'inquiries', coalesce((select jsonb_agg(to_jsonb(inq) order by inq.created_at desc) from inq), '[]'::jsonb),
    'visitors', coalesce((select jsonb_agg(to_jsonb(vis) order by vis.visitors desc) from vis), '[]'::jsonb)
  );
$function$;

revoke all on function public.admin_group_channels(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_group_channels(timestamptz) to service_role;
