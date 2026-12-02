-- 미니게임 목록을 BAR-O(현장 앱) 라이브러리와 한 줄씩 맞춘다(2026-12-02 대표님).
--
--   group_activity_catalog.baro_number   BAR-O 미니게임 번호. /api/baro-sessions 가 단체의 미니게임을 이 번호로 보낸다
--                                         (전에는 코드의 이름 대응표였다 — 이름이 하나만 달라도 못 찾았다)
--   목록                                 BAR-O 운영 라이브러리 2026-12-02 그대로 7개
--                                         1 캐릭터 퀴즈 · 2 상식 퀴즈(채점 16문제) · 3 소리 퀴즈 · 4 한국 영화 초성 퀴즈
--                                         5 라면 초성 퀴즈 · 6 브랜드 조각 퀴즈 · 7 방탈출 테마 초성 퀴즈
--
-- 옛 줄은 지우지 않는다 — 단체 기록(group_activities)이 가리키고 있다.
--   · 소리퀴즈 · 브랜드 로고 맞추기 는 이름만 바꾼다(같은 게임이다)
--   · 초성퀴즈(버전 셋)는 BAR-O 에서 게임 셋이다. 세 줄을 새로 넣고, 기록을 버전에 맞는 줄로 옮긴 뒤 옛 줄은 숨긴다
--     (버전 없이 고른 기록은 옛 줄에 남는다 — 리포트에는 「초성퀴즈」 로 나온다)
-- 이름으로 찾으므로 두 번 돌려도 같다. 어드민에서 이미 이름을 바꿨으면 그 줄은 건드리지 않는다.
-- ⚠️ 운영에는 **코드 배포 전에** 적용한다(코드가 baro_number 를 읽는다).
--
-- 되돌리기(목록은 어드민 › 단체 도구 › 레크 · 미니게임에서 손으로):
--   alter table public.group_activity_catalog drop column if exists baro_number;

alter table public.group_activity_catalog
  add column if not exists baro_number integer check (baro_number is null or baro_number between 1 and 999);
comment on column public.group_activity_catalog.baro_number is 'BAR-O 미니게임 번호(미니게임만). BAR-O 로 보낼 때 쓴다. 비면 이름으로 보낸다.';

do $$
declare
  v_old uuid;
begin
  -- 같은 게임, 이름만 BAR-O 대로
  update public.group_activity_catalog set name = '소리 퀴즈'
   where kind = 'minigame' and name = '소리퀴즈'
     and not exists (select 1 from public.group_activity_catalog where kind = 'minigame' and lower(name) = lower('소리 퀴즈'));
  update public.group_activity_catalog set name = '브랜드 조각 퀴즈'
   where kind = 'minigame' and name = '브랜드 로고 맞추기'
     and not exists (select 1 from public.group_activity_catalog where kind = 'minigame' and lower(name) = lower('브랜드 조각 퀴즈'));

  -- BAR-O 에만 있던 것(초성 셋) — 없을 때만
  insert into public.group_activity_catalog (kind, name, score_mode, points, default_minutes)
  values
    ('minigame', '한국 영화 초성 퀴즈', 'points', 15, 10),
    ('minigame', '라면 초성 퀴즈', 'points', 15, 10),
    ('minigame', '방탈출 테마 초성 퀴즈', 'points', 15, 10)
  on conflict (kind, lower(name)) do nothing;

  -- 번호 · 채점 문제 수 · 순서(레크 뒤에 번호 순)
  update public.group_activity_catalog c
     set baro_number = v.n, points = v.points, idx = 100 + v.n, hidden = false, variants = '{}'
    from (values
      ('캐릭터 퀴즈', 1, 15),
      ('상식 퀴즈', 2, 16),
      ('소리 퀴즈', 3, 15),
      ('한국 영화 초성 퀴즈', 4, 15),
      ('라면 초성 퀴즈', 5, 15),
      ('브랜드 조각 퀴즈', 6, 15),
      ('방탈출 테마 초성 퀴즈', 7, 15)
    ) as v(name, n, points)
   where c.kind = 'minigame' and c.name = v.name;

  -- 옛 초성퀴즈 기록을 버전에 맞는 줄로 옮기고, 옛 줄은 숨긴다
  select id into v_old from public.group_activity_catalog where kind = 'minigame' and name = '초성퀴즈';
  if v_old is not null then
    update public.group_activities a
       set catalog_id = c.id, variant = null, updated_at = now()
      from public.group_activity_catalog c
     where a.catalog_id = v_old
       and c.kind = 'minigame'
       and c.name = case regexp_replace(coalesce(a.variant, ''), '\s', '', 'g')
                      when '한국영화' then '한국 영화 초성 퀴즈'
                      when '라면명' then '라면 초성 퀴즈'
                      when '방탈출테마명' then '방탈출 테마 초성 퀴즈'
                    end;
    update public.group_activity_catalog set hidden = true where id = v_old;
  end if;
end;
$$;
