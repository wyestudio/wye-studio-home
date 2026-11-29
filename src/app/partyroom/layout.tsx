import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "../globals.css";
import "./partyroom-page.css";

/*
  파티룸 캘린더 사장님 링크(/partyroom/<링크>)의 껍데기 — 사이트 머리 · 바닥 없이 캘린더만.

  왜 (site) 바깥인가 — 단체 설문(/f/)과 같다
    · 주소 자체가 열쇠다. (site) 레이아웃의 방문 발자취 · GTM · Clarity 에 주소가 넘어가면 안 된다.
    · 별 배경 · 마스코트 커서도 캘린더에는 방해다.
  ⚠️ noindex + no-referrer. 응답 헤더로도 next.config.ts 가 한 번 더 건다.
*/
const suit = localFont({
  src: "../(site)/fonts/SUIT-Variable.woff2",
  variable: "--font-suit",
  display: "swap",
});

const wyeSymbols = localFont({
  src: "../(site)/fonts/WyeSymbols-Variable.woff2",
  variable: "--font-symbols",
  display: "swap",
  weight: "100 900",
  preload: false,
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "파티룸 캘린더",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export const viewport: Viewport = { themeColor: "#f5f6f8", colorScheme: "light" };

export default function PartyroomLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${suit.variable} ${wyeSymbols.variable} h-full antialiased`}>
      <body className="min-h-full">
        <div className="partyroom-shell mx-auto min-h-screen w-full max-w-4xl px-4 py-6">{children}</div>
      </body>
    </html>
  );
}
