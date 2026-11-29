import { MIN_HEADCOUNT_TEXT } from "@/lib/groupQuoteMessage";

/**
 * 최종 인원 안내가 들어가는 단체 문자의 기본 문구(2026-11-29 대표님) — 예약금 확인 · 7일 전 안내 셋.
 *   · 확정 인원은 최소 인원 기준: 인원 추가는 되고(추가 인원분 별도 결제) 축소는 어렵다.
 *   · 예약금 확인: 행사까지 8일 이상 남았으면 「7일 전인 ○○에 최종 인원 확인」, 7일 이내면 지금 인원이 최종(지난 날짜를 말하지 않는다).
 * 문구 원본은 sms_templates 에 있고, 아래는 마이그레이션(group_headcount_wording)이 넣는 값과 **글자까지 같다**(테스트가 대조한다).
 * 견적 안내 두 양식은 groupQuoteMessage.ts 의 QUOTE_DEFAULT_BODY.
 */
/** 예약금 확인 문자의 「7일 전에 최종 인원 확인」 문장과, 7일 이내일 때 그 대신 나가는 문장. */
export const DEPOSIT_D7_SENTENCE = "이용일 7일 전인 {{d7_date}}에 최종 참가 인원 확인과 함께 참가자 전용 설문을 보내드릴 예정입니다.";
export const DEPOSIT_LATE_SENTENCE = "행사 7일 이내 예약이라 지금 인원({{headcount}}명)이 최종 확정 인원입니다. 참가자 전용 설문은 곧 따로 보내드리겠습니다.";

export const HEADCOUNT_DEFAULT_BODY = {
  group_deposit: `예약금 {{deposit_paid}} 입금 확인되었습니다! 감사합니다.

{{event_date}} {{event_time_ko}}, 총 {{headcount}}명 일정으로 예약 확정해드렸습니다!

{{#before_d7}}
${DEPOSIT_D7_SENTENCE}
{{/before_d7}}
{{#within_d7}}
${DEPOSIT_LATE_SENTENCE}
{{/within_d7}}
${MIN_HEADCOUNT_TEXT}

그전에 궁금하신 점이 생기시면 언제든 편하게 말씀해 주세요!`,
  group_d7_transfer: `안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- ${MIN_HEADCOUNT_TEXT}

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

감사합니다!`,
  group_d7_card: `안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- ${MIN_HEADCOUNT_TEXT}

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

감사합니다!`,
  group_d7_corp_card: `안녕하세요, {{leader_name}}님!

{{event_date}} {{group_name}} 단체 행사 관련하여 최종 인원 확인 및 사전 설문 안내드립니다!

[이용 일정 및 최종 인원 확인]
- 이용 일시: {{event_date}} {{event_range}}
- 참가 인원: {{headcount}}명
- ${MIN_HEADCOUNT_TEXT}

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

감사합니다!`,
} as const;

/** 고치기 전(20261127040548_group_booking_admin.sql 이 넣은) 문구의 md5 — 운영자가 고치지 않은 줄만 바꾸려고 쓴다. */
export const HEADCOUNT_ORIGINAL_MD5 = {
  group_deposit: "89fcca4aa2c71ddaa9af901ada3e9c13",
  group_d7_transfer: "fa70ef9e01bb4995ffaaa0082bfd3140",
  group_d7_card: "7ec1502eb097710e93a34ff013be940d",
  group_d7_corp_card: "80da28b19ea1d6815f42596c4d945383",
} as const;

/** 예약금 확인 문구가 쓰는 치환값 · 덩어리 이름(sms_templates.placeholders). */
export const DEPOSIT_PLACEHOLDERS = ["deposit_paid", "event_date", "event_time_ko", "headcount", "before_d7", "d7_date", "within_d7"] as const;
