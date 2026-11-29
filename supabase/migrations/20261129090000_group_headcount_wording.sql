-- 단체 안내 문자 — 확정 인원은 최소 인원 기준(추가 가능 · 축소 어려움), 7일 이내 예약에는 지난 날짜를 말하지 않는다 (2026-11-29 대표님)
--
-- 무엇을 하나 — sms_templates 의 문구 줄만 바꾼다(표 · 칸 · 함수 · 권한 변경 없음). 운영자가 고친 문구는 덮어쓰지 않는다(md5 로 확인).
--   · group_deposit           예약금 확인: 8일 이상 남았으면 「7일 전인 ○○에 최종 인원 확인」, 7일 이내면 「지금 인원이 최종」 + 최소 인원 기준 줄
--   · group_d7_*              7일 전 안내 셋: 「참가 인원」 아래에 최소 인원 기준 줄
--   · group_quote(_company)   견적 안내: 20261127105528 의 예전 판이 이미 들어간 DB(테스트 DB)만 바꾼다.
--                             처음 문구는 20261127105528 이 바로 새 문구로 바꾼다.
-- 문구는 src/lib/groupHeadcountMessages.ts · groupQuoteMessage.ts 와 글자까지 같다(테스트가 대조한다).
-- 복사 전용 문구다 — 발송 코드는 group_ 로 시작하는 키를 읽지 않는다. 여러 번 실행해도 결과가 같다.
--
-- 되돌리기: 예약금 확인 · 7일 전 안내의 예전 문구는 20261127040548_group_booking_admin.sql 4번 구역에 있다.

update public.sms_templates
   set body = $t$예약금 {{deposit_paid}} 입금 확인되었습니다! 감사합니다.

{{event_date}} {{event_time_ko}}, 총 {{headcount}}명 일정으로 예약 확정해드렸습니다!

{{#before_d7}}
이용일 7일 전인 {{d7_date}}에 최종 참가 인원 확인과 함께 참가자 전용 설문을 보내드릴 예정입니다.
{{/before_d7}}
{{#within_d7}}
행사 7일 이내 예약이라 지금 인원({{headcount}}명)이 최종 확정 인원입니다. 참가자 전용 설문은 곧 따로 보내드리겠습니다.
{{/within_d7}}
확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.

그전에 궁금하신 점이 생기시면 언제든 편하게 말씀해 주세요!$t$,
       placeholders = array['deposit_paid','event_date','event_time_ko','headcount','before_d7','d7_date','within_d7'],
       updated_at = now()
 where key = 'group_deposit'
   and md5(body) = '89fcca4aa2c71ddaa9af901ada3e9c13';

update public.sms_templates
   set body = $t$안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.

[최종 이용 금액 및 결제 안내]
- 최종 이용 금액: {{total}}
- 기입금 예약금: {{deposit_paid}}

[잔금 입금 안내]
- 최종 잔금: {{balance}}
- {{bank_account}}

위 계좌로 잔금 입금해 주시면 확인 후 안내드리겠습니다!

[참가자 사전 설문폼]
참가자분들께 공유해 주세요. (모임장님도 작성해 주셔야 합니다!)
제출 현황은 같은 주소 첫 화면에서 바로 확인하실 수 있습니다.
{{participant_form_url}}

[팀 구성 안내]
{{headcount}}명 기준 총 {{team_count}}팀을 추천드립니다.

감사합니다!$t$,
       updated_at = now()
 where key = 'group_d7_transfer'
   and md5(body) = 'fa70ef9e01bb4995ffaaa0082bfd3140';

update public.sms_templates
   set body = $t$안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.

[최종 이용 금액 및 결제 안내]
- 최종 이용 금액: {{total}}
- 기입금 예약금: {{deposit_paid}}

행사 당일 현장에서 잔금 {{balance}}을 카드로 결제해 주시면 됩니다!

[참가자 사전 설문폼]
참가자분들께 공유해 주세요. (모임장님도 작성해 주셔야 합니다!)
제출 현황은 같은 주소 첫 화면에서 바로 확인하실 수 있습니다.
{{participant_form_url}}

[팀 구성 안내]
{{headcount}}명 기준 총 {{team_count}}팀을 추천드립니다.

감사합니다!$t$,
       updated_at = now()
 where key = 'group_d7_card'
   and md5(body) = '7ec1502eb097710e93a34ff013be940d';

update public.sms_templates
   set body = $t$안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.

[최종 이용 금액 및 결제 안내]
- 최종 이용 금액: {{total}}
- 기입금 예약금: {{deposit_paid}}

행사 당일 현장에서 예약금 {{deposit_paid}}을 반환해 드린 후, 총 이용 금액 {{total}}을 법인카드로 결제해 주시면 됩니다!

[참가자 사전 설문폼]
참가자분들께 공유해 주세요. (모임장님도 작성해 주셔야 합니다!)
제출 현황은 같은 주소 첫 화면에서 바로 확인하실 수 있습니다.
{{participant_form_url}}

[팀 구성 안내]
{{headcount}}명 기준 총 {{team_count}}팀을 추천드립니다.

감사합니다!$t$,
       updated_at = now()
 where key = 'group_d7_corp_card'
   and md5(body) = '80da28b19ea1d6815f42596c4d945383';

-- 견적 안내 — 2026-11-27 첫 판 · 2026-11-29 첫 수정 판만
update public.sms_templates
   set body = $t$안녕하세요, {{leader_name}}님!
우주이스케이프입니다 🚀

단체 견적 신청해주셔서 감사합니다! 😊💜

신청해주신 {{event_date}} {{event_time_ko}}, 총 {{headcount}}명 일정으로 이용 안내드립니다.

[이용 일정]
• 모임명: {{group_name}}
• 일시: {{event_date_full}} {{event_start}}
• 인원: 총 {{headcount}}명
• 프로그램: {{program_hours}} ({{event_range}})
• 진행 방식: 팀별 경쟁형 방탈출

[이용 금액]
• 방탈출: {{headcount}}명 × {{unit_price}} = {{base_amount}}
{{#lines}}
• {{label}}: {{amount}}
{{/lines}}
• 총 이용 금액: {{total}}

[사전 신청폼 안내]

참여자분들의 특성과 모임 성격에 맞춰 프로그램을 준비하기 위해 사전 신청폼을 받고 있습니다.

아래 폼을 작성해주시면 감사하겠습니다!

📝 신청폼
{{leader_form_url}}

{{#deposit}}
[예약금 안내]

예약 확정을 위해 총 이용 금액의 30%인 {{deposit_suggest}}을 아래 계좌로 입금 부탁드립니다.

• 예약금: {{deposit_suggest}}
• {{bank_account}}

신청폼 제출 및 입금 확인 후 {{event_date}} {{event_time_ko}} 일정으로 최종 예약 확정해드리겠습니다!

[잔금 및 결제 안내]

• 잔금: {{balance_suggest}}
{{#before_d7}}
• 최종 참여 인원은 행사 7일 전인 {{d7_date}}까지 확정 부탁드립니다.
{{/before_d7}}
{{#within_d7}}
• 행사 7일 이내 예약은 신청 및 예약금 입금 시점의 인원이 최종 확정 인원입니다.
{{/within_d7}}
• 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.
• 잔금은 최종 확정 인원을 기준으로 안내드리며, 이후 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.
{{/deposit}}
{{#fullpay}}
[결제 안내]

행사 7일 이내 예약은 전액 결제 시 확정됩니다. 총 이용 금액 {{total}}을 아래 계좌로 입금 부탁드립니다.

• 입금 금액: {{total}}
• {{bank_account}}

신청폼 제출 및 입금 확인 후 {{event_date}} {{event_time_ko}} 일정으로 최종 예약 확정해드리겠습니다!

• 행사 7일 이내 예약은 신청 및 입금 시점의 인원이 최종 확정 인원입니다.
• 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.
• 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.
{{/fullpay}}

입금 후 말씀해주시면 확인 도와드리겠습니다!

추가로 궁금하신 사항이 있으시면 언제든 편하게 문의해 주세요.

감사합니다! 😊$t$,
       placeholders = array['leader_name','event_date','event_time_ko','headcount','group_name','event_date_full','event_start','program_hours','event_range','unit_price','base_amount','lines','label','amount','total','leader_form_url','deposit','deposit_suggest','bank_account','balance_suggest','before_d7','d7_date','within_d7','fullpay'],
       updated_at = now()
 where key = 'group_quote'
   and md5(body) in ('3885ca4baf99ef74b8ce8c107ad78e98', '1a0642504c34f4898b049ba1e1ee7c29');

update public.sms_templates
   set body = $t$안녕하세요, {{leader_name}}님!
우주이스케이프입니다 🚀

단체 견적 신청해주셔서 감사합니다! 😊💜

신청해주신 {{event_date}} {{event_time_ko}}, 총 {{headcount}}명 일정으로 이용 안내드립니다.

[이용 일정]
• 모임명: {{group_name}}
• 일시: {{event_date_full}} {{event_start}}
• 인원: 총 {{headcount}}명
• 프로그램: {{program_hours}} ({{event_range}})
• 진행 방식: 팀별 경쟁형 방탈출

[이용 금액]
• 방탈출: {{headcount}}명 × {{unit_price}} = {{base_amount}}
{{#lines}}
• {{label}}: {{amount}}
{{/lines}}
• 총 이용 금액: {{total}}

[사전 신청폼 안내]

참여자분들의 특성과 모임 성격에 맞춰 프로그램을 준비하기 위해 사전 신청폼을 받고 있습니다.

아래 폼을 작성해주시면 감사하겠습니다!

📝 신청폼
{{leader_form_url}}

{{#deposit}}
[예약금 안내]

예약 확정을 위해 총 이용 금액의 30%인 {{deposit_suggest}}을 아래 계좌로 입금 부탁드립니다.

• 예약금: {{deposit_suggest}}
• {{bank_account}}

신청폼 제출 및 입금 확인 후 {{event_date}} {{event_time_ko}} 일정으로 최종 예약 확정해드리겠습니다!

[잔금 및 결제 안내]

• 잔금: {{balance_suggest}}
{{#before_d7}}
• 최종 참여 인원은 행사 7일 전인 {{d7_date}}까지 확정 부탁드립니다.
{{/before_d7}}
{{#within_d7}}
• 행사 7일 이내 예약은 신청 및 예약금 입금 시점의 인원이 최종 확정 인원입니다.
{{/within_d7}}
• 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.
• 잔금은 최종 확정 인원을 기준으로 안내드리며, 이후 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.
• 카드결제 및 세금계산서 발행도 가능합니다.
• 카드결제를 희망하실 경우, 이용 당일 기존 계좌이체 금액을 환불한 후 카드결제로 변경해드릴 수 있습니다.
{{/deposit}}
{{#fullpay}}
[결제 안내]

행사 7일 이내 예약은 전액 결제 시 확정됩니다. 총 이용 금액 {{total}}을 아래 계좌로 입금 부탁드립니다.

• 입금 금액: {{total}}
• {{bank_account}}

신청폼 제출 및 입금 확인 후 {{event_date}} {{event_time_ko}} 일정으로 최종 예약 확정해드리겠습니다!

• 행사 7일 이내 예약은 신청 및 입금 시점의 인원이 최종 확정 인원입니다.
• 확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.
• 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.
• 카드결제 및 세금계산서 발행도 가능합니다.
{{/fullpay}}

입금 후 말씀해주시면 확인 도와드리겠습니다!

추가로 궁금하신 사항이 있으시면 언제든 편하게 문의해 주세요.

감사합니다! 😊$t$,
       placeholders = array['leader_name','event_date','event_time_ko','headcount','group_name','event_date_full','event_start','program_hours','event_range','unit_price','base_amount','lines','label','amount','total','leader_form_url','deposit','deposit_suggest','bank_account','balance_suggest','before_d7','d7_date','within_d7','fullpay'],
       updated_at = now()
 where key = 'group_quote_company'
   and md5(body) in ('ed3bff1284457155bac0aedbaa1e5ecd', '741a42b3c35e3b34fbaa119ed4b11d8a');
