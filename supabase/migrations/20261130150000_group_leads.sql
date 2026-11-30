-- 유력 고객(단체) 보드 — 관리자 「분석 › 유력 고객」(2026-11-30 대표님).
--
-- 기간 안에 단체 쪽(/group · group_* 기록)을 본 브라우저마다 한 줄로, 견적서에서 무엇까지 해 봤는지를 모은다.
-- 점수 · 등급은 화면(src/lib/groupLeads.ts)이 매긴다 — 기준을 바꿀 때 DB 를 다시 올리지 않게.
--
-- 기록 이름은 단체 견적서가 남기는 그대로다(src/components/group/quote/*, src/lib/analytics.ts).
--   날짜: 달력 칸 "12월 5일" · 고른 뒤 요약 "날짜12월 11일 (금)"
--   인원: 구간 "20~24명1인 39,000원~" · 요약 "인원20명1인 43,000원"(처음 값 "인원15명…" 은 펼치기만 한 것이라 뺀다)
--   시간: "시간19:30" · "15:30 시작"(30분 단위만 — 다른 화면의 시계 글자가 섞이지 않게)
--   제출 막힘: group_quote_error — 지금은 날짜를 안 고르고 다음으로 넘어가려 한 경우만 남는다
--   연락처 단계: group_section_view 의 sectionKey = quote_contact
-- 직원 기기(/internal 로 표시된 기록이 하나라도 있는 브라우저)는 뺀다.
-- 손님 이름 · 번호는 돌려주지 않는다. 문의를 넣은 사람은 단체 문의 id 만.

create or replace function public.admin_group_leads(p_since timestamptz)
returns table(
  visitor_id uuid,
  first_at timestamptz,
  last_at timestamptz,
  last_group_at timestamptz,
  days integer,
  visits integer,
  group_visits integer,
  first_source text,
  dates text[],
  sizes text[],
  times text[],
  size_adjusted boolean,
  contact_step boolean,
  filled boolean,
  submit_blocked boolean,
  brochure_read boolean,
  corp_question boolean,
  group_inquiry_id uuid,
  application_id uuid
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with g as (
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
  ev as (
    select e.*
    from visit_events e join g on g.v = e.visitor_id
    where not exists (select 1 from staff s where s.v = e.visitor_id)
  ),
  per as (
    select ev.visitor_id as v,
      min(ev.at) as f_at,
      max(ev.at) as l_at,
      max(ev.at) filter (where ev.path like '/group%' or ev.name like 'group\_%') as lg_at,
      count(distinct (ev.at at time zone 'Asia/Seoul')::date)::int as n_days,
      count(distinct ev.visit_id)::int as n_visits,
      count(distinct ev.visit_id) filter (where ev.path like '/group%')::int as n_gvisits,
      array_agg(distinct substring(ev.name from '([0-9]{1,2}월 [0-9]{1,2}일)'))
        filter (where ev.kind = 'click' and ev.path like '/group%' and ev.name ~ '^(날짜)?[0-9]{1,2}월 [0-9]{1,2}일') as ds,
      array_agg(distinct coalesce(substring(ev.name from '^([0-9]+~[0-9]+명)1인'), substring(ev.name from '^인원([0-9]+명)1인')))
        filter (where ev.kind = 'click' and ev.path like '/group%'
                  and (ev.name ~ '^[0-9]+~[0-9]+명1인' or (ev.name ~ '^인원[0-9]+명1인' and ev.name !~ '^인원15명'))) as sz,
      array_agg(distinct substring(ev.name from '([0-9]{2}:(?:00|30))'))
        filter (where ev.kind = 'click' and ev.path like '/group%'
                  and (ev.name ~ '^시간[0-9]{2}:(00|30)' or ev.name ~ '^[0-9]{2}:(00|30) 시작')) as tm,
      coalesce(bool_or(ev.kind = 'click' and ev.name in ('참여 인원 하나 늘리기', '참여 인원 하나 줄이기')), false) as adj,
      coalesce(bool_or(ev.name = 'group_section_view' and ev.meta ->> 'sectionKey' = 'quote_contact'), false) as cs,
      coalesce(bool_or(ev.name = 'field_filled' and ev.path like '/group%'), false) as ff,
      coalesce(bool_or(ev.name = 'group_quote_error'), false) as qe,
      coalesce(bool_or(ev.name in ('group_brochure_read', 'group_brochure_download')), false) as br,
      coalesce(bool_or(ev.kind = 'click' and ev.name like '%법인카드%'), false) as corp
    from ev
    group by ev.visitor_id
  ),
  firsts as (
    select distinct on (ev.visitor_id) ev.visitor_id as v, ev.meta ->> 'src' as src
    from ev
    where ev.kind = 'page'
    order by ev.visitor_id, ev.at
  ),
  links as (
    select vl.visitor_id as v,
      (array_agg(vl.group_inquiry_id order by vl.created_at desc) filter (where vl.group_inquiry_id is not null))[1] as gi,
      (array_agg(vl.application_id order by vl.created_at desc) filter (where vl.application_id is not null))[1] as app
    from visitor_links vl join per p on p.v = vl.visitor_id
    group by vl.visitor_id
  )
  select p.v, p.f_at, p.l_at, p.lg_at, p.n_days, p.n_visits, p.n_gvisits, coalesce(f.src, '직접'),
         coalesce(p.ds, '{}'), coalesce(p.sz, '{}'), coalesce(p.tm, '{}'),
         p.adj, p.cs, p.ff, p.qe, p.br, p.corp, k.gi, k.app
  from per p
  left join firsts f on f.v = p.v
  left join links k on k.v = p.v
  where p.lg_at >= p_since
  order by p.lg_at desc
  limit 3000;
$function$;

revoke all on function public.admin_group_leads(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_group_leads(timestamptz) to service_role;
