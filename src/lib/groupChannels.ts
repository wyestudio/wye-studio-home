/**
 * 단체 유입 경로 — 단체 신청이 어디서 들어왔는지를 다섯 채널로 묶고, 채널마다 "더 투자할지" 를 판단할 숫자를 만든다
 * (2026-12-08 대표님 — 「앞으로 어느 매체에 시간을 들일지 정하는 화면」).
 *
 * 재료는 DB 함수 admin_group_channels 가 돌려준다(supabase/migrations/20261208112628_group_channels.sql).
 * 채널 규칙 · 판단 기준은 여기서만 정한다 — 기준을 바꿀 때 DB 를 다시 올리지 않게(admin_group_leads 와 같은 방식).
 *
 * 신청 하나의 채널은 세 재료를 이 순서로 본다. 앞의 것이 「출처 모름」 이면 다음 것을 본다.
 *   ① 방문 기록의 **처음 들어온 곳**(first_src) — 2026-11-04 부터만 있다
 *   ② 신청서에 담긴 추적값(utm_source → referrer 호스트)
 *   ③ 모임장 신청서의 「어떻게 알게 되셨나요」 답
 * 셋 다 모르면 「출처 모름」. 주소를 직접 쳤거나, 추적값이 안 붙는 메신저 링크로 왔다는 뜻이다.
 *
 * 검색어는 DB 어디에도 없다(네이버 · 구글이 검색어를 넘기지 않는다). 모임장 신청서의 「검색어」 답과 손님이 쓰는 말로 추린
 * 블로그 제목 후보(KEYWORD_PLAN)를 싣고, 실제로 답에 나온 말은 그 옆에 건수로 표시한다.
 */

export type ChannelKey = "search" | "instagram" | "chatgpt" | "word" | "unknown";

export const CHANNEL_KEYS: ChannelKey[] = ["search", "instagram", "chatgpt", "word", "unknown"];

export const CHANNELS: Record<ChannelKey, { label: string; sub: string; todo: string[] }> = {
  search: {
    label: "검색",
    sub: "네이버 검색 · 블로그 · 플레이스 · 구글",
    todo: ["아래 검색어로 블로그 글을 올린다 — 글 하나에 검색어 하나", "네이버 플레이스에 「단체 · 워크숍」 사진과 문구를 올린다", "단체 페이지(/group) 제목 · 설명에 1순위 검색어를 넣는다"],
  },
  instagram: {
    label: "인스타그램",
    sub: "프로필 링크 · 릴스 · 피드",
    todo: ["프로필 링크를 단체 페이지로 바꾸거나 단체용 링크를 하나 더 둔다", "단체 행사 현장 릴스를 올린다(개인 손님 말고 단체 결정자가 보는 장면)", "릴스 · 피드마다 utm 링크(유입경로 링크)를 붙여 어느 글이 먹혔는지 본다"],
  },
  chatgpt: {
    label: "ChatGPT",
    sub: "AI 답변 속 링크",
    todo: ["단체 페이지에 가격 · 인원 · 소요 시간을 글자(표)로 분명히 적는다 — AI 가 읽어 답한다", "「서울 단체 방탈출」 류 질문에 우리가 나오는지 ChatGPT 에 직접 물어 확인한다", "후기 · 블로그 글에도 같은 사실(인원 · 가격)을 적어 근거를 늘린다"],
  },
  word: {
    label: "입소문",
    sub: "지인 · 오픈카톡 · 회사 메신저",
    todo: ["행사 끝에 「다음 팀 소개하면 혜택」 안내를 플레이 리포트에 넣는다", "모임장에게 공유하기 쉬운 단체 소개 링크(짧은 주소)를 보낸다", "소개로 왔다는 단체는 신청서에 누가 소개했는지 적게 한다"],
  },
  unknown: {
    label: "출처 모름",
    sub: "주소 직접 입력 · 메신저 링크",
    todo: ["밖에 뿌리는 모든 링크에 utm 을 붙인다(마케팅 › 유입경로 링크)", "모임장 신청서의 「어떻게 알게 되셨나요」 를 꼭 받는다", "신청 뒤 전화 · 카톡으로 물은 경로를 관리자 메모에 적는다"],
  },
};

export type InquiryRow = {
  id: string;
  created_at: string;
  name: string | null;
  headcount: number;
  status: string;
  stage: string;
  source: string;
  cancelled: boolean;
  amount: number | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  referrer: string | null;
  landing_path: string | null;
  leader_channel: string | null;
  leader_channel_other: string | null;
  leader_keyword: string | null;
  first_src: string | null;
  first_at: string | null;
  submit_src: string | null;
  visits: number | null;
  visitor_id: string | null;
};

export type VisitorRow = { src: string; visitors: number; inquired: number };

export type ChannelsData = { inquiries: InquiryRow[]; visitors: VisitorRow[] };

/* ───────── 채널 묶기 ───────── */

/** 방문 기록의 src · utm_source · referrer 호스트 → 채널. 모르는 값은 null(「출처 모름」 과 다르다 — 값이 있는데 분류 못 한 것). */
export function channelOfSrc(src: string | null | undefined): ChannelKey | null {
  if (!src) return null;
  const s = src.trim().toLowerCase();
  if (!s) return null;
  if (s === "직접" || s === "direct" || s === "(direct)") return "unknown";
  if (/naver|google|bing|daum|yahoo|duckduckgo/.test(s)) return "search";
  if (/instagram|^ig$|^ig[_-]|facebook|^fb$|threads/.test(s)) return "instagram";
  if (/chatgpt|openai|perplexity|gemini|claude|copilot/.test(s)) return "chatgpt";
  // 회사 메신저 · 인트라넷 · 카톡 — 누가 링크를 돌렸다는 뜻이라 입소문으로 본다
  if (/slack|teams|microsoft|onecdn|kakao|notion|jandi|dooray|hyosung|intranet/.test(s)) return "word";
  return null;
}

/** referrer 주소 → 호스트("https://m.search.naver.com/..." → "m.search.naver.com") */
export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.trim().match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]+)/i);
  return m ? m[1].toLowerCase() : null;
}

/** 모임장 신청서의 「어떻게 알게 되셨나요」 답(+기타에 적은 말) → 채널 */
export function channelOfAnswer(channel: string | null | undefined, other?: string | null): ChannelKey | null {
  const t = `${channel ?? ""} ${other ?? ""}`.trim().toLowerCase();
  if (!t) return null;
  if (/검색|네이버|구글|블로그|플레이스|카페/.test(t)) return "search";
  if (/인스타|릴스|페이스북|sns|스토리/.test(t)) return "instagram";
  if (/gpt|chatgpt|ai|인공지능/.test(t)) return "chatgpt";
  if (/지인|추천|오픈카톡|카톡|게시판|소모임|동료|회사|친구|소개|메신저/.test(t)) return "word";
  return "unknown";
}

export type Basis = "visit" | "tracking" | "answer" | "none";

export const BASIS_LABEL: Record<Basis, string> = {
  visit: "방문 기록",
  tracking: "신청서 추적값",
  answer: "모임장 답",
  none: "근거 없음",
};

/**
 * 신청 하나의 채널. 방문 기록 → 신청서 추적값 → 모임장 답 순서로 보고, 「출처 모름」 이 아닌 첫 답을 쓴다.
 * 셋 다 「출처 모름」 이거나 비어 있으면 unknown. basis 는 어느 재료로 정했는지(화면의 근거 글자).
 */
export function classifyInquiry(r: InquiryRow): { channel: ChannelKey; basis: Basis } {
  const tries: { basis: Basis; ch: ChannelKey | null }[] = [
    { basis: "visit", ch: channelOfSrc(r.first_src) },
    { basis: "tracking", ch: channelOfSrc(r.utm_source) ?? channelOfSrc(hostOf(r.referrer)) },
    { basis: "answer", ch: channelOfAnswer(r.leader_channel, r.leader_channel_other) },
  ];
  const sure = tries.find((t) => t.ch && t.ch !== "unknown");
  if (sure) return { channel: sure.ch as ChannelKey, basis: sure.basis };
  const any = tries.find((t) => t.ch);
  return { channel: "unknown", basis: any ? any.basis : "none" };
}

/* ───────── 결과 · 금액 ───────── */

export type Outcome = "booked" | "open" | "dropped";

export const OUTCOME_LABEL: Record<Outcome, string> = { booked: "예약", open: "진행 중", dropped: "안 됨" };

const BOOKED_STAGES = new Set(["confirmed", "d7", "d1", "done", "report"]);

/** 예약까지 갔나 — status 가 booked 이거나 단계가 확정 이후면 예약. 취소 · dropped 는 안 됨. 나머지는 진행 중. */
export function outcomeOf(r: Pick<InquiryRow, "status" | "stage" | "cancelled">): Outcome {
  if (r.cancelled || r.status === "dropped") return "dropped";
  if (r.status === "booked" || BOOKED_STAGES.has(r.stage)) return "booked";
  return "open";
}

/**
 * 금액이 비어 있는 예약(견적 없이 전화로 잡은 10월 초 건)에 쓰는 1인 기본가 — 화면에 「추정」 으로 표시한다.
 * 실제 단가는 단체의 금액 탭에 저장되는 total_krw 가 우선이다.
 */
export const FALLBACK_UNIT_KRW = 43_000;

/** 셈에 쓰는 금액. 예약인데 금액이 없으면 인원 × 기본가로 추정한다(estimated = true). 진행 중 · 안 됨은 저장된 금액 그대로(없으면 0). */
export function amountOf(r: Pick<InquiryRow, "amount" | "headcount" | "status" | "stage" | "cancelled">): { krw: number; estimated: boolean } {
  if (r.amount != null && r.amount > 0) return { krw: r.amount, estimated: false };
  if (outcomeOf(r) === "booked") return { krw: r.headcount * FALLBACK_UNIT_KRW, estimated: true };
  return { krw: 0, estimated: false };
}

/* ───────── 채널별 요약 ───────── */

export type ChannelStat = {
  key: ChannelKey;
  /** p_since 이후 단체 페이지를 본 브라우저 수. 방문으로 못 재는 채널(입소문)은 null */
  visitors: number | null;
  inquiries: number;
  booked: number;
  open: number;
  dropped: number;
  /** 예약된 단체의 인원 합 */
  people: number;
  /** 예약된 단체의 금액 합(추정 포함) */
  revenue: number;
  /** 진행 중인 단체의 금액 합 */
  openRevenue: number;
  /** revenue 에 추정 금액이 들어 있나 */
  estimated: boolean;
  /** p_since 이후 들어온 신청 · 그중 예약 — 방문(visitors)과 같은 기간이라 퍼널로 읽는다 */
  recentInquiries: number;
  recentBooked: number;
};

export function emptyStat(key: ChannelKey): ChannelStat {
  return { key, visitors: key === "word" ? null : 0, inquiries: 0, booked: 0, open: 0, dropped: 0, people: 0, revenue: 0, openRevenue: 0, estimated: false, recentInquiries: 0, recentBooked: 0 };
}

export function channelStats(data: ChannelsData, sinceMs: number): Record<ChannelKey, ChannelStat> {
  const out = Object.fromEntries(CHANNEL_KEYS.map((k) => [k, emptyStat(k)])) as Record<ChannelKey, ChannelStat>;
  for (const v of data.visitors) {
    const k = channelOfSrc(v.src) ?? "unknown";
    const s = out[k];
    s.visitors = (s.visitors ?? 0) + v.visitors;
  }
  for (const r of data.inquiries) {
    const s = out[classifyInquiry(r).channel];
    const o = outcomeOf(r);
    const a = amountOf(r);
    s.inquiries++;
    if (o === "booked") {
      s.booked++;
      s.people += r.headcount;
      s.revenue += a.krw;
      if (a.estimated) s.estimated = true;
    } else if (o === "open") {
      s.open++;
      s.openRevenue += a.krw;
    } else s.dropped++;
    if (Date.parse(r.created_at) >= sinceMs) {
      s.recentInquiries++;
      if (o === "booked") s.recentBooked++;
    }
  }
  return out;
}

export type Verdict = { tone: "confirm" | "brand" | "wait" | "idle"; label: string; why: string };

/**
 * 채널마다 「다음에 무엇을 할지」 한 줄. 숫자로만 정한다.
 *   확대: 예약 매출의 30% 이상을 낸 채널   · 유지 · 전환: 방문은 많은데 예약으로 거의 안 이어진 채널
 *   실험 확대: 아직 적지만 예약을 낸 채널   · 장치 만들기(입소문) · 측정 고치기(출처 모름)
 */
export function verdictOf(s: ChannelStat, all: Record<ChannelKey, ChannelStat>): Verdict {
  const totalRevenue = CHANNEL_KEYS.reduce((n, k) => n + all[k].revenue, 0);
  const totalBooked = CHANNEL_KEYS.reduce((n, k) => n + all[k].booked, 0);
  const share = totalRevenue ? s.revenue / totalRevenue : 0;
  const per = s.booked ? Math.round(s.revenue / s.booked) : 0;
  if (s.key === "unknown") {
    return { tone: "idle", label: "측정 고치기", why: `${s.inquiries}곳이 어디서 왔는지 모릅니다. 이 몫이 줄어야 다른 채널의 숫자를 믿을 수 있습니다.` };
  }
  if (s.key === "word") {
    return { tone: "wait", label: "장치 만들기", why: `${s.inquiries}곳 중 ${s.booked}곳이 예약했습니다. 소개로 온 단체는 거의 예약까지 가니, 소개가 더 나오게 하는 장치가 필요합니다.` };
  }
  if (s.booked > 0 && share >= 0.3) {
    return { tone: "confirm", label: "확대", why: `예약 매출의 ${Math.round(share * 100)}%(${s.booked}곳 · 건당 ${manwon(per)})를 냈습니다. 지금 가장 잘 되는 길이라 시간을 더 들일 가치가 있습니다.` };
  }
  if ((s.visitors ?? 0) >= 50 && s.booked <= Math.max(1, totalBooked * 0.1)) {
    return { tone: "brand", label: "유지 · 단체용으로 전환", why: `단체 페이지 방문은 ${s.visitors}명인데 예약은 ${s.booked}곳입니다. 사람은 오는데 단체 결정자가 아닙니다 — 단체를 겨냥한 내용으로 바꿔 봅니다.` };
  }
  if (s.booked > 0) {
    return { tone: "wait", label: "실험 확대", why: `아직 ${s.inquiries}곳 신청 · ${s.booked}곳 예약이지만 건당 ${manwon(per)}입니다. 돈이 거의 안 드는 채널이라 작게 더 해 봅니다.` };
  }
  return { tone: "idle", label: "지켜보기", why: `${s.inquiries}곳이 신청했지만 아직 예약이 없습니다. 몇 건 더 쌓인 뒤 다시 봅니다.` };
}

/** 1,306만원 · 62만원 — 만원 단위, 억은 그대로 만 단위 쉼표. 0 이면 "0원". */
export function manwon(krw: number): string {
  if (!krw) return "0원";
  const man = Math.round(krw / 10_000);
  if (man === 0) return `${krw.toLocaleString("ko-KR")}원`;
  return `${man.toLocaleString("ko-KR")}만원`;
}

/* ───────── 월별 ───────── */

const KST_MS = 9 * 3600_000;

/** "2026-12" */
export function monthKeyOf(iso: string): string {
  return new Date(Date.parse(iso) + KST_MS).toISOString().slice(0, 7);
}

export type MonthRow = { key: string; label: string; total: number; byChannel: Record<ChannelKey, number> };

/** 신청을 월별 · 채널별로 센다. 최근 달이 먼저. 이번 달은 "12월 (1~9일)" 로 아직 진행 중임을 보인다. */
export function monthRows(data: ChannelsData, nowMs: number): MonthRow[] {
  const map = new Map<string, MonthRow>();
  const nowKst = new Date(nowMs + KST_MS);
  const thisKey = nowKst.toISOString().slice(0, 7);
  for (const r of data.inquiries) {
    const key = monthKeyOf(r.created_at);
    let row = map.get(key);
    if (!row) {
      const month = Number(key.slice(5, 7));
      const label = key === thisKey ? `${month}월 (1~${nowKst.getUTCDate()}일)` : `${month}월`;
      row = { key, label, total: 0, byChannel: Object.fromEntries(CHANNEL_KEYS.map((k) => [k, 0])) as Record<ChannelKey, number> };
      map.set(key, row);
    }
    row.total++;
    row.byChannel[classifyInquiry(r).channel]++;
  }
  return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
}

/* ───────── 검색어 ───────── */

export type KeywordKind = "actual" | "customer" | "guess";

export const KEYWORD_KIND_LABEL: Record<KeywordKind, string> = {
  actual: "실제 검색어",
  customer: "고객이 쓰는 말",
  guess: "검색량 가정",
};

export type KeywordPlan = { priority: 1 | 2 | 3; text: string; kind: KeywordKind; why: string };

/**
 * 블로그 · 플레이스에 넣을 검색어 후보(2026-12-08 신청서 답 3건 + 손님이 신청서 · 상담에서 쓰는 말로 추림).
 * 「실제 검색어」 는 모임장이 신청서에 적은 말 그대로. 「고객이 쓰는 말」 은 신청서의 모임 성격 · 목적에 나온 말을 검색어로 바꾼 것.
 * 「검색량 가정」 은 사람들이 그렇게 찾을 거라는 추측 — 서치어드바이저로 확인되면 올리거나 지운다.
 */
export const KEYWORD_PLAN: KeywordPlan[] = [
  { priority: 1, text: "단체 방탈출", kind: "actual", why: "모임장 답에 가장 많이 나온 말. 단체 페이지 제목에 그대로 넣는다" },
  { priority: 1, text: "회사 워크숍 방탈출", kind: "customer", why: "예약한 단체의 절반이 회사 팀 · 워크숍" },
  { priority: 1, text: "송년회 장소 추천 20명", kind: "customer", why: "11~12월 신청의 목적 칸에 「송년회 · 연말」 이 가장 많다" },
  { priority: 2, text: "팀빌딩 프로그램 서울", kind: "customer", why: "회사 담당자가 쓰는 말. 방탈출을 모르는 사람도 찾는다" },
  { priority: 2, text: "회식 대신 할 만한 것", kind: "customer", why: "「술 말고」 를 찾는 팀장 · 총무가 쓰는 말" },
  { priority: 2, text: "방탈출 단독 대관", kind: "customer", why: "20명 넘는 단체가 찾는 조건. 우리는 통째로 빌려 준다" },
  { priority: 2, text: "구의 단체 연말행사 · 건대 단체 모임 장소", kind: "actual", why: "모임장 답에 나온 동네 이름. 플레이스 · 지역 블로그에 쓴다" },
  { priority: 3, text: "창립기념일 행사 장소", kind: "customer", why: "회사 행사 담당자의 말. 건수는 적지만 인원이 크다" },
  { priority: 3, text: "소모임 방탈출 · 모임 정모 장소", kind: "customer", why: "소모임 · 오픈카톡으로 온 모임들이 쓰는 말" },
  { priority: 3, text: "10명 이상 방탈출 · 20명 방탈출", kind: "guess", why: "인원 숫자로 찾을 거라는 추측. 서치어드바이저로 확인 뒤 올린다" },
];

/** 모임장이 신청서에 적은 검색어를 모아 센다(같은 말은 합친다). 많이 나온 순. */
export function actualKeywords(data: ChannelsData): { text: string; n: number }[] {
  const map = new Map<string, number>();
  for (const r of data.inquiries) {
    const t = r.leader_keyword?.trim();
    if (!t) continue;
    map.set(t, (map.get(t) ?? 0) + 1);
  }
  return [...map.entries()].map(([text, n]) => ({ text, n })).sort((a, b) => b.n - a.n || a.text.localeCompare(b.text, "ko"));
}

/* ───────── 단체별 줄 ───────── */

export type GroupLine = {
  id: string;
  createdAt: string;
  name: string;
  headcount: number;
  channel: ChannelKey;
  basis: Basis;
  outcome: Outcome;
  krw: number;
  estimated: boolean;
  /** "처음 naver → 신청 때 직접 · 3번 방문" 같은 경로 한 줄 */
  trail: string;
  leaderAnswer: string | null;
  visitorId: string | null;
};

/** 화면에 보이는 src 이름 — 호스트는 그대로, 비었으면 「직접」 */
export function srcLabel(src: string | null | undefined): string {
  if (!src) return "직접";
  return src.replace(/^www\./, "");
}

export function groupLines(data: ChannelsData): GroupLine[] {
  return data.inquiries.map((r) => {
    const { channel, basis } = classifyInquiry(r);
    const a = amountOf(r);
    const parts: string[] = [];
    if (r.first_src) {
      parts.push(`처음 ${srcLabel(r.first_src)}`);
      if (r.submit_src && r.submit_src !== r.first_src) parts.push(`신청 때 ${srcLabel(r.submit_src)}`);
      if (r.visits && r.visits > 1) parts.push(`${r.visits}번 방문`);
    } else if (r.utm_source || r.referrer) {
      parts.push(`추적값 ${r.utm_source ?? hostOf(r.referrer) ?? ""}`.trim());
    } else if (r.source === "manual") {
      parts.push("관리자가 직접 등록");
    } else {
      parts.push("방문 기록 없음");
    }
    const leaderAnswer = r.leader_channel ? (r.leader_channel_other ? `${r.leader_channel} · ${r.leader_channel_other}` : r.leader_channel) : null;
    return {
      id: r.id,
      createdAt: r.created_at,
      name: r.name?.trim() || "이름 없는 단체",
      headcount: r.headcount,
      channel,
      basis,
      outcome: outcomeOf(r),
      krw: a.krw,
      estimated: a.estimated,
      trail: parts.join(" · "),
      leaderAnswer,
      visitorId: r.visitor_id,
    };
  });
}
