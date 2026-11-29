# 파티룸 캘린더 — 테스트 · 운영 반영 안내 (2026-11-29)

파티룸 사장님과 같이 보는 사용 캘린더. 규칙은 `src/lib/partyroom/rules.ts` 머리 주석, DB 는
`supabase/migrations/20261129122645_partyroom_calendar.sql` 머리 주석에 있다.

## 무엇이 생기나

| 어디 | 무엇 |
|---|---|
| 관리자 「예약 › 파티룸 캘린더」(`/partyroom`) | 캘린더 · 알림 번호 · 사장님 링크 · 보낸 알림 탭 |
| `/partyroom/<링크>` | 사장님 화면. 휴대폰 번호 → 문자 인증번호 6자리 → 90일 로그인 |
| `/api/partyroom/ics/<열쇠>` | 휴대폰 캘린더 구독 주소(시간 · 가예약/확정만) |
| `/api/cron/unpaid-alert` | 기존 15분 cron 에 얹음 — 안 받는 시간이 끝난 알림 모아 보내기, 입금 기한 당일 알림 |

## 반영 순서 — DB 먼저, 코드 나중 (`wye-db-release`)

1. **그 환경의 Supabase SQL 편집기에서 마이그레이션 파일을 통째로 실행한다.**
   여러 번 실행해도 같다(`if not exists` · `create or replace`). 실행 뒤 이력을 남긴다:
   ```sql
   insert into supabase_migrations.schema_migrations (version, name)
   values ('20261129122645', 'partyroom_calendar')
   on conflict (version) do nothing;
   ```
2. 동작으로 확인한다(정의를 다시 읽는 것으로 끝내지 않는다):
   ```sql
   -- 표 6개 · 뷰 1개 · 함수 2개가 보여야 한다
   select table_name from information_schema.tables where table_schema = 'public' and table_name like 'partyroom%' order by 1;
   select proname from pg_proc where proname like 'partyroom%';
   -- anon 이 못 읽는지(0 이어야 한다)
   select count(*) from information_schema.role_table_grants where grantee = 'anon' and table_name like 'partyroom%';
   ```
3. 그다음 코드를 올린다(테스트 = develop, 운영 = main — 운영은 대표님이 "운영에 올려줘" 라고 할 때만).

## 테스트 서버에서 볼 것

- 문자는 **나가지 않는다**(`NEXT_PUBLIC_IS_TEST_ENV`). 「보낸 알림」 탭에 "테스트 서버 — 실제로 보내지 않음" 으로 남는다.
- 사장님 인증번호도 문자 대신 **화면에 노란 글씨로** 나온다(테스트 서버에서만).
- 순서: 파티룸 등록 → 알림 번호(우리 쪽 · 사장님 쪽) → 사장님 링크 켜기 → 링크를 휴대폰으로 열어 인증 →
  알림 범위 고르기 → 양쪽에서 가예약 · 확정 · 겹침 · 삭제 → 「보낸 알림」 에 상대 쪽으로만 쌓이는지.

## 운영에서 처음 할 일

1. 관리자 「파티룸 캘린더」 에서 파티룸 등록(사장님 쪽 이름 = 문자에 나오는 이름).
2. 「알림 번호」 — 우리 쪽 번호(받는 범위 · 시간), 사장님 쪽 번호(인증 기준이라 **대표님이 넣는다**).
3. 「사장님 링크」 — 링크 켜기 → 복사해 사장님께 카카오톡이나 문자로 보낸다.

## 비용 · 사고 막기

- 문자는 Solapi(건당 수십 원). 인증번호는 번호마다 1분에 한 번 · 1시간에 5번, 5번 틀리면 15분 잠금.
- 우리끼리 메모는 사장님 화면 · 문자 · 구독 주소 어디에도 내려가지 않는다(`forOwner` · `logsForOwner` · `eventMessage`).
- 링크가 새면 「링크 다시 발급」(예전 링크 즉시 막힘), 휴대폰을 끊으려면 「모두 로그아웃」.

## 되돌리기

마이그레이션 파일 머리의 「되돌리기」 SQL. 코드를 먼저 내리고 표를 지운다(순서 반대면 화면이 500).
