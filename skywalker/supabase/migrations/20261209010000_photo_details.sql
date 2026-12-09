-- Full photo details (camera, time taken, file size) only after a trip has
-- ended, and never sent to the browser before then.
--
-- Stories keep each photo's details in data.canvas.elements[].mediaMeta and
-- gallery photos in data; both rows are public, so anything in them reaches
-- every visitor. From now on a trigger moves those three fields out of the
-- row, on every save, into public.photo_details, which visitors can read only:
--   - for a photo in a trip: once the trip has ended (end_date before today,
--     UTC) and the trip's "show photo details" switch (trips.data
--     .showPhotoDetails, default on) is on;
--   - for a story outside a trip: once the story's own last day has passed;
--   - and only for published stories (a gallery photo in a story follows it).
-- Admins can always read them. Date and rounded place stay public as before;
-- no position is stored here, so hidden zones are unaffected.
--
-- Existing details stay where they are until a story or photo is next saved,
-- or until supabase/manual/20261209_move_photo_details.sql is run (dry run,
-- backup and rollback in that file). Re-runnable.

-- ---------------------------------------------------------------------------
-- The details, one row per photo.
-- ---------------------------------------------------------------------------
create table if not exists public.photo_details (
  id bigint generated always as identity primary key,
  -- Deferred: a new story's details are written by its BEFORE INSERT trigger.
  blog_id text references public.blogs (id) on delete cascade deferrable initially deferred,
  gallery_item_id text references public.gallery_items (id) on delete cascade deferrable initially deferred,
  -- The photo's address (mediaMeta.src) within its story; '' for a gallery photo.
  src text not null default '',
  details jsonb not null,
  updated_at timestamptz not null default now(),
  constraint photo_details_one_owner check ((blog_id is null) <> (gallery_item_id is null))
);

create unique index if not exists photo_details_blog_src_idx on public.photo_details (blog_id, src) where blog_id is not null;
create unique index if not exists photo_details_gallery_idx on public.photo_details (gallery_item_id) where gallery_item_id is not null;

-- ---------------------------------------------------------------------------
-- Who may read them.
-- ---------------------------------------------------------------------------
create or replace function public.photo_details_ended(p_trip_id text, p_own_end date)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_trip_id is not null then coalesce(
      (select t.end_date < current_date and coalesce((t.data ->> 'showPhotoDetails')::boolean, true)
       from public.trips t where t.id = p_trip_id),
      false)
    else coalesce(p_own_end < current_date, false)
  end;
$$;

create or replace function public.can_see_photo_details(p_blog_id text, p_gallery_item_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.is_admin(), false) or case
    when p_blog_id is not null then exists (
      select 1 from public.blogs b
      where b.id = p_blog_id
        and b.status = 'published'
        and public.photo_details_ended(b.trip_id, coalesce(b.end_date, b.start_date)))
    else exists (
      select 1
      from public.gallery_items g
      left join public.blogs b on b.id = g.blog_id
      where g.id = p_gallery_item_id
        and (g.blog_id is null or b.status = 'published')
        and public.photo_details_ended(
          coalesce(g.trip_id, b.trip_id),
          coalesce(b.end_date, b.start_date, ((g.data ->> 'timestamp')::timestamptz)::date)))
  end;
$$;

revoke execute on function public.photo_details_ended(text, date) from public;
revoke execute on function public.can_see_photo_details(text, text) from public;
grant execute on function public.photo_details_ended(text, date) to anon, authenticated;
grant execute on function public.can_see_photo_details(text, text) to anon, authenticated;

alter table public.photo_details enable row level security;

drop policy if exists "read photo details once allowed" on public.photo_details;
create policy "read photo details once allowed" on public.photo_details
  for select to anon, authenticated
  using (public.can_see_photo_details(blog_id, gallery_item_id));
-- No write policies: only the triggers below (and the service role) write.

-- ---------------------------------------------------------------------------
-- The triggers that keep the details out of the public rows.
-- ---------------------------------------------------------------------------
create or replace function public.split_blog_photo_details()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  elements jsonb := new.data #> '{canvas,elements}';
  el jsonb;
  meta jsonb;
  private jsonb;
  photo_src text;
  kept jsonb := '[]'::jsonb;
  srcs text[] := '{}';
begin
  if elements is null or jsonb_typeof(elements) <> 'array' then
    delete from public.photo_details where blog_id = new.id;
    return new;
  end if;

  for el in select value from jsonb_array_elements(elements) loop
    meta := el -> 'mediaMeta';
    if meta is not null and jsonb_typeof(meta) = 'object' then
      photo_src := coalesce(meta ->> 'src', '');
      srcs := array_append(srcs, photo_src);
      private := jsonb_strip_nulls(jsonb_build_object(
        'camera', meta -> 'camera',
        'timeTaken', meta -> 'timeTaken',
        'fileSize', meta -> 'fileSize'));
      if private <> '{}'::jsonb then
        -- Merged, so a save that didn't carry them (an editor that couldn't
        -- read them back) never wipes details already stored.
        insert into public.photo_details (blog_id, src, details)
        values (new.id, photo_src, private)
        on conflict (blog_id, src) where blog_id is not null
          do update set details = public.photo_details.details || excluded.details, updated_at = now();
      end if;
      el := jsonb_set(el, '{mediaMeta}', meta - 'camera' - 'timeTaken' - 'fileSize');
    end if;
    kept := kept || jsonb_build_array(el);
  end loop;

  new.data := jsonb_set(new.data, '{canvas,elements}', kept);
  -- Photos taken off the page take their details with them.
  delete from public.photo_details d where d.blog_id = new.id and not (d.src = any (srcs));
  return new;
end;
$$;

drop trigger if exists blogs_split_photo_details on public.blogs;
create trigger blogs_split_photo_details
  before insert or update on public.blogs
  for each row execute function public.split_blog_photo_details();

create or replace function public.split_gallery_photo_details()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  private jsonb := jsonb_strip_nulls(jsonb_build_object(
    'camera', new.data -> 'camera',
    'timeTaken', new.data -> 'timeTaken',
    'fileSize', new.data -> 'fileSize'));
begin
  if private <> '{}'::jsonb then
    insert into public.photo_details (gallery_item_id, details)
    values (new.id, private)
    on conflict (gallery_item_id) where gallery_item_id is not null
      do update set details = public.photo_details.details || excluded.details, updated_at = now();
  end if;
  new.data := new.data - 'camera' - 'timeTaken' - 'fileSize';
  return new;
end;
$$;

drop trigger if exists gallery_items_split_photo_details on public.gallery_items;
create trigger gallery_items_split_photo_details
  before insert or update on public.gallery_items
  for each row execute function public.split_gallery_photo_details();

-- ---------------------------------------------------------------------------
-- Rollback (puts nothing back by itself: see the manual file's rollback to
-- return moved details into the rows first):
--
--   drop trigger if exists blogs_split_photo_details on public.blogs;
--   drop trigger if exists gallery_items_split_photo_details on public.gallery_items;
--   drop function if exists public.split_blog_photo_details();
--   drop function if exists public.split_gallery_photo_details();
--   drop policy if exists "read photo details once allowed" on public.photo_details;
--   drop function if exists public.can_see_photo_details(text, text);
--   drop function if exists public.photo_details_ended(text, date);
--   drop table if exists public.photo_details;
-- ---------------------------------------------------------------------------
