import {
  OPTION,
  addDays,
  addMinutes,
  durationLabel,
  weekdayOf,
  type Quote,
  type QuoteOptions,
} from "@/lib/groupPricing";

/*
  단체 예상 견적서(PDF)에 들어갈 내용 — 회사 결재용(2026-10-26 대표님).

  ⚠️ 품목 이름은 사이트 표현(레크리에이션 · 캐릭터 꾸미기 · 애프터파티)이 아니라 결재 서류에 맞는
     공식 표현으로 쓴다. 단, 실제 제공 내용과 다른 성격으로 바꿔 부르지 않는다(교육 · 세미나 등) —
     회사가 비용 처리할 때 품목이 실제 용도와 맞아야 한다. 세금계산서 품목도 이 이름에 맞춘다.
  ⚠️ 금액은 신청 시점의 견적(groupPricing.calcQuote)을 그대로 쓴다. 합계는 부가세 포함이다(대표님).
     관리자의 예약확인서(confirmationDocument.ts)는 확정 정산을 쓰고, 품목 이름은 여기 것을 같이 쓴다.
*/

/**
 * 공급자 — 사업자등록증 기준. 사업자등록증의 사업장 소재지(자택)는 넣지 않는다.
 * address 는 사이트 푸터와 같은 주소다 — 예약확인서에만 적는다(2026-12-10 대표님).
 */
export const SUPPLIER = {
  regNo: "820-04-03772",
  name: "우주이스케이프",
  owner: "김시온",
  address: "서울특별시 관악구 낙성대로 2 4층",
  email: "wouldyouescape@gmail.com",
  kakao: "카카오톡 채널 「우주이스케이프」",
} as const;

/** 행사명 — 서류에 적는 공식 이름. */
export const PROGRAM_NAME = "단체 팀빌딩 프로그램 (팀 대항 방탈출형, 단독 진행)";
/** 기본 프로그램 품목의 포함 내역. */
export const PROGRAM_INCLUDES = "진행 인력 3명, 행사 공간 단독 대관, 다과, 기념품, 단체 사진 촬영 포함";

/** 기본 프로그램 품목 이름 — '단체 팀빌딩 프로그램 운영 (1인, 3시간)', 학생가면 '(1인, 학생, 3시간)'. */
export function programRowName(minutes: number, tag?: string): string {
  return `단체 팀빌딩 프로그램 운영 (1인, ${tag ? `${tag}, ` : ""}${durationLabel(minutes)})`;
}

export const VENUE_ADDRESS = "서울특별시 광진구 아차산로51길 74-1 지하1층";

export type QuoteDocMode = "basic" | "detail";

export type QuoteDocInput = {
  id: string;
  quote: Quote;
  options: QuoteOptions;
  headcount: number;
  date: string;
  time: string;
  organizerName: string;
  groupName: string | null;
  contact: string;
};

export type QuoteDocRow = { name: string; desc: string; qty: string; unit: number; amount: number };

/**
 * 옵션 품목 줄 — 견적서와 예약확인서가 같이 쓴다(세금계산서 품목도 이 이름이다).
 * 뒷정리는 넘겨받은 값 그대로 본다 — 애프터파티 없이 뒷정리만 남지 않게 하는 건 부르는 쪽 몫이다.
 */
export function optionDocRows(o: QuoteOptions): QuoteDocRow[] {
  const rows: QuoteDocRow[] = [];
  if (!o.icebreaking) {
    const v = -OPTION.icebreaking.discount;
    rows.push({ name: "오프닝 세션 제외", desc: `${OPTION.icebreaking.minutes}분 단축`, qty: "1", unit: v, amount: v });
  }
  if (o.character) {
    const v = OPTION.character.price;
    rows.push({ name: "프로그램 맞춤 콘텐츠 제작", desc: "참가자 캐릭터 제작", qty: "1", unit: v, amount: v });
  }
  if (o.afterPartyHours > 0) {
    const v = OPTION.afterParty.hourly;
    rows.push({
      name: "행사 공간 연장 이용",
      desc: "프로그램 종료 후 연장",
      qty: `${o.afterPartyHours}시간`,
      unit: v,
      amount: v * o.afterPartyHours,
    });
  }
  if (o.cleanup) {
    const v = OPTION.cleanup.price;
    rows.push({ name: "행사 후 정리 서비스", desc: "", qty: "1", unit: v, amount: v });
  }
  return rows;
}

/** 견적 유효기간 — 발행일로부터 30일(2026-12-10 대표님). 직인이 찍힌 견적서가 요금이 바뀐 뒤에도 쓰이지 않게. */
export const QUOTE_VALID_DAYS = 30;

export type QuoteDoc = {
  number: string;
  issuedAt: string;
  /** 발행일 + 30일 — 「○년 ○월 ○일까지」 */
  validUntil: string;
  recipient: string;
  organizerName: string;
  contact: string;
  eventDate: string;
  eventTime: string;
  headcount: number;
  total: number;
  totalWords: string;
  supply: number;
  vat: number;
  deposit: number;
  balance: number;
  rows: QuoteDocRow[];
};

const DIGITS = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
const SMALL = ["", "십", "백", "천"];
const BIG = ["", "만", "억", "조"];

/** 735000 → '칠십삼만오천'. 수표 관례처럼 '일십' 이 아니라 '십' 으로 읽는다. */
export function koreanAmount(n: number): string {
  if (n === 0) return "영";
  let out = "";
  let group = 0;
  while (n > 0) {
    const chunk = n % 10000;
    if (chunk > 0) {
      let s = "";
      String(chunk)
        .padStart(4, "0")
        .split("")
        .forEach((ch, i) => {
          const d = Number(ch);
          if (d === 0) return;
          const pos = 3 - i;
          s += (d === 1 && pos > 0 ? "" : DIGITS[d]) + SMALL[pos];
        });
      out = s + BIG[group] + out;
    }
    n = Math.floor(n / 10000);
    group++;
  }
  return out;
}

const DAY = ["일", "월", "화", "수", "목", "금", "토"];

/** '2026-12-01' → '2026년 12월 1일' */
export function longDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** '2026-12-01' → '2026년 12월 1일(화)' */
export function longDateWithDay(ymd: string): string {
  return `${longDate(ymd)}(${DAY[weekdayOf(ymd)]})`;
}

export function buildQuoteDoc(input: QuoteDocInput, issuedYmd: string, mode: QuoteDocMode): QuoteDoc | null {
  const { quote, options: o, headcount } = input;
  if (quote.total == null || quote.unit == null) return null;

  const total = quote.total;
  const supply = Math.round(total / 1.1);
  const deposit = quote.deposit ?? 0;
  const playMinutes = quote.minutes + o.afterPartyHours * 60;

  const detail: QuoteDocRow[] = [
    {
      name: programRowName(quote.minutes),
      desc: PROGRAM_INCLUDES,
      qty: `${headcount}명`,
      unit: quote.unit,
      amount: quote.unit * headcount,
    },
    ...optionDocRows(o),
  ];

  // 품목 합이 견적 합계와 다르면 서류가 틀린 것이다 — 만들지 않는다.
  if (detail.reduce((s, r) => s + r.amount, 0) !== total) return null;

  // 기본형도 1인 단가 × 인원으로 적는다 — 결재 서류는 "한 사람에 얼마" 를 먼저 본다(2026-11-04 대표님).
  // 옵션 금액은 인원으로 나누면 원 단위가 떨어지지 않으므로 한 줄로 따로 둔다.
  const optionsAmount = total - quote.unit * headcount;
  const basic: QuoteDocRow[] = [
    {
      name: "단체 팀빌딩 프로그램 (1인)",
      desc: "진행 인력, 공간 대관 포함",
      qty: `${headcount}명`,
      unit: quote.unit,
      amount: quote.unit * headcount,
    },
  ];
  if (optionsAmount !== 0) {
    basic.push({
      name: "선택 옵션 일체",
      desc: detail.slice(1).map((r) => r.name).join(", "),
      qty: "1",
      unit: optionsAmount,
      amount: optionsAmount,
    });
  }

  return {
    number: `WYE-G-${issuedYmd.replace(/-/g, "")}-${input.id.slice(0, 4).toUpperCase()}`,
    issuedAt: longDate(issuedYmd),
    validUntil: longDate(addDays(issuedYmd, QUOTE_VALID_DAYS)),
    recipient: input.groupName?.trim() || input.organizerName,
    organizerName: input.organizerName,
    contact: input.contact,
    eventDate: longDateWithDay(input.date),
    eventTime: `${input.time}~${addMinutes(input.time, playMinutes)}, 총 ${durationLabel(playMinutes)}`,
    headcount,
    total,
    totalWords: `일금 ${koreanAmount(total)}원정`,
    supply,
    vat: total - supply,
    deposit,
    balance: total - deposit,
    rows: mode === "basic" ? basic : detail,
  };
}
