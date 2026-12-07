import type { TemplateBlocks, TemplateVars } from "@/lib/messageTemplate";

/**
 * 슬랙에 넣는 손님 입력의 < > & 를 바꾼다 ← 그대로 두면 이름 칸에 `<https://evil|입금확인>` 을
 * 적어 운영 채널에 진짜처럼 보이는 링크를 띄우거나 `<!channel>` 로 전원을 호출할 수 있다.
 * 운영자가 어드민에서 쓴 템플릿 본문은 건드리지 않고 **채워 넣는 값만** 바꾼다.
 */
export const slackEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slackEscVars(vars: TemplateVars): TemplateVars {
  return Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, slackEsc(String(v ?? ""))]));
}

export function slackEscBlocks(blocks: TemplateBlocks): TemplateBlocks {
  return Object.fromEntries(Object.entries(blocks).map(([k, rows]) => [k, rows.map(slackEscVars)]));
}
