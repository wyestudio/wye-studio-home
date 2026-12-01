import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";
import { QR_LOGO, QR_SANTA_LOGO, alphaFromRgba, qrArt } from "@/lib/qrArt";

/**
 * 폼 링크 QR 을 서버에서 PNG 로 — BAR-O(현장 앱)가 받아 상점 화면에 띄운다(/api/baro-sessions/qr).
 * 모양은 어드민 화면(FormQr.tsx)과 같은 계산(src/lib/qrArt.ts)이다. 여기는 SVG 로 옮겨 PNG 로 굽기만 한다.
 *
 * ⚠️ 로고는 public/ 에서 읽는다. 서버 함수에 실리도록 next.config.ts 의 outputFileTracingIncludes 에 적어 두었다 —
 *    로고 파일을 바꾸면 거기와 qrArt.ts 의 크기를 같이 고친다.
 */

const readPublic = (src: string) => readFile(path.join(process.cwd(), "public", src));

export async function formQrPng(text: string, santa: boolean): Promise<Buffer> {
  const qr = QRCode.create(text, { errorCorrectionLevel: "H" });
  const [logoBuf, alpha] = await Promise.all([
    readPublic(santa ? QR_SANTA_LOGO.src : QR_LOGO.src),
    santa
      ? sharp(await readPublic(QR_SANTA_LOGO.src))
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
          .then(({ data, info }) => alphaFromRgba(data, info.width, info.height))
      : Promise.resolve(null),
  ]);
  const art = qrArt(qr.modules, alpha);
  const f = (n: number) => n.toFixed(2);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${art.size}" height="${art.size}" viewBox="0 0 ${art.size} ${art.size}">` +
    `<rect width="${art.size}" height="${art.size}" fill="#ffffff"/>` +
    art.rects.map((r) => `<rect x="${f(r.x)}" y="${f(r.y)}" width="${f(r.w)}" height="${f(r.h)}" rx="${f(r.r)}" fill="${r.fill}"/>`).join("") +
    `<image href="data:image/png;base64,${logoBuf.toString("base64")}" x="${f(art.logo.x)}" y="${f(art.logo.y)}" width="${f(art.logo.w)}" height="${f(art.logo.h)}" preserveAspectRatio="none"/>` +
    `</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
