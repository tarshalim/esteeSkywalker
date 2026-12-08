-- Private bucket for photo originals (web copies, step W1).
--
-- Each photo's original is kept here exactly as uploaded (GPS, camera and
-- all), under the same path as its public copy in `media`. Visitors never
-- get it: the bucket is not public and only admins can read or write it.
-- Maintenance scripts use the service-role key, which bypasses these
-- policies, on the owner's machine only.
--
-- allowed_mime_types stays null for the same reason as `media`: originals
-- include HEIC and files whose picker gave no MIME type.
-- 50 MB matches `media` and MAX_UPLOAD_BYTES in src/lib/files.js.
-- Re-runnable.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media-originals', 'media-originals', false, 52428800, null)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = null;

drop policy if exists "admin read media originals" on storage.objects;
drop policy if exists "admin upload media originals" on storage.objects;
drop policy if exists "admin update media originals" on storage.objects;
drop policy if exists "admin delete media originals" on storage.objects;

-- No policy names anon: visitors can't list, download or sign URLs.
create policy "admin read media originals" on storage.objects
  for select to authenticated
  using (bucket_id = 'media-originals' and public.is_admin());

create policy "admin upload media originals" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media-originals' and public.is_admin());

create policy "admin update media originals" on storage.objects
  for update to authenticated
  using (bucket_id = 'media-originals' and public.is_admin())
  with check (bucket_id = 'media-originals' and public.is_admin());

create policy "admin delete media originals" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media-originals' and public.is_admin());

-- ---------------------------------------------------------------------------
-- Rollback (only while the bucket is still empty; Storage refuses to drop a
-- bucket that holds files):
--
--   drop policy if exists "admin read media originals" on storage.objects;
--   drop policy if exists "admin upload media originals" on storage.objects;
--   drop policy if exists "admin update media originals" on storage.objects;
--   drop policy if exists "admin delete media originals" on storage.objects;
--   delete from storage.buckets where id = 'media-originals';
-- ---------------------------------------------------------------------------
