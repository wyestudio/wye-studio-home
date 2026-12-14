-- 단체 참가자 불참 처리 — 설문은 냈지만 당일 오지 않는 사람을 명단에 남긴 채 팀 편성 · 진행 화면 · BAR-O 에서 뺀다.
-- 비어 있으면 참가, 시각이 있으면 불참(그때 누가 눌렀는지는 감사로그에 남는다). 「불참 취소」 는 다시 비운다.
-- 되돌리기: alter table public.group_participants drop column if exists absent_at;
alter table public.group_participants add column if not exists absent_at timestamptz;
comment on column public.group_participants.absent_at is
  '불참 처리한 시각. 비어 있으면 참가. 팀 편성 · 진행 화면 · BAR-O 명단에서 뺀다(명단에는 남는다).';
-- 서버(service_role)는 이 표를 읽고 지우기만 했다(넣고 고치기는 암호화 함수가 한다). 불참 칸만 고칠 수 있게 연다.
grant update (absent_at) on public.group_participants to service_role;
