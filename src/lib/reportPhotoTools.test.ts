import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareReportHtml } from "@/lib/reportAwards";
import { REPORT_PHOTO_EDIT_JS, REPORT_ROTATE_JS } from "@/lib/reportPhotoTools";

test("리포트 사진 도구 — 문법 · 틀에 들어가는지", () => {
  // TS 템플릿 문자열 안이라 깨지기 쉽다 — 문법이 맞아야 한다
  assert.doesNotThrow(() => new Function(REPORT_ROTATE_JS));
  assert.doesNotThrow(() => new Function(REPORT_PHOTO_EDIT_JS));
  const out = prepareReportHtml("<html><body><div id=app></div></body></html>", []);
  const i = out.indexOf("__wyeRotate"), j = out.indexOf("__wyePhotoEdit");
  assert.ok(i > 0 && j > i && j < out.lastIndexOf("</body>"));
  // HTML 저장 파일에 원본을 남기지 않는 부분이 있어야 한다
  assert.ok(REPORT_PHOTO_EDIT_JS.includes("delete p.edit"));
  // 틀의 전역이 없으면(다른 페이지) 아무것도 하지 않는다
  assert.ok(REPORT_ROTATE_JS.includes("if(typeof getPhoto!=='function') return;"));
  assert.ok(REPORT_PHOTO_EDIT_JS.includes("if(typeof getPhoto!=='function') return;"));
});
