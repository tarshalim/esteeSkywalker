-- Moves the photo details already in stories and gallery photos (camera,
-- time taken, file size) into public.photo_details. Run AFTER the migration
-- 20261209010000_photo_details.sql, in the Supabase SQL editor, ONE SECTION
-- AT A TIME, reading each result before the next. Nothing here deletes a
-- story or photo; the backup holds every row it changes.

-- ===========================================================================
-- 1. DRY RUN: what would move (changes nothing). Lists each story or gallery
--    photo that still carries details in its public row, and how many photos.
-- ===========================================================================
select 'story' as kind, b.id, b.data ->> 'title' as title, b.status,
       count(*) filter (where e -> 'mediaMeta' ?| array['camera', 'timeTaken', 'fileSize']) as photos_with_details
from public.blogs b, jsonb_array_elements(coalesce(b.data #> '{canvas,elements}', '[]'::jsonb)) e
group by b.id
having count(*) filter (where e -> 'mediaMeta' ?| array['camera', 'timeTaken', 'fileSize']) > 0
union all
select 'gallery', g.id, g.data ->> 'caption', null, 1
from public.gallery_items g
where g.data ?| array['camera', 'timeTaken', 'fileSize']
order by kind, id;

-- ===========================================================================
-- 2. BACKUP: copies of exactly the rows step 3 changes, in a schema the API
--    doesn't serve (so visitors can't read the backup).
-- ===========================================================================
create schema if not exists backups;
revoke all on schema backups from public, anon, authenticated;

create table backups.blogs_before_photo_details_20261209 as
select b.id, b.data
from public.blogs b
where exists (
  select 1 from jsonb_array_elements(coalesce(b.data #> '{canvas,elements}', '[]'::jsonb)) e
  where e -> 'mediaMeta' ?| array['camera', 'timeTaken', 'fileSize']);

create table backups.gallery_before_photo_details_20261209 as
select g.id, g.data
from public.gallery_items g
where g.data ?| array['camera', 'timeTaken', 'fileSize'];

-- Should match the dry run's counts:
select (select count(*) from backups.blogs_before_photo_details_20261209) as stories,
       (select count(*) from backups.gallery_before_photo_details_20261209) as gallery_photos;

-- ===========================================================================
-- 3. APPLY: re-saves exactly the backed-up rows; the migration's triggers
--    move their details out. Nothing else in the rows changes.
-- ===========================================================================
update public.blogs b set data = b.data
from backups.blogs_before_photo_details_20261209 k where k.id = b.id;

update public.gallery_items g set data = g.data
from backups.gallery_before_photo_details_20261209 k where k.id = g.id;

-- Check: the dry run (step 1) now returns no rows, and the details are here:
select coalesce(blog_id, gallery_item_id) as owner, src, details from public.photo_details order by 1, 2;

-- ===========================================================================
-- 4. ROLLBACK (only if needed): turns the triggers off, puts the backed-up
--    rows back exactly, then removes the moved details. Afterwards drop the
--    migration's objects with the rollback at the end of the migration file.
-- ===========================================================================
-- alter table public.blogs disable trigger blogs_split_photo_details;
-- alter table public.gallery_items disable trigger gallery_items_split_photo_details;
-- update public.blogs b set data = k.data from backups.blogs_before_photo_details_20261209 k where k.id = b.id;
-- update public.gallery_items g set data = k.data from backups.gallery_before_photo_details_20261209 k where k.id = g.id;
-- delete from public.photo_details;

-- ===========================================================================
-- 5. CLEAN UP (once you're happy, days later): the backup tables.
-- ===========================================================================
-- drop table backups.blogs_before_photo_details_20261209;
-- drop table backups.gallery_before_photo_details_20261209;
