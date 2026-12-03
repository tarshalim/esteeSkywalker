-- Admin Settings file manager: every uploaded file with what references it, so
-- the Settings page can break storage down per post (photos/videos/audio) and
-- offer deletes. Computed live per call, like admin_storage_usage().
--
-- A record "uses" a file when its `data` (or a trip's title row) holds the
-- file's public URL (<project>/storage/v1/object/public/<bucket>/<path>), the
-- same rule files.js uses before deleting media. Deleting goes through the
-- existing admin-only storage delete policies, not this function.

create or replace function public.admin_storage_files()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
  url_pattern constant text := '/storage/v1/object/public/([A-Za-z0-9_-]+)/([^?#"''[:space:])\\]+)';
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only admins can list storage files' using errcode = '42501';
  end if;

  with records as (
    select 'blog'::text as kind, b.id::text as id, coalesce(nullif(b.data ->> 'title', ''), 'Untitled Blog Post') as title,
           b.data::text as body
    from public.blogs b
    union all
    select 'gallery', g.id::text, coalesce(nullif(g.data ->> 'caption', ''), nullif(g.data ->> 'locationName', ''), 'Gallery item'),
           g.data::text
    from public.gallery_items g
    union all
    select 'trip', t.id::text, t.title, t.data::text
    from public.trips t
    union all
    select 'location', l.id::text, coalesce(nullif(l.data ->> 'placeName', ''), nullif(l.data ->> 'title', ''), 'Location'),
           l.data::text
    from public.locations l
    union all
    select 'template', tp.id::text, coalesce(nullif(tp.data ->> 'name', ''), 'Template'), tp.data::text
    from public.templates tp
  ),
  refs as (
    select distinct r.kind, r.id, r.title, m[1] as bucket_id, m[2] as name
    from records r, lateral regexp_matches(r.body, url_pattern, 'g') as m
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'bucket', o.bucket_id,
        'name', o.name,
        'bytes', coalesce((o.metadata ->> 'size')::bigint, 0),
        'mimetype', o.metadata ->> 'mimetype',
        'created_at', o.created_at,
        'refs', coalesce(
          (select jsonb_agg(jsonb_build_object('kind', rf.kind, 'id', rf.id, 'title', rf.title) order by rf.kind, rf.title)
           from refs rf
           where rf.bucket_id = o.bucket_id and rf.name = o.name),
          '[]'::jsonb
        )
      )
      order by coalesce((o.metadata ->> 'size')::bigint, 0) desc, o.bucket_id, o.name
    ),
    '[]'::jsonb
  )
  into result
  from storage.objects o
  -- Supabase's folder placeholders aren't real uploads.
  where o.name not like '%.emptyFolderPlaceholder';

  return result;
end;
$$;

revoke execute on function public.admin_storage_files() from public, anon;
grant execute on function public.admin_storage_files() to authenticated;
