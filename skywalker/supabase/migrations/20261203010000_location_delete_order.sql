-- Deleting a location left posts in one of its trips pointing at the
-- deleted location.
--
-- On a location delete Postgres runs the FK actions in trigger-name order:
-- blogs.location_id SET NULL first, then trips ON DELETE CASCADE, then
-- gallery_items.location_id SET NULL. While the SET NULL ran on a post in
-- one of the location's trips, the trip still existed, so
-- blogs_sync_hierarchy copied location_id back from it. The key looked
-- unchanged, so no FK check ran. The trip's delete then set trip_id to null
-- and left location_id on the deleted row. Photos copy the post's location
-- (gallery_items_sync_hierarchy), so they kept it too.
--
-- This BEFORE DELETE trigger does the same work in a fixed order first:
-- delete the trips (their posts and photos are unfiled from them), then
-- unfile the posts and photos. The FK actions that follow find nothing
-- left to change. Re-runnable.

create or replace function public.unfile_location_children()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  delete from public.trips where location_id = old.id;
  update public.blogs set location_id = null where location_id = old.id;
  update public.gallery_items set location_id = null where location_id = old.id;
  return old;
end;
$$;

revoke execute on function public.unfile_location_children() from public, anon, authenticated;

drop trigger if exists locations_unfile_children on public.locations;
create trigger locations_unfile_children
  before delete on public.locations
  for each row
  execute function public.unfile_location_children();

-- Any rows already left behind by an earlier delete.
update public.blogs b set location_id = null
where b.location_id is not null
  and not exists (select 1 from public.locations l where l.id = b.location_id);
update public.gallery_items g set location_id = null
where g.location_id is not null
  and not exists (select 1 from public.locations l where l.id = g.location_id);
