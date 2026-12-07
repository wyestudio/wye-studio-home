-- theme-assets 버킷의 파일 목록을 아무나 뽑지 못하게 한다(보안 점검 2차).
-- 공개 버킷이라 /storage/v1/object/public/... 주소로 그림을 보는 데에는 정책이 필요 없다.
-- 이 정책은 브라우저 키로 버킷 "목록" 을 훑게 해 줄 뿐이었다 — 아직 공개 전인 테마 그림까지 이름이 드러난다.
-- 업로드 · 삭제는 서버 키(service_role)로 하므로 영향이 없다.
--
-- 되돌리기:
--   create policy theme_assets_public_read on storage.objects for select using (bucket_id = 'theme-assets');
drop policy if exists theme_assets_public_read on storage.objects;
