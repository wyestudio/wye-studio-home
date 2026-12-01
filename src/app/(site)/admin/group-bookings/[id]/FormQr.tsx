"use client";

import { useEffect, useRef, useState } from "react";
import { adminButtonClass } from "@/components/admin/ui";
import { QR_SANTA_LOGO, alphaFromRgba, isDecemberKst, qrArt } from "@/lib/qrArt";

/**
 * 폼 링크의 QR 코드 — 실제로 스캔되고, 가운데에 우주이스케이프 로고가 들어간다(2026-11-27 대표님 시안).
 * 모양 계산은 src/lib/qrArt.ts 에 있다 — BAR-O 용 그림 API(/api/baro-sessions/qr)와 같은 계산이다. 여기는 캔버스에 칠하기만 한다.
 *
 * **12월에는 산타 로고**, 그 밖의 달에는 평소 로고다(한국 시간 기준).
 *   사이트에 **크리스마스 스킨을 켜 두면 12월 전이라도** 산타 로고를 쓴다(2026-11-30 대표님 — 12/1 행사 QR 을 미리 뽑으려고).
 *
 * ⚠️ 어드민에서만 쓴다. QR 라이브러리(qrcode)는 이 화면을 열 때만 받아온다(공개 화면 번들에 싣지 않는다).
 * ⚠️ QR 안에 든 주소가 곧 열쇠다 — 이미지를 저장해 아무 데나 올리지 않는다.
 */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`그림을 불러오지 못했습니다: ${src}`));
    img.src = src;
  });
}

/** 산타 로고의 칠해진 곳 — 원본 크기 그대로 그려 알파 값을 읽는다(서버도 원본 크기로 읽는다). */
async function santaAlpha() {
  const img = await loadImage(QR_SANTA_LOGO.src);
  const off = document.createElement("canvas");
  off.width = img.naturalWidth;
  off.height = img.naturalHeight;
  const octx = off.getContext("2d", { willReadFrequently: true });
  if (!octx) throw new Error("캔버스를 쓸 수 없습니다.");
  octx.drawImage(img, 0, 0);
  return alphaFromRgba(octx.getImageData(0, 0, off.width, off.height).data, off.width, off.height);
}

async function drawQr(canvas: HTMLCanvasElement, text: string, santa: boolean) {
  const QRCode = (await import("qrcode")).default;
  const qr = QRCode.create(text, { errorCorrectionLevel: "H" });
  const art = qrArt(qr.modules, santa ? await santaAlpha() : null);
  const logo = await loadImage(art.logo.src);

  canvas.width = art.size;
  canvas.height = art.size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 쓸 수 없습니다.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, art.size, art.size);
  for (const r of art.rects) {
    ctx.fillStyle = r.fill;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, r.r);
    ctx.fill();
  }
  ctx.drawImage(logo, art.logo.x, art.logo.y, art.logo.w, art.logo.h);
}

export function FormQr({ url, fileName, label, santa = false }: { url: string; fileName: string; label: string; santa?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    const canvas = ref.current;
    if (!canvas) return;
    drawQr(canvas, url, santa || isDecemberKst())
      .then(() => alive && setReady(true))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "QR 을 만들지 못했습니다."));
    return () => {
      alive = false;
    };
  }, [url, santa]);

  const save = () => {
    ref.current?.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${fileName}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, "image/png");
  };

  return (
    <div>
      {/* 그림은 1024px 로 그리고 화면에는 작게 보여준다. 흰 바탕이라 다크 모드에서도 흰 카드 그대로 둔다. */}
      <canvas ref={ref} role="img" aria-label={`${label} QR 코드`} className="aspect-square w-full max-w-48 rounded-lg border border-border bg-white" />
      {error ? (
        <p role="alert" className="mt-2 text-body-sm text-danger">
          {error}
        </p>
      ) : (
        <button type="button" onClick={save} disabled={!ready} className={`${adminButtonClass("secondary")} mt-2`}>
          QR 저장
        </button>
      )}
    </div>
  );
}
