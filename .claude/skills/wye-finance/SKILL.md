---
name: wye-finance
description: 재무(매출 · 지출 · 순이익) 작업. 대표님이 「이 내역 지출에 반영해줘」 + 카드 · 통장 내역 파일, 「이 영수증 반영해줘」 + 사진, 「어제 현금으로 ○○ 썼어」 라고 하면 반드시 먼저 읽는다. finance_* 표 · finance_import_expenses 함수 · src/lib/finance*.ts · src/app/(site)/admin/finance/ 를 건드릴 때도 대상. 지출은 DB 함수 하나로만 저장하고, 손님 이름 · 계좌번호 · 적요 원문 · 금액이 든 내역 파일은 저장소에 넣지 않는다.
---

지출은 **대표님이 파일을 주면 Claude 가 DB 함수로 반영**한다(2026-12-08 대표님). 관리자 화면(재무 › 지출 관리, 재무 잠금 안)은 확인 · 급한 건 직접 입력용이다.

## 지켜야 할 것

- **저장은 `finance_import_expenses()` 로만.** `finance_expenses` 에 insert 를 직접 쓰지 않는다. 함수가 값 검증 · 중복 제거(지문) · 반영 기록(`finance_imports`) · 감사 기록(`finance.import`)을 한 트랜잭션으로 한다.
- **테스트 DB(`ksjyfcafhlmqirfeksrp`)에서 먼저 같은 파일로 돌려 숫자를 보고, 운영 DB(`jilghhbbtjyybzbgwdhq`)에는 대표님이 미리보기를 보고 「네」 한 뒤에만** 쓴다. 운영 DB 규칙은 `wye-db-release`.
- **저장하지 않는 것**: 손님 이름 · 계좌번호 · 거래 상대 이름 · 적요 원문. `vendor` 에는 가맹점 이름만(사람 이름이면 「개인 거래」 로 건너뛴다). 건너뛴 거래는 지문만 남는다(`finance_skipped`).
- **내역 파일 · 영수증 사진은 저장소에 넣지 않는다**(저장소가 공개). 사업 폴더 `회계관리/내역/` 에 둔다. 임시 변환 파일은 스크래치패드에.
- 답변 · 노트 · 커밋 메시지에 **실제 금액 · 가맹점 목록을 옮기지 않는다.** 건수만 말한다.
- 매출 쪽(`application_money` · `submit_application_v3` · 쿠폰 · 잼핏 정산)은 `wye-money` 규칙. 매출 현황 화면은 지출 표를 읽지 않는다(잠금 밖이라).

## 반영 순서

1. **파일을 읽는다.** 카카오뱅크 거래내역 · 우리카드 이용내역(엑셀 · CSV). 양식은 파일마다 다를 수 있으니 첫 줄(머리글)을 보고 칸을 맞춘다 — 거래 일시 · 금액 · 가맹점(적요) · (카드) 승인번호.
   - 계좌 `account`: 카카오뱅크 `kakaobank` · 우리카드 `wooricard` · 그 밖 `other`.
   - `ref` = 거래 일시를 파일에 적힌 그대로(예 `2026-12-05 13:21:00`) 또는 카드 승인번호. **같은 파일을 다시 줘도 같은 값**이어야 지문이 맞는다.
   - `amount_krw` = 나간 돈은 양수, 카드 취소 · 환급(들어온 돈 중 지출 상쇄)은 음수. 통장의 **입금**은 지출이 아니다(5번).
2. **이미 반영된 것을 뺀다.** 지문은 DB 가 센다 — 미리보기에서 셀 때는 같은 함수를 쓴다.
   ```sql
   select finance_fingerprint('wooricard', '2026-12-05 13:21:00', 32400, '가맹점 이름') as fp,
          exists(select 1 from finance_expenses where source_fingerprint = finance_fingerprint(…)) as already,
          exists(select 1 from finance_skipped where fingerprint = finance_fingerprint(…)) as skipped;
   ```
3. **분류한다.** 먼저 `finance_vendor_rules` 를 읽어(`vendor_key` = 가맹점 이름에서 공백 제거 · 소문자) 아는 가맹점은 그대로 따른다. **처음 보는 가맹점만** 대표님께 묻는다: 「○○는 뭐로 볼까요? 사업 지출이 아니면 그렇게 말해 주세요.」 답을 받으면 규칙 표에 넣어 다음에 묻지 않는다.
   - 큰 분류: `rent` 대관료 · `supplies` 소모품 · `props` 소품 · 장비 · `labor` 인건비 · `ads` 광고 · 마케팅 · `subscription` 구독 · 서버 · `fee` 수수료 · `meal_transport` 식대 · 교통 · `other` 기타
   - 소모품 세부(`subcategory`, 소모품만): `drink_snack` 음료 · 다과(쿠팡 — 얼음 · 아이스티 · 커피 · 컵 · 다과 · 2부 판매 간식) · `goods` 굿즈 · `event_supplies` 행사 · 방탈출 용품(다이소 — 품목 없어도 됨)
   - 못 정하면 `needs_review: true` 로 넣고 「분류 확인」 으로 남긴다(저장을 미루지 않는다).
   - `vat_deductible` 기본: 우리카드 true · 카카오뱅크 false. 해외 결제(구독)는 false 를 제안.
   - 「어느 회차용」 `targets`: 비우면 공통. 다이소 이벤트 구매처럼 한 행사용이면 `[{"kind":"session","ref":"<회차 id>"}]` 또는 `group`, 대관료 「토요일 4회」 면 회차 4개, 「파티용」 광고면 `{"kind":"mode","ref":"party"}`. 회차 id 는 `session_display`(start_at · theme_name · theme_mode), 단체 id 는 `admin_group_booking_inquiries_view` 에서 날짜로 찾는다. 확실하지 않으면 비워 두고 대표님께 묻는다.
4. **미리보기를 보여 준다**(금액 합계는 말해도 되지만 줄별 가맹점 · 금액 표를 채팅에 길게 늘어놓지 않는다): 새로 넣을 ○건 · 이미 있어서 뺀 ○건 · 건너뛸 ○건(개인 · 환불 · 이체) · 물어볼 ○건. 대표님 「네」 를 받는다.
5. **함께 알려 주는 것**
   - 카카오뱅크 **입금** 중 카드 정산으로 보이는 건 → 「○월 ○일 단체의 통장 입금액으로 적을까요?」(단체 금액 탭 「카드 정산」 — 지출이 아니다)
   - **환불 · 예약금 반환으로 보이는 출금** → 지출로 넣지 않고(`not_expense` 로 건너뜀) 해당 예약의 환불 금액을 확인하자고 알린다
   - 직접 입력해 둔 건(`source = 'manual'`)과 날짜 ±2일 · 같은 금액인 건 → 「같은 건인가요?」 — 같으면 내역 건은 건너뛰고 직접 입력 건에 가맹점 · 메모만 보탠다
6. **저장한다** — 함수 한 번. 기간은 파일이 담은 첫 날 ~ 마지막 날.
   ```sql
   select finance_import_expenses(
     'wooricard', '2026-12-01', '2026-12-31',
     '[{"ref":"2026-12-05 13:21:00","spent_on":"2026-12-05","amount_krw":32400,"vendor":"가맹점","category":"supplies","subcategory":"drink_snack","memo":"","targets":[]}]'::jsonb,
     '[{"ref":"2026-12-07 09:00:00","amount_krw":50000,"vendor":"상대","reason":"personal"}]'::jsonb,
     'Claude'
   );
   ```
   돌려주는 값 `{ import_id, total, added, duplicate, skipped }` 를 미리보기 숫자와 대조한다. 다르면 이유를 찾는다(보통 ref 가 바뀐 것).
7. **보고**: 「새로 ○건 · 이미 있던 ○건 · 건너뜀 ○건, 우리카드 ~12/31 까지 반영」. 금액 · 가맹점 목록은 적지 않는다. 관리자 지출 관리 화면의 「내역 반영」 줄이 바뀐 것을 확인한다.

## 영수증 사진 · 말로 받은 지출

- 영수증: 날짜 · 금액 · 가맹점을 읽어 **같은 날 ±2일 같은 금액의 카드 건이 있으면** 새로 만들지 않고 그 건에 `has_receipt = true` · 메모만 더한다(서버 액션 `updateExpense` 대신 SQL update 로 할 때도 `updated_at = now()` 를 같이). 없으면 `source = 'receipt'` 로 한 건 넣는다 — 이때도 `finance_import_expenses` 를 `account = 'other'`, `ref = 영수증 날짜+금액` 으로 쓴다(직접 insert 금지).
- 말로 받은 것(「어제 현금 1만 2천 원 문구점」): 관리자 화면 「직접 입력」 과 같은 규칙으로 `source = 'manual'`, `pay_method = 'cash'`. 역시 함수로.

## 관련 코드

- 계산 · 분류 목록: `src/lib/financeExpense.ts`(+ `.test.ts`) — DB 제약과 같은 값. 분류를 더하면 **마이그레이션 · 이 파일 · 이 문서** 셋을 같이 고친다.
- 읽기: `src/lib/financeExpenseData.ts`. 화면 · 액션: `src/app/(site)/admin/finance/expenses/`. 잠금: `src/lib/financeAuth.ts` · `financeGuard.ts`(`requireFinance()` 를 지출 · 순이익의 모든 화면 · 액션 맨 처음에).
- 재무 비밀번호 `FINANCE_PASSWORD` 는 대표님이 Vercel 에 직접 넣는다. **값을 받아 적지 않는다.** 설정이 없으면 잠금이 열리지 않는 것이 정상이다.
- 감사 기록 `finance.*` 는 `/admin/audit` 에서 빠지고 잠금 안 「기록 보기」(`/finance/expenses/logs`)에서만 보인다. 요약에 금액을 넣지 않는다.
