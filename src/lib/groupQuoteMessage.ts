import { dateLabel } from "@/lib/groupPricing";
import { renderTemplate, type TemplateBlocks, type TemplateVars } from "@/lib/messageTemplate";

/**
 * 단체 견적 안내 문자의 양식 고르기와 기본 문구(2026-11-27 대표님). 순수 함수 · 상수만 둔다.
 *
 * 양식은 둘이다.
 *   일반용 `group_quote`           — 회사가 아닌 단체
 *   회사용 `group_quote_company`   — 회사 워크숍 · 회식. 카드결제 · 세금계산서 안내가 더 들어간다
 * 모임 성격이 회사 워크숍이면 회사용이 자동으로 골라지고, 단체 상세의 문자 탭에서 눌러 바꿀 수 있다.
 * 문구 원본은 sms_templates 에 있고 「단체 도구 › 안내 문자 템플릿」 에서 고친다. 아래 기본 문구는
 * 마이그레이션(group_quote_templates)이 넣는 값과 **글자까지 같다**(테스트가 대조한다).
 */
export const QUOTE_VARIANTS = [
  { key: "general", label: "일반용", templateKey: "group_quote" },
  { key: "company", label: "회사용", templateKey: "group_quote_company" },
] as const;
export type QuoteVariant = (typeof QUOTE_VARIANTS)[number]["key"];

export const isQuoteVariant = (v: unknown): v is QuoteVariant => QUOTE_VARIANTS.some((q) => q.key === v);

/** 회사 워크숍 · 회식인가(모임 성격 코드 `company`). */
export const isCompanyGroup = (groupKind: string | null | undefined): boolean => groupKind === "company";

/** 모임 성격으로 고르는 기본 양식. */
export const quoteVariantOf = (groupKind: string | null | undefined): QuoteVariant => (isCompanyGroup(groupKind) ? "company" : "general");

export const quoteTemplateKey = (variant: QuoteVariant): string => QUOTE_VARIANTS.find((q) => q.key === variant)!.templateKey;

/** 180 → '약 3시간', 210 → '약 3시간 30분'. */
export function programHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `약 ${h > 0 ? `${h}시간` : ""}${h > 0 && m > 0 ? " " : ""}${m > 0 ? `${m}분` : ""}`;
}

/** '2026-11-15' → '2026년 11월 15일 (일)'. */
export const dateFull = (date: string): string => `${date.slice(0, 4)}년 ${dateLabel(date)}`;

/**
 * 줄이 하나도 없는 반복 덩어리(`{{#lines}} … {{/lines}}`)를 줄바꿈까지 같이 지운다 —
 * 그냥 두면 「• 방탈출 …」 과 「• 총 이용 금액 …」 사이에 빈 줄이 남는다.
 */
export const dropBlock = (body: string, name: string): string =>
  body.replace(new RegExp(`\\{\\{#${name}\\}\\}[\\s\\S]*?\\{\\{\\/${name}\\}\\}\\n?`), "");

/** 조건에 따라 통째로 빠지는 덩어리가 남긴 빈 줄을 정리한다 — 빈 줄은 한 줄까지만. */
export const tidyBlankLines = (text: string): string => text.replace(/\n{3,}/g, "\n\n").trim();

/**
 * 최종 인원 안내 줄(2026-11-29 대표님). 행사 7일 전보다 일찍 신청하면 7일 전까지 인원을 확정받고,
 * 7일 이내 신청이면 그 날짜가 이미 지났으므로 **신청 · 입금 시점의 인원이 최종 확정 인원**이다.
 * 확정 인원은 **최소 인원 기준** — 줄이는 것은 어렵고 늘리는 것은 된다(추가 인원분만 따로 결제, 약관 · /group 과 같은 규칙).
 * 7일 이내 판정은 확정 입금액과 같은 규칙(groupSettlement.ts LATE_BOOKING_DAYS).
 */
export const D7_LINE = "• 최종 참여 인원은 행사 7일 전인 {{d7_date}}까지 확정 부탁드립니다.";
export const LATE_DEPOSIT_LINE = "• 행사 7일 이내 예약은 신청 및 예약금 입금 시점의 인원이 최종 확정 인원입니다.";
export const LATE_FULLPAY_LINE = "• 행사 7일 이내 예약은 신청 및 입금 시점의 인원이 최종 확정 인원입니다.";
/** 최소 인원 기준 안내(문장만 — 앞의 기호는 문자마다 다르다). */
export const MIN_HEADCOUNT_TEXT = "확정 인원은 최소 인원 기준으로, 이후 인원 추가는 가능하지만(추가 인원분 별도 결제) 인원 축소는 어렵습니다.";

/**
 * 비어 있는(줄이 0개인) 덩어리를 줄바꿈까지 같이 지우고, 남은 덩어리를 채운 뒤 빈 줄을 정리한다.
 * 실제 문구 만들기(groupMessages.ts)와 테스트가 같은 순서를 쓴다.
 */
export function renderGroupBody(body: string, vars: TemplateVars, blocks: TemplateBlocks): string {
  let text = body;
  for (const [name, rows] of Object.entries(blocks)) {
    if (rows.length > 0) continue;
    for (let prev = ""; prev !== text; ) {
      prev = text;
      text = dropBlock(text, name);
    }
  }
  return tidyBlankLines(renderTemplate(text, vars, blocks));
}

const HEAD = `안녕하세요, {{leader_name}}님!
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
${D7_LINE}
{{/before_d7}}
{{#within_d7}}
${LATE_DEPOSIT_LINE}
{{/within_d7}}
• ${MIN_HEADCOUNT_TEXT}
• 잔금은 최종 확정 인원을 기준으로 안내드리며, 이후 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.`;

const CARD_LINES = `
• 카드결제 및 세금계산서 발행도 가능합니다.
• 카드결제를 희망하실 경우, 이용 당일 기존 계좌이체 금액을 환불한 후 카드결제로 변경해드릴 수 있습니다.`;

const FULLPAY = `
{{/deposit}}
{{#fullpay}}
[결제 안내]

행사 7일 이내 예약은 전액 결제 시 확정됩니다. 총 이용 금액 {{total}}을 아래 계좌로 입금 부탁드립니다.

• 입금 금액: {{total}}
• {{bank_account}}

신청폼 제출 및 입금 확인 후 {{event_date}} {{event_time_ko}} 일정으로 최종 예약 확정해드리겠습니다!

${LATE_FULLPAY_LINE}
• ${MIN_HEADCOUNT_TEXT}
• 당일 불참자가 발생하더라도 확정 인원을 기준으로 정산됩니다.`;

const TAIL = `
{{/fullpay}}

입금 후 말씀해주시면 확인 도와드리겠습니다!

추가로 궁금하신 사항이 있으시면 언제든 편하게 문의해 주세요.

감사합니다! 😊`;

/**
 * 기본 문구. `{{#deposit}}` 덩어리는 예약금 30% 로 안내할 때만, `{{#fullpay}}` 덩어리는 전액 입금으로 안내할 때만 나온다
 * (행사 7일 이내 + 계좌이체 + 회사가 아닌 단체 — groupSettlement.ts requiredDeposit).
 * 예약금 덩어리 안의 `{{#before_d7}}` 은 행사까지 8일 이상 남았을 때만, `{{#within_d7}}` 은 7일 이내일 때만 나온다.
 */
export const QUOTE_DEFAULT_BODY: Record<QuoteVariant, string> = {
  general: `${HEAD}${FULLPAY}${TAIL}`,
  company: `${HEAD}${CARD_LINES}${FULLPAY}${CARD_LINES.split("\n").slice(0, 2).join("\n")}${TAIL}`,
};

/** 문구가 쓰는 치환값 이름(sms_templates.placeholders 칸) — 덩어리 이름도 같이 적는다. */
export const QUOTE_PLACEHOLDERS = [
  "leader_name", "event_date", "event_time_ko", "headcount", "group_name", "event_date_full", "event_start", "program_hours", "event_range",
  "unit_price", "base_amount", "lines", "label", "amount", "total", "leader_form_url",
  "deposit", "deposit_suggest", "bank_account", "balance_suggest", "before_d7", "d7_date", "within_d7", "fullpay",
] as const;
