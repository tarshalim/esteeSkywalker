-- A post's attached photos follow it when it moves to another location
-- outside any trip: "Attach existing" on a globe pin, or removing it from
-- one (setBlogsPin). blogs_cascade_trip used to fire only on a trip change,
-- so those photos stayed at the old pin, or unfiled.
--
-- Photos with a trip of their own are left alone: they're placed by that
-- trip. Re-runnable.

create or replace function public.cascade_blog_trip()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.trip_id is distinct from new.trip_id then
    -- Moved to another trip (or out of one): its photos join it.
    update public.gallery_items set trip_id = new.trip_id where blog_id = new.id;
  elsif new.trip_id is null then
    -- Same (no) trip, new location: gallery_items_sync_hierarchy re-derives
    -- location_id from the post on this update.
    update public.gallery_items set location_id = new.location_id
      where blog_id = new.id and trip_id is null;
  end if;
  return new;
end;
$$;

drop trigger if exists blogs_cascade_trip on public.blogs;
create trigger blogs_cascade_trip
  after update of trip_id, location_id on public.blogs
  for each row
  when (old.trip_id is distinct from new.trip_id or old.location_id is distinct from new.location_id)
  execute function public.cascade_blog_trip();

-- Photos already left behind by an earlier move.
update public.gallery_items g
set location_id = b.location_id
from public.blogs b
where g.blog_id = b.id
  and g.trip_id is null
  and b.trip_id is null
  and g.location_id is distinct from b.location_id;
