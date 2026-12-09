-- 초심자 명찰 구간을 바꾼 것을 칸 설명에 맞춘다(동작은 src/lib/groupTeams.ts 와 명찰 제작기 HTML 이 정한다 — 설명만 바꾼다).
-- 되돌리기: 이전 설명은 20261127062909_group_teams.sql 에 있다.
comment on column public.group_booking_inquiries.nametag_mode is
  '명찰 색 기준. experienced: 흰 0~50 · 베이지 51~100 · 갈색 101~200 · 연회색 201~500 · 검회색 501+ / beginner: 흰 0 · 베이지 1~5 · 갈색 6~10 · 연회색 11~20 · 검회색 21+';
