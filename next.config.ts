import type { NextConfig } from "next";
import { BROCHURE_PDF_NAME } from "./src/lib/groupBrochure";

const nextConfig: NextConfig = {
  // 응답에 "x-powered-by: Next.js" 를 싣지 않는다 ← 공격자에게 쓰는 프레임워크를 알려줄 이유가 없다.
  poweredByHeader: false,
  // ⚠️ 서버 액션 호출 로그를 끈다. 켜 두면 개발 서버가 인자를 그대로 터미널에 찍는데,
  //    신청·조회·코드네임 액션은 전화번호를 인자로 받는다. 실제로 이전 개발 로그에
  //    고객 번호가 평문으로 남아 있었다. 코드에서 phone_enc/phone_hash 로 암호화해도
  //    로그로 새면 의미가 없다. (Next 16 의 logging.serverFunctions)
  logging: {
    serverFunctions: false,
  },

  // BAR-O 용 QR 그림 API 가 로고를 디스크에서 읽는다. public/ 파일은 서버 함수에 저절로 실리지 않는다(src/lib/qrPng.ts).
  outputFileTracingIncludes: {
    "/api/baro-sessions/qr": ["./public/logo-black.png", "./public/season/christmas/qr-logo-santa.png"],
  },

  experimental: {
    serverActions: {
      // 포스터 업로드가 서버 액션으로 간다. 기본 1MB 라 2~3MB 짜리 포스터가
      // "Body exceeded 1 MB limit" 로 막혔다(500). 버킷 제한(5MB)에 맞춘다.
      // 여유를 조금 둬야 multipart 부가 데이터까지 들어간다.
      bodySizeLimit: "6mb",
    },
  },

  images: {
    // 변환한 이미지를 31일 동안 다시 만들지 않는다. 기본 4시간이면 같은 사진을 4시간마다 다시
    // 변환해 무료 한도(한 달 5,000건)에 가까워진다 — Supabase 가 `no-cache` 를 내려 그 값이 그대로 쓰인다.
    // ⚠️ 그래서 같은 주소로 이미지를 덮어쓰면 최대 31일 옛 이미지가 나간다. 새 이름으로 올린다(wye-customer-facing).
    minimumCacheTTL: 2678400,
    remotePatterns: [
      {
        // 테마 포스터는 Supabase Storage(theme-assets 버킷)에 올라간다.
        // 호스트를 명시하지 않으면 Next/Image 가 외부 이미지를 거부한다.
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },

  async redirects() {
    return [
      {
        // 프리오픈 회차 URL 은 이미 SNS·문자에 배포돼 있다. 주소를 살려두고
        // 테마 페이지로 넘겨 SEO 점수를 한 URL 에 모은다.
        source: "/sessions/0829-meeting",
        destination: "/themes/baotalchul",
        permanent: true,
      },
      {
        source: "/sessions/0829-dating",
        destination: "/themes/baotalchul",
        permanent: true,
      },
      {
        // 옛 신청 페이지(`/sessions/[slug]/apply`)는 2026-09-30 에 지웠다.
        // 두 회차 모두 closed 라 화면이 "마감되었습니다"만 띄우고 있었고, 그 안에서
        // 부르던 구 submit_application 계열은 anon 권한을 이미 회수했다.
        // 주소는 위 두 줄과 같은 이유로 살려 둔다 — 이미 SNS·문자에 나간 URL 이다.
        source: "/sessions/0829-meeting/apply",
        destination: "/themes/baotalchul",
        permanent: true,
      },
      {
        source: "/sessions/0829-dating/apply",
        destination: "/themes/baotalchul",
        permanent: true,
      },
      {
        // 후기 페이백 안내 페이지용 짧은 링크.
        source: "/review.go",
        destination: "/review-guide",
        permanent: false,
      },
      {
        // 인스타그램 프로필에는 UTM 파라미터가 붙은 URL을 그대로 노출하지 않기 위해
        // 짧은 링크(/ig.go)를 걸어두고 실제 목적지로 리다이렉트한다.
        source: "/ig.go",
        destination:
          "/contents?utm_source=instagram&utm_medium=profile&utm_campaign=preopening",
        permanent: false,
      },
      {
        // 인스타그램 게시물(소개팅 회차)용 짧은 링크.
        source: "/ig-dating.go",
        destination:
          "/themes/baotalchul?utm_source=instagram&utm_medium=post&utm_campaign=0829_dating",
        permanent: false,
      },
      {
        // 인스타그램 게시물(모임 회차)용 짧은 링크.
        source: "/ig-meeting.go",
        destination:
          "/themes/baotalchul?utm_source=instagram&utm_medium=post&utm_campaign=0829_meeting",
        permanent: false,
      },
      {
        // 당근마켓 프로필에는 UTM 파라미터가 붙은 URL을 그대로 노출하지 않기 위해
        // 짧은 링크(/dg.go)를 걸어두고 실제 목적지로 리다이렉트한다.
        source: "/dg.go",
        destination:
          "/contents?utm_source=daangn&utm_medium=profile&utm_campaign=preopening",
        permanent: false,
      },
      {
        // 당근마켓 게시물(소개팅 회차)용 짧은 링크.
        source: "/dg-dating.go",
        destination:
          "/themes/baotalchul?utm_source=daangn&utm_medium=post&utm_campaign=0829_dating",
        permanent: false,
      },
      {
        // 당근마켓 게시물(모임 회차)용 짧은 링크.
        source: "/dg-meeting.go",
        destination:
          "/themes/baotalchul?utm_source=daangn&utm_medium=post&utm_campaign=0829_meeting",
        permanent: false,
      },
      {
        // 유튜브 프로필/채널 기본 링크.
        source: "/yt.go",
        destination:
          "/contents?utm_source=youtube&utm_medium=profile&utm_campaign=channel",
        permanent: false,
      },
      {
        // 유튜브 쇼츠용 짧은 링크.
        source: "/yt-shorts.go",
        destination:
          "/contents?utm_source=youtube&utm_medium=shorts&utm_campaign=content",
        permanent: false,
      },
      {
        // 유튜브 영상(소개팅 회차)용 짧은 링크.
        source: "/yt-dating.go",
        destination:
          "/themes/baotalchul?utm_source=youtube&utm_medium=video&utm_campaign=0829_dating",
        permanent: false,
      },
      {
        // 유튜브 영상(모임/비소개팅 회차)용 짧은 링크.
        source: "/yt-meeting.go",
        destination:
          "/themes/baotalchul?utm_source=youtube&utm_medium=video&utm_campaign=0829_meeting",
        permanent: false,
      },
      {
        // 소모임 앱 단체 제휴용 짧은 링크. 단체방·운영자에게 DM 으로 보내므로
        // 전달 방식은 utm_content=dm 에 담고, 매체는 WYE-89 1.1 의 social 을 쓴다
        // (규칙 밖 값을 쓰면 GA4 가 '미분류' 로 집계한다).
        source: "/somoim-group.go",
        destination:
          "/themes/baotalchul?utm_source=somoim&utm_medium=social&utm_campaign=2609_group_open&utm_content=dm",
        permanent: false,
      },
      {
        // 오픈카톡 단체 제휴용 짧은 링크.
        source: "/okt-group.go",
        destination:
          "/themes/baotalchul?utm_source=openkakao&utm_medium=social&utm_campaign=2609_group_open&utm_content=dm",
        permanent: false,
      },
      {
        // 틱톡 프로필용 짧은 링크.
        source: "/tiktok.go",
        destination:
          "/contents?utm_source=tiktok&utm_medium=profile&utm_campaign=content",
        permanent: false,
      },
      {
        // 틱톡 영상용 짧은 링크.
        source: "/tiktok-video.go",
        destination:
          "/contents?utm_source=tiktok&utm_medium=video&utm_campaign=content",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        // 모든 응답의 기본 보안 헤더(2026-12-07 보안 점검). 경로별 규칙은 아래에 두어 같은 이름을 덮어쓴다
        // (Next 는 같은 헤더가 여러 규칙에 걸리면 **뒤의 것**을 쓴다).
        //   · frame-ancestors / X-Frame-Options: 다른 사이트가 우리 화면(특히 어드민)을 iframe 에 몰래
        //     띄워 클릭을 유도하지 못하게. 우리가 남의 것을 iframe 으로 띄우는 것(GTM · 명찰 제작기)과는 무관하다
        //   · nosniff: 이미지라고 받은 파일을 브라우저가 스크립트로 추측해 실행하지 않게
        //   · Permissions-Policy: 카메라 · 마이크 · 위치를 쓰는 화면이 없다 — 끼어든 스크립트도 못 쓰게
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
      {
        // 단체 예약 공개 폼(/f/<코드>) — 주소가 곧 열쇠다(관리자 개편 5단계).
        //   · 검색엔진이 색인하지 않게(X-Robots-Tag)
        //   · 폼에서 다른 곳으로 나갈 때 주소가 referrer 로 새지 않게(no-referrer)
        //   · 브라우저 · 중간 캐시가 답이 실린 화면을 보관하지 않게(no-store)
        source: "/f/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      {
        // 파티룸 캘린더 사장님 링크(/partyroom/<링크>) · 구독 주소 — /f/ 와 같은 이유(주소가 곧 열쇠다, 2026-11-29)
        source: "/partyroom/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      {
        source: "/api/partyroom/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        // 브라우저가 이 도메인에는 앞으로 항상 HTTPS로만 접속하도록 강제(평문 HTTP로의
        // 다운그레이드/중간자 공격 방지). Vercel이 TLS 자체는 이미 기본 제공하지만,
        // HSTS 헤더는 별도로 명시해야 브라우저가 이 정책을 기억한다.
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
        ],
      },
      {
        // 단체 소개서(PDF · 슬라이드 그림)는 /group 에서 보여 주되 검색에는 내보내지 않는다
        // (2026-11-24 대표님). 기업 로고가 들어 있고, 요금이 바뀌면 옛 소개서가 검색에 남는다.
        // ⚠️ robots.txt 로 막지 않는다 — 막으면 구글이 이 헤더를 못 읽어 주소만 색인될 수 있다.
        // ⚠️ 그림을 next/image 최적화(/_next/image)로 내보내면 이 헤더가 안 붙는다 — 원본 주소로 쓴다.
        source: "/group/brochure-:edition/:file*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noimageindex" }],
      },
      {
        // 소개서 PDF 는 브라우저에서 먼저 열리고(inline), 저장할 때는 우리가 정한 이름으로 저장된다.
        // 헤더 값은 ASCII 만 되므로 한글 이름은 filename*(RFC 5987)로, filename 은 영문 대체 이름이다.
        // 이름의 근거 · Safari 차이는 src/lib/groupBrochure.ts 의 BROCHURE_PDF_NAME.
        source: "/group/brochure-:edition/:file(.*\\.pdf)",
        headers: [
          {
            key: "Content-Disposition",
            value: `inline; filename="wouldyouescape-brochure.pdf"; filename*=UTF-8''${encodeURIComponent(BROCHURE_PDF_NAME)}`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
