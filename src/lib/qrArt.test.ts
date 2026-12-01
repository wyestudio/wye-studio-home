import assert from "node:assert/strict";
import { test } from "node:test";
import QRCode from "qrcode";
import { QR_SIZE, qrArt } from "@/lib/qrArt";

const qr = QRCode.create("https://www.wouldyouescape.com/f/K2nIjKCtWDolAf0TfpkOJw", { errorCorrectionLevel: "H" });
const n = qr.modules.size;
let darkTotal = 0;
for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) darkTotal += qr.modules.get(r, c);
const finderDark = 3 * (7 * 7 - 5 * 5 + 3 * 3); // 귀퉁이 무늬의 검은 칸(바깥 테두리 + 가운데 3×3)
const dots = (art: ReturnType<typeof qrArt>) => art.rects.length - 9; // 귀퉁이 무늬는 무늬마다 네모 3개

test("평소 로고: 가운데 자리만 비우고, 가려지는 점은 복원 한계(30%)보다 한참 적다", () => {
  const art = qrArt(qr.modules, null);
  const hidden = 1 - dots(art) / (darkTotal - finderDark);
  assert.ok(hidden > 0 && hidden < 0.15, `가려진 점 ${(hidden * 100).toFixed(1)}%`);
  assert.equal(art.logo.src, "/logo-black.png");
  // 로고는 그림 한가운데
  assert.ok(Math.abs(art.logo.x + art.logo.w / 2 - QR_SIZE / 2) < 1);
  assert.ok(Math.abs(art.logo.y + art.logo.h / 2 - QR_SIZE / 2) < 1);
});

test("산타 로고: 로고 모양을 따라 비운다 — 다 칠해진 그림이면 더 비우고, 빈 그림이면 하나도 안 비운다", () => {
  const full = qrArt(qr.modules, () => true);
  const empty = qrArt(qr.modules, () => false);
  assert.equal(full.logo.src, "/season/christmas/qr-logo-santa.png");
  assert.equal(dots(empty), darkTotal - finderDark);
  const hiddenFull = 1 - dots(full) / (darkTotal - finderDark);
  assert.ok(hiddenFull > 0 && hiddenFull < 0.3, `가려진 점 ${(hiddenFull * 100).toFixed(1)}%`);
});

test("귀퉁이 무늬는 세 곳, 바깥 · 흰 · 안쪽 순서", () => {
  const fin = qrArt(qr.modules, null).rects.slice(-9);
  assert.deepEqual(
    fin.map((r) => r.fill),
    ["#000000", "#ffffff", "#000000", "#000000", "#ffffff", "#000000", "#000000", "#ffffff", "#000000"]
  );
});
