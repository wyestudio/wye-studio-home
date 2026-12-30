#!/usr/bin/env node
/**
 * split-presenter.mjs 가 만든 진행 화면 자산 폴더를 Supabase 비공개 버킷(admin-tools)의 presenter/<판>/ 에 올린다.
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/admin-tools/upload-presenter.mjs <출력 폴더> [--copy-from <판>]
 *
 * --copy-from <판>: 출력 폴더에 없는 파일은 버킷 안에서 그 판의 같은 경로를 복사한다(patch-presenter-stop3.mjs 처럼 지금 판에
 *   그림 몇 장만 더한 경우 — 100MB 넘는 자산을 다시 올리지 않는다). 이때는 그 판을 지우지 않는다(되돌릴 곳). 확인한 뒤 손으로 지운다.
 *
 * 순서: 파일(a/*) → 템플릿 → 목록(presenter/manifest.json). 목록이 마지막이라, 올리다 끊겨도 관리자는 옛 판을 그대로 쓴다.
 * 끝나면 다른 판의 폴더는 지운다(저장소 1GB 한도 — 한 판이 약 140MB).
 *
 * ⚠️ 서비스 키는 **환경변수로만** 넘긴다. 테스트 · 운영 프로젝트 값을 각각 쓴다 — 어느 쪽인지 주소를 찍어 보여준다.
 * ⚠️ 버킷의 허용 종류(allowed_mime_types)는 마이그레이션 20261210080000_presenter.sql 이 넓힌다. 먼저 적용돼 있어야 한다.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";

const [dir, flag, copyFrom] = process.argv.slice(2);
if (flag && (flag !== "--copy-from" || !/^[0-9a-f]{12}$/.test(copyFrom ?? ""))) {
  console.error("사용법: node scripts/admin-tools/upload-presenter.mjs <출력 폴더> [--copy-from <판 12자>]");
  process.exit(1);
}
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dir) {
  console.error("사용법: node scripts/admin-tools/upload-presenter.mjs <split-presenter 출력 폴더>");
  process.exit(1);
}
if (!url || !key) {
  console.error("SUPABASE_URL(또는 NEXT_PUBLIC_SUPABASE_URL)과 SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다.");
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const BUCKET = "admin-tools";
const PREFIX = "presenter";
const base = `${PREFIX}/${manifest.version}/`;
const supabase = createClient(url, key, { auth: { persistSession: false } });
const total = manifest.files.reduce((a, f) => a + f.bytes, 0) + manifest.templateBytes;
console.log(`올리는 곳: ${new URL(url).host} / ${BUCKET}/${base} (${manifest.files.length + 1}개 · ${(total / 1048576).toFixed(1)}MB)`);

async function put(path, body, contentType) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: true, cacheControl: "31536000" });
    if (!error) return;
    if (attempt === 3) throw new Error(`${path}: ${error.message}`);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}

async function copy(from, to) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { error } = await supabase.storage.from(BUCKET).copy(from, to);
    if (!error || /already exists|Duplicate/i.test(error.message)) return;
    if (attempt === 3) throw new Error(`${from} → ${to}: ${error.message}`);
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
}

let done = 0;
const queue = manifest.files.slice();
async function worker() {
  while (queue.length) {
    const f = queue.shift();
    if (copyFrom && !existsSync(join(dir, f.path))) await copy(`${PREFIX}/${copyFrom}/${f.path}`, base + f.path);
    else await put(base + f.path, readFileSync(join(dir, f.path)), f.type);
    done++;
    if (done % 20 === 0 || done === manifest.files.length) console.log(`  ${done}/${manifest.files.length}`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
await put(base + manifest.template, readFileSync(join(dir, manifest.template)), "text/html");
await put(`${PREFIX}/manifest.json`, Buffer.from(JSON.stringify(manifest)), "application/json");
console.log(`올렸습니다. 판 ${manifest.version}`);

// 다른 판은 지운다(--copy-from 이면 그 판은 남긴다).
const { data: top, error: listErr } = await supabase.storage.from(BUCKET).list(PREFIX, { limit: 100 });
if (listErr) {
  console.warn("옛 판 목록을 읽지 못했습니다:", listErr.message);
  process.exit(0);
}
for (const entry of top ?? []) {
  if (entry.name === manifest.version || entry.name === copyFrom || entry.name === "manifest.json" || entry.id) continue; // id 가 있으면 파일, 없으면 폴더
  const paths = [];
  for (const sub of ["", "a"]) {
    const folder = `${PREFIX}/${entry.name}${sub ? `/${sub}` : ""}`;
    const { data } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
    for (const f of data ?? []) if (f.id) paths.push(`${folder}/${f.name}`);
  }
  if (paths.length) {
    const { error } = await supabase.storage.from(BUCKET).remove(paths);
    console.log(error ? `옛 판 ${entry.name} 삭제 실패: ${error.message}` : `옛 판 ${entry.name} 삭제(${paths.length}개)`);
  }
}
