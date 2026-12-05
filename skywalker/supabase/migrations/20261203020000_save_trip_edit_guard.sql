-- save_trip: an edit only updates, and a deleted pin gets a readable error.
--
-- The function always upserted, so saving an edit to a trip that was deleted
-- in the meantime (another tab, another admin, or its pin was deleted and the
-- trip cascaded) quietly created it again, empty, with its posts and photos
-- already unfiled. And when the pin itself was gone, the save failed with the
-- raw "violates foreign key constraint trips_location_id_fkey".
--
-- New optional argument `is_new`:
--   true  → create only (the client made a fresh id)
--   false → edit only; a missing trip raises "This trip no longer exists…"
--   null  → the old upsert, so a client older than this file keeps working.
--
-- Still one function call, so still one transaction: any error rolls back the
-- trip row, its companions and its stops together. Re-runnable.

drop function if exists public.save_trip(jsonb, jsonb, jsonb);

create or replace function public.save_trip(
  trip jsonb,
  companions jsonb default '[]'::jsonb,
  stops jsonb default '[]'::jsonb,
  is_new boolean default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id text := trip ->> 'id';
  v_data jsonb := trip - 'companions' - 'stops';
begin
  if not public.is_admin() then
    raise exception 'You don''t have permission to save trips.' using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.locations where id = trip ->> 'locationId') then
    raise exception 'This trip''s pin no longer exists. It may have been deleted elsewhere.'
      using errcode = 'foreign_key_violation';
  end if;

  if is_new is false then
    update public.trips
      set location_id = trip ->> 'locationId',
          title = trip ->> 'title',
          start_date = (trip ->> 'startDate')::date,
          end_date = (trip ->> 'endDate')::date,
          data = v_data
      where id = v_id;
    if not found then
      raise exception 'This trip no longer exists. It may have been deleted elsewhere.'
        using errcode = 'no_data_found';
    end if;
  elsif is_new then
    insert into public.trips (id, location_id, title, start_date, end_date, data)
    values (v_id, trip ->> 'locationId', trip ->> 'title', (trip ->> 'startDate')::date, (trip ->> 'endDate')::date, v_data);
  else
    insert into public.trips (id, location_id, title, start_date, end_date, data)
    values (v_id, trip ->> 'locationId', trip ->> 'title', (trip ->> 'startDate')::date, (trip ->> 'endDate')::date, v_data)
    on conflict (id) do update
      set location_id = excluded.location_id,
          title = excluded.title,
          start_date = excluded.start_date,
          end_date = excluded.end_date,
          data = excluded.data;
  end if;

  delete from public.trip_companions where trip_id = v_id;

  insert into public.trip_companions (id, trip_id, start_date, end_date, companion_names)
  select
    coalesce(nullif(c ->> 'id', ''), gen_random_uuid()::text),
    v_id,
    (c ->> 'startDate')::date,
    (c ->> 'endDate')::date,
    array(select btrim(n) from jsonb_array_elements_text(c -> 'names') n where btrim(n) <> '')
  from jsonb_array_elements(coalesce(companions, '[]'::jsonb)) c;

  delete from public.trip_stops where trip_id = v_id;

  insert into public.trip_stops (
    id, trip_id, location_name, country, country_code, continent,
    latitude, longitude, start_date, end_date, sequence_order
  )
  select
    coalesce(nullif(s ->> 'id', ''), gen_random_uuid()::text),
    v_id,
    btrim(s ->> 'locationName'),
    nullif(btrim(s ->> 'country'), ''),
    nullif(btrim(s ->> 'countryCode'), ''),
    nullif(btrim(s ->> 'continent'), ''),
    (s ->> 'lat')::double precision,
    (s ->> 'lng')::double precision,
    (s ->> 'startDate')::date,
    (s ->> 'endDate')::date,
    coalesce((s ->> 'sequenceOrder')::integer, (ord - 1)::integer)
  from jsonb_array_elements(coalesce(stops, '[]'::jsonb)) with ordinality as x(s, ord);

  return (select data from public.trips where id = v_id);
end;
$$;

revoke execute on function public.save_trip(jsonb, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_trip(jsonb, jsonb, jsonb, boolean) to authenticated;
