"use server";

import { requireAdmin } from "@/lib/adminGuard";

/**
 * 어드민 이미지 업로드 (테마 포스터 · 접속 팝업).
 *
 * 예전에는 hero_image_path 에 '/bar-o-title.png' 같은 경로를 손으로 적었다.
 * 새 포스터를 올리려면 개발자가 public/ 에 파일을 넣고 배포해야 했다.
 *
 * ⚠️ 파일은 service_role 로 올린다. anon 에 쓰기를 열면 누구나 우리 저장소에
 *    파일을 쌓을 수 있다.
 */

const BUCKET = "theme-assets";
/**
 * 올릴 수 있는 폴더. 화이트리스트로 둔다 — 폴더명을 그대로 받으면
 * '../' 같은 값으로 버킷의 다른 자리에 쓸 수 있다.
 */
const FOLDERS = ["themes", "popups"] as const;
type Folder = (typeof FOLDERS)[number];
const MAX_BYTES = 5 * 1024 * 1024;
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" } as const;
type ImageType = keyof typeof EXT;

/**
 * 파일 앞머리(매직 바이트)로 진짜 형식을 가린다 ← `file.type` · 파일 이름은 올리는 쪽이 적은
 * 글자일 뿐이라, 그대로 쓰면 `evil.html` 을 image/png 라고 속여 공개 저장소에 올릴 수 있다.
 * (보드 사진 API 와 같은 기준 — src/app/api/board-photo/route.ts)
 */
function sniff(h: Uint8Array): ImageType | null {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (h.length >= 8 && PNG.every((b, i) => h[i] === b)) return "image/png";
  if (h.length >= 3 && h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "image/jpeg";
  const ascii = (a: number, b: number) => String.fromCharCode(...h.slice(a, b));
  if (h.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (h.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) return "image/gif";
  return null;
}

export type UploadResult = { ok: true; url: string } | { ok: false; error: string };

export async function uploadThemeImage(formData: FormData): Promise<UploadResult> {
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { ok: false, error: "파일을 선택해주세요." };
    }
    if (file.size > MAX_BYTES) {
      return { ok: false, error: "5MB 이하 이미지만 올릴 수 있어요." };
    }

    // 인증을 먼저 본다 ← 로그인 안 한 요청에 형식 오류 문구부터 돌려줄 이유가 없다.
    const supabase = await requireAdmin();

    const type = sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (!type) {
      return { ok: false, error: "JPG · PNG · WEBP · GIF 만 올릴 수 있어요." };
    }
    // 파일명은 그대로 쓰지 않는다. 한글·공백·중복이 섞이면 URL 이 깨진다. 확장자도 판별한 형식에서 정한다.
    const ext = EXT[type];
    // 폴더를 안 보내면 예전처럼 themes/ 로 간다(기존 호출부를 안 고쳐도 되게).
    const raw = String(formData.get("folder") ?? "themes");
    const folder: Folder = (FOLDERS as readonly string[]).includes(raw) ? (raw as Folder) : "themes";
    const key = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(key, file, { contentType: type, upsert: false });
    if (error) throw error;

    const { data } = supabase.storage.from(BUCKET).getPublicUrl(key);
    return { ok: true, url: data.publicUrl };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "업로드 실패" };
  }
}
