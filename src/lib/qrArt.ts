/**
 * 폼 링크 QR 의 모양 — 어드민 화면(FormQr.tsx, 캔버스)과 BAR-O 용 그림 API(/api/baro-sessions/qr, SVG → PNG)가
 * **같은 계산을 쓴다.** 그리는 법을 두 군데 두면 시안이 바뀔 때 한쪽만 고쳐 현장 QR 과 홈페이지 QR 이 달라진다.
 *
 * 모양: 점은 둥근 네모, 세 귀퉁이의 큰 네모(위치 찾기 무늬)는 둥근 테두리, 가운데에 로고(2026-11-27 대표님 시안).
 *   · 평소 로고는 가운데 네모 자리(전체의 약 8%)를 비운다.
 *   · 산타 로고는 네모 자리를 비우지 않고 **로고 모양을 따라** 그 둘레의 점만 비운다(2026-11-29 시안).
 * 가운데를 비워도 읽히는 이유: 오류 복원 수준을 가장 높게(H — 30% 까지 가려져도 복원) 만든다. 산타 로고가 덮는 점은 약 13%.
 *
 * ⚠️ 순수 계산만 둔다(브라우저 · 서버 어느 쪽 API 도 쓰지 않는다). 클라이언트 화면도 import 하니 감출 값을 적지 않는다.
 */

export const QR_SIZE = 1024; // 그림의 한 변(px). 인쇄해도 깨지지 않을 크기.
const QUIET = 3; // 바깥 여백(점 단위). 스캐너가 QR 의 끝을 알아보는 데 필요하다.

/** 로고 그림(public/ 기준 경로)과 원본 크기. 그림을 바꾸면 크기도 같이 고친다. */
export const QR_LOGO = { src: "/logo-black.png", width: 860, height: 600 };
/** 12월 로고 — 대표님 시안에서 떼어 낸 픽셀 그림(모자 · 별 · 점까지 한 장, 바탕 투명). */
export const QR_SANTA_LOGO = { src: "/season/christmas/qr-logo-santa.png", width: 490, height: 444 };
/** 산타 로고의 폭 — 점(모듈) 영역 폭 대비. 시안 비율 그대로. */
const SANTA_LOGO_WIDTH = 0.42;

export type QrMatrix = { size: number; get: (r: number, c: number) => number };
/** 그림의 한 점이 칠해졌는가. u · v 는 그림 안 위치(0 이상 1 미만). */
export type AlphaAt = (u: number, v: number) => boolean;

export type QrRect = { x: number; y: number; w: number; h: number; r: number; fill: "#000000" | "#ffffff" };
export type QrArt = { size: number; rects: QrRect[]; logo: { src: string; x: number; y: number; w: number; h: number } };

/**
 * QR 하나를 네모 목록 + 로고 자리로 바꾼다. 그리는 쪽은 흰 바탕 위에 rects 를 순서대로 칠하고 logo 를 얹는다.
 * santaAlpha 를 주면 산타 로고(로고 모양을 따라 점을 비운다), 안 주면 평소 로고.
 */
export function qrArt(qr: QrMatrix, santaAlpha: AlphaAt | null): QrArt {
  const n = qr.size;
  const cell = QR_SIZE / (n + QUIET * 2);
  const at = (i: number) => (i + QUIET) * cell;
  const rects: QrRect[] = [];
  const black = "#000000" as const;
  const white = "#ffffff" as const;

  // 가운데 로고 자리 — 한 변이 전체의 약 28%(넓이 약 8%). 이 안의 점은 그리지 않는다.
  const logoCells = Math.max(7, Math.round(n * 0.28) | 1);
  const lo = Math.floor((n - logoCells) / 2);
  const hi = lo + logoCells;

  let logo: QrArt["logo"];
  let inLogo: (r: number, c: number) => boolean;
  if (santaAlpha) {
    const w = n * cell * SANTA_LOGO_WIDTH;
    const h = (w * QR_SANTA_LOGO.height) / QR_SANTA_LOGO.width;
    const x = at(0) + (n * cell - w) / 2;
    const y = at(0) + (n * cell - h) / 2;
    logo = { src: QR_SANTA_LOGO.src, x, y, w, h };
    // 로고의 칠해진 부분에서 반 칸 안쪽에 걸치는 점을 비운다 — 로고 둘레에 흰 테두리가 생겨 점과 붙어 보이지 않는다.
    const filled = (px: number, py: number) => {
      const u = (px - x) / w;
      const v = (py - y) / h;
      return u >= 0 && v >= 0 && u < 1 && v < 1 && santaAlpha(u, v);
    };
    const margin = cell * 0.5;
    const span = cell + margin * 2;
    const STEPS = 6;
    const hit = new Set<number>();
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const x0 = at(c) - margin;
        const y0 = at(r) - margin;
        if (x0 + span < x || y0 + span < y || x0 > x + w || y0 > y + h) continue;
        search: for (let i = 0; i <= STEPS; i++) {
          for (let j = 0; j <= STEPS; j++) {
            if (filled(x0 + (span * i) / STEPS, y0 + (span * j) / STEPS)) {
              hit.add(r * n + c);
              break search;
            }
          }
        }
      }
    }
    inLogo = (r, c) => hit.has(r * n + c);
  } else {
    // 비워 둔 자리 안에 살짝 안쪽으로 로고를 놓는다.
    const box = { x: at(lo), size: logoCells * cell };
    const inset = cell * 0.4;
    const ratio = QR_LOGO.height / QR_LOGO.width;
    const w = Math.min(box.size - inset * 2, (box.size - inset * 2) / ratio);
    logo = { src: QR_LOGO.src, x: box.x + (box.size - w) / 2, y: box.x + (box.size - w * ratio) / 2, w, h: w * ratio };
    inLogo = (r, c) => r >= lo && r < hi && c >= lo && c < hi;
  }

  // 세 귀퉁이의 위치 찾기 무늬(7×7)는 따로 둥글게 그린다.
  const inFinder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const pad = cell * 0.08;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.get(r, c) !== 1 || inLogo(r, c) || inFinder(r, c)) continue;
      rects.push({ x: at(c) + pad, y: at(r) + pad, w: cell - pad * 2, h: cell - pad * 2, r: cell * 0.32, fill: black });
    }
  }
  for (const [fr, fc] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ] as const) {
    rects.push({ x: at(fc), y: at(fr), w: cell * 7, h: cell * 7, r: cell * 1.6, fill: black });
    rects.push({ x: at(fc + 1), y: at(fr + 1), w: cell * 5, h: cell * 5, r: cell * 1.0, fill: white });
    rects.push({ x: at(fc + 2), y: at(fr + 2), w: cell * 3, h: cell * 3, r: cell * 0.7, fill: black });
  }
  return { size: QR_SIZE, rects, logo };
}

/** 그림의 알파 값(RGBA 4바이트씩) → AlphaAt. 원본 크기 그대로 읽는다(브라우저 · 서버가 같은 값을 보게). */
export function alphaFromRgba(data: ArrayLike<number>, width: number, height: number): AlphaAt {
  return (u, v) => data[(Math.floor(v * height) * width + Math.floor(u * width)) * 4 + 3] > 32;
}

/** 한국 시간으로 지금 12월인가 — 어드민 QR 의 산타 로고 기준. */
export function isDecemberKst(now: Date = new Date()): boolean {
  return new Date(now.getTime() + 9 * 3600_000).getUTCMonth() === 11;
}
