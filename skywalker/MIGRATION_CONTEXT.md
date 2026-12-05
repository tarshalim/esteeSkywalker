# Migration context: Supabase (free tier) → Synology NAS

Everything needed to back up Skywalker's backend or move it off Supabase's hosted
free tier onto a Synology NAS. Compiled 2026-12-05 from the repo **and** a read-only
check of the live project's catalog (schema metadata only; no rows were read).

> No keys, passwords, project refs or real data appear here. Wherever a value is
> needed, a placeholder like `<NAS_HOST>` stands in.

---

## 1. Summary for whoever does the move

- The app is a **static React SPA** that talks **directly** to Supabase from the browser
  with the publishable (anon) key. There is **no app server and no Edge Functions**.
  All authorization is Postgres RLS, plus `security definer` functions and triggers.
- It uses four Supabase services: **Postgres (via PostgREST)**, **Auth (GoTrue)**,
  **Storage** and **Realtime**. It does not use Edge Functions, pg_cron, Vault data,
  GraphQL, webhooks, SMTP or OAuth providers.
- **Easiest path:** run **self-hosted Supabase** (the official Docker Compose stack) in
  Synology Container Manager. The client code then needs **no changes**: only the
  two `VITE_SUPABASE_*` env vars and a rebuild. Replacing Supabase with plain
  Postgres would mean rewriting auth, storage, realtime and the data layer, because
  the SQL depends on `auth.uid()`, the `anon`/`authenticated` roles, the `auth` and
  `storage` schemas, and PostgREST's `request.headers`.
- **Two blockers to plan for** (details in §9):
  1. Upload URLs are stored as **absolute URLs** inside `jsonb` (`https://<project>.supabase.co/storage/v1/object/public/...`).
     After the move they must be rewritten to the new host, or they will still point at Supabase.
  2. The migration files and the live database were out of step until 2026-12-05 (§7).
     They now match, but settings made in the Supabase dashboard still aren't in any file (§3.7).

---

## 2. Tech stack and hosting

| Layer | What | Where |
|---|---|---|
| UI | React 19, React Router 6, Tailwind 4, framer-motion, lottie-react, lucide-react | `package.json` |
| Build | Vite 6 → static `dist/` (MapLibre split into its own chunk) | `vite.config.js` |
| Runtime | Node 24 (`.nvmrc`), `engines.node >= 22` | |
| Maps | MapLibre GL JS with OpenFreeMap tiles; `public/data/countries.geojson` static | |
| Backend | Supabase JS client `@supabase/supabase-js` ^2.118 | `src/lib/supabase.js` |
| Database | Postgres **17** (live project), region ap-south-1 | Supabase |
| Tests/CI | Vitest; GitHub Actions `../.github/workflows/ci.yml` runs `npm ci → lint → build → test` in **mock mode** (no Supabase env vars) | |
| PWA | `public/manifest.webmanifest`, icons in `public/pwa/` | |
| Offline mode | If either `VITE_SUPABASE_*` var is unset, every store falls back to `localStorage` ("mock mode") | `src/lib/supabase.js:9` |

**Static hosting:** the repo holds **no deploy config** (no `vercel.json`, `netlify.toml`,
`_redirects`, Dockerfile). Where production is served from is not recorded in the repo.
Whatever serves `dist/` (Synology Web Station, an nginx container, and so on) must:

- rewrite every unknown path to `/index.html` (SPA fallback; routes such as `/blogs/edit/:id`);
- serve `/assets/*`, `/pwa/*`, `manifest.webmanifest` and `data/countries.geojson` with correct MIME types;
- serve the optional `public/photo-map/` output of `npm run photo-map` (static files, not Supabase).

**Other external services the browser calls (not Supabase, unaffected by the move):**
`tiles.openfreemap.org` (map tiles), `photon.komoot.io` (place search),
`api.open-meteo.com` / `archive-api.open-meteo.com` (weather), `noembed.com` plus
YouTube/Vimeo/Spotify/Loom embeds.

---

## 3. Supabase features used, and where in the code

All client access goes through the single client in `src/lib/supabase.js`
(`createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)`).

### 3.1 Database (PostgREST: `supabase.from(...)`)

| Table | Code | Operations |
|---|---|---|
| `blogs` | `src/lib/blogStore.js:17` via `src/lib/collection.js` | list (order `track_x`), get, insert, update, delete; writes `track_x, status, start_date, end_date, location_id, trip_id, updated_at` alongside `data` |
| `templates` | `src/lib/blogStore.js:33` via `collection.js` | CRUD |
| `gallery_items` | `src/lib/photoStore.js:20` via `collection.js` | CRUD; writes `trip_id, blog_id, location_id` |
| `locations` | `src/lib/pinStore.js:28` via `collection.js` | CRUD; writes `name, lat, lng, country_code, city` |
| `trips` (+ embedded `trip_companions`, `trip_stops`) | `src/lib/tripStore.js:63,72,177` | select with PostgREST **embedded resources** (`data, trip_companions(...), trip_stops(...)`), delete. Writes go through the `save_trip` RPC |
| `section_comments` | `src/lib/commentStore.js:141,164,202,204` | select (explicit column list, never `author_email`), insert, delete |
| `profiles` | `src/lib/auth.jsx:86`, `src/pages/Account/Account.jsx:337` | select own role/username; super admin lists all |
| all media tables | `src/lib/files.js:95` | reads `data` of `blogs, templates, gallery_items, locations, trips` to find still-referenced uploads before deleting files |

The `collection.js` pattern: every row is `{ id, data jsonb, ...mirror columns }`. The app
**reads only `data`**; the extra columns exist for ordering, filtering and FKs, and
triggers copy them back into `data` (see §5).

### 3.2 RPC (`supabase.rpc(...)`)

| Function | Called from |
|---|---|
| `section_reaction_counts(p_blog, guest_key)` | `src/lib/commentStore.js:217` |
| `toggle_section_reaction(p_blog, p_section, p_emoji, guest_key)` | `src/lib/commentStore.js:248` |
| `save_trip(trip, companions, stops[, is_new])` | `src/lib/tripStore.js:151` (doesn't pass `is_new` yet; see §7) |
| `purge_unconfirmed_signup(target_email)` | `src/pages/Account/Account.jsx:97` |
| `set_user_role(target, new_role)` | `src/pages/Account/Account.jsx:358` |
| `reject_account(target)` | `src/pages/Account/Account.jsx:368` |
| `admin_storage_usage()` | `src/lib/storageUsage.js:33` (Settings page) |
| `admin_storage_files()` | `src/lib/storageUsage.js:41` (Settings page) |

### 3.3 Auth (GoTrue)

| Use | Where |
|---|---|
| Session tracking: `onAuthStateChange`, `signOut` | `src/lib/auth.jsx:72,133` |
| `signInWithPassword`, `signUp` (with `options.data.username`) | `src/pages/Account/Account.jsx:80-81` |
| `updateUser({ data: { display_name, avatar } })` | `src/pages/Account/Account.jsx:182` |
| `updateUser({ data: { globe_prefs } })` | `src/lib/globePrefs.jsx:73` |
| `updateUser({ data: { vibes } })` | `src/lib/vibes.js:65` |

How accounts work:
- **Username accounts on synthetic emails**: `<username>@users.skywalker.app`
  (`src/lib/auth.jsx:17`). These addresses can't receive mail, so **"Confirm email" must be
  OFF** and **no SMTP is needed**. Sign-ups must stay **enabled**.
- `auth.users.raw_user_meta_data` keys the app and triggers rely on:
  `username`, `display_name`, `avatar`, `globe_prefs`, `vibes`.
- Email/password is the only provider. No OAuth, magic links or phone.
- The first account on an empty database becomes `super_admin` (trigger `handle_new_user`).
  Later accounts start as `pending`.

### 3.4 Storage

| Use | Where |
|---|---|
| Upload images/videos to `media/<yyyy-mm-dd>/<uuid>.<ext>`, `getPublicUrl` | `src/lib/files.js:54-58` |
| Upload drawings to `media/drawings/<yyyy-mm-dd>/<uuid>.png` | `src/lib/drawings.js:138-143` |
| Upload/delete background music in `blog-audio` | `src/lib/music.js:94-103` |
| Delete orphaned media after a record is deleted | `src/lib/files.js:77,91` |
| Settings file manager: public URL + bulk delete in any bucket | `src/lib/storageUsage.js:102,115` |

Uploads are stored by **public URL** inside `data` jsonb. Code and SQL match them with the
pattern `/storage/v1/object/public/<bucket>/<path>` (`files.js:62`,
`admin_storage_usage`, `admin_storage_files`), so matching works on any host **as long as
the path keeps that shape**.

### 3.5 Realtime

`src/lib/liveSync.js:49-53` subscribes to `postgres_changes` (`event: "*"`, schema `public`)
on `blogs, locations, trips, trip_companions, trip_stops, gallery_items`. These six tables are
in the `supabase_realtime` publication. Realtime applies RLS, so viewers never receive drafts.

### 3.6 Admin / maintenance scripts (Node, run by hand, not part of the app)

| Script | Uses |
|---|---|
| `scripts/photo-map/lib/siteIndex.mjs` | anon key: reads public posts and gallery |
| `scripts/photo-privacy/*.mjs` (`strip-existing`, `restore-originals`, `delete-orphans`, `round-coordinates`, `audit-gps`) | service-role key, set **in the shell only**: storage download/upload/delete and row updates |

### 3.7 Dashboard-only settings (not in any migration file)

These exist on the hosted project but nowhere in SQL. Recreate them by hand on the NAS:

- Auth → Email provider: **Confirm email OFF**; sign-ups enabled.
- Auth → leaked-password protection: off (advisor note in `advisor_fixes.sql`).
- Storage → global upload limit **50 MB** (matches `media` bucket limit and `MAX_UPLOAD_BYTES` in `files.js:16`).
- Site URL / redirect URLs for Auth (set to the new front-end origin).

---

## 4. Database schema (live state, `public` schema)

Extensions in use: `pgcrypto` (**in schema `extensions`**: `extensions.digest` is called by
`stamp_section_comment`), `uuid-ossp`, `pg_stat_statements`, `supabase_vault`, `plpgsql`.
`gen_random_uuid()` is core Postgres.

RLS is **enabled on every public table**. Supabase's default privileges grant table access to
`anon` and `authenticated`, and the migrations rely on that (they rarely `grant` explicitly).
A non-Supabase Postgres would need those grants added.

### 4.1 Relationships

```text
auth.users ─1:1─ profiles                      (profiles.id → auth.users ON DELETE CASCADE)
auth.users ─1:*─ {blogs,templates,gallery_items,locations,trips}.owner_id   (ON DELETE SET NULL)
auth.users ─1:*─ section_comments.user_id                                    (ON DELETE SET NULL)

locations ─1:*─ trips            (trips.location_id NOT NULL, ON DELETE CASCADE)
locations ─1:*─ blogs            (blogs.location_id, ON DELETE SET NULL)
locations ─1:*─ gallery_items    (gallery_items.location_id, ON DELETE SET NULL)
trips     ─1:*─ trip_companions  (ON DELETE CASCADE)
trips     ─1:*─ trip_stops       (ON DELETE CASCADE)
trips     ─1:*─ blogs            (blogs.trip_id, ON DELETE SET NULL)
trips     ─1:*─ gallery_items    (gallery_items.trip_id, ON DELETE SET NULL)
blogs     ─1:*─ gallery_items    (gallery_items.blog_id, ON DELETE SET NULL)
blogs     ─1:*─ section_comments (ON DELETE CASCADE)
blogs     ─1:*─ section_reactions(ON DELETE CASCADE)
```

Legacy names: `locations` was `pins` and `gallery_items` was `photos`, so some constraints still
carry the old names (`pins_pkey`, `photos_pkey`, `blogs_pin_id_fkey`, `pins_owner_id_fkey`,
`photos_owner_id_fkey`). A dump restores them as they are.

### 4.2 Tables

**`blogs`**: posts. PK `id`.

| Column | Type | Null | Default | Notes |
|---|---|---|---|---|
| id | text | no | | PK |
| track_x | double precision | no | 0 | list order |
| status | text | no | `'draft'` | `'draft'` / `'published'` (no CHECK) |
| data | jsonb | no | | the whole post object |
| created_at | timestamptz | no | now() | |
| updated_at | timestamptz | no | now() | |
| owner_id | uuid | yes | auth.uid() | FK auth.users SET NULL |
| start_date | date | yes | | |
| end_date | date | yes | | CHECK `end_date is null or end_date >= start_date` |
| location_id | text | yes | | FK locations SET NULL |
| trip_id | text | yes | | FK trips SET NULL |

Indexes: `blogs_start_date_idx`, `blogs_location_id_idx`, `blogs_trip_id_idx`, `blogs_owner_id_idx`.

**`templates`**: id text PK, data jsonb NOT NULL, created_at timestamptz NOT NULL now(),
owner_id uuid default auth.uid() (FK SET NULL). Index `templates_owner_id_idx`.

**`gallery_items`** (was `photos`): id text PK, data jsonb NOT NULL, created_at timestamptz NOT NULL now(),
owner_id uuid default auth.uid(), trip_id text → trips SET NULL, blog_id text → blogs SET NULL,
location_id text → locations SET NULL. Indexes on `trip_id`, `blog_id`, `location_id`, `owner_id`.

**`locations`** (was `pins`): id text PK, data jsonb NOT NULL, created_at timestamptz NOT NULL now(),
owner_id uuid default auth.uid(), name text, lat double precision, lng double precision,
country_code text, city text. Indexes `locations_country_city_idx (country_code, city)`, `locations_owner_id_idx`.

**`trips`**

| Column | Type | Null | Default |
|---|---|---|---|
| id | text | no | PK |
| location_id | text | no | FK locations **CASCADE** |
| title | text | no | CHECK `length(btrim(title)) > 0` |
| start_date / end_date | date | no | CHECK `end_date >= start_date` |
| data | jsonb | no | `'{}'` |
| owner_id | uuid | yes | auth.uid() |
| created_at / updated_at | timestamptz | no | now() |

Indexes on `location_id`, `start_date`, `owner_id`. Deferred constraint trigger `trips_check_shrink`.

**`trip_companions`**: id text PK default `gen_random_uuid()::text`, trip_id text NOT NULL → trips CASCADE,
start_date/end_date date NOT NULL (CHECK end ≥ start), companion_names text[] NOT NULL default `'{}'`
(CHECK `cardinality > 0`), created_at. Indexes `(trip_id)`, GIN `(companion_names)`.

**`trip_stops`**: id text PK default `gen_random_uuid()::text`, trip_id text NOT NULL → trips CASCADE,
location_name text NOT NULL (CHECK non-blank), country, country_code, continent text,
latitude/longitude double precision (CHECK both null or in range), start_date/end_date date NOT NULL
(CHECK end ≥ start), sequence_order integer NOT NULL default 0, created_at.
Indexes `(trip_id, start_date, sequence_order)`, `(continent, country_code)`.

**`profiles`**: id uuid PK → auth.users CASCADE, email text, username text NOT NULL
(unique index on `lower(username)`), role text NOT NULL default `'pending'`
(CHECK in `pending, user, admin, super_admin`), created_at.

**`section_comments`**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | default gen_random_uuid() |
| blog_id | text NOT NULL | → blogs CASCADE |
| section_id | text NOT NULL | CHECK length 1–120 |
| body | text NOT NULL | CHECK trimmed length 1–2000 |
| user_id | uuid | → auth.users SET NULL; set by trigger |
| author_name | text NOT NULL | CHECK trimmed length 1–60 |
| author_email | text | guests only; **hidden from readers** by column grants |
| author_avatar | text | |
| is_guest | boolean NOT NULL default true | set by trigger |
| created_at | timestamptz NOT NULL now() | |
| author_ip_hash | text | salted SHA-256 of client IP; hidden |

Indexes `(blog_id, created_at)`, `(author_ip_hash, created_at)`, `(user_id)`.
**Column-level grants** (must survive the move): `anon`/`authenticated` may SELECT
`id, blog_id, section_id, body, user_id, author_name, author_avatar, is_guest, created_at` and
INSERT `blog_id, section_id, body, author_name, author_email`. `authenticated` may DELETE.

**`section_reactions`**: PK `(blog_id, section_id, emoji, reactor)`, blog_id → blogs CASCADE,
emoji CHECK in ❤️ 👏 😍 📍 😂, reactor text (`u:<uid>` or `g:<guest key>`), created_at.
RLS on with **no policies** (deny-all); reached only through the two reaction RPCs.

### 4.3 RLS policies (live)

| Table | Policy | Cmd | Roles | Rule |
|---|---|---|---|---|
| blogs | public read blogs | SELECT | anon, authenticated | `status = 'published' or is_admin()` |
| blogs, templates, gallery_items, locations, trips, trip_companions, trip_stops | admin insert/update/delete `<label>` | INSERT / UPDATE / DELETE | authenticated | `(select is_admin())` |
| templates | public read templates | SELECT | anon, authenticated | `true` |
| gallery_items | public read photos | SELECT | anon, authenticated | `true` |
| locations | public read pins | SELECT | anon, authenticated | `true` |
| trips / trip_companions / trip_stops | public read … | SELECT | anon, authenticated | `true` |
| profiles | read own or all as super admin | SELECT | authenticated | `id = auth.uid() or my_role() = 'super_admin'` (no insert/update/delete policies; writes only via definer functions/trigger) |
| section_comments | read comments on visible posts | SELECT | anon, authenticated | parent blog published or admin |
| section_comments | comment on published posts | INSERT | anon, authenticated | parent blog published |
| section_comments | delete own comment or moderate | DELETE | authenticated | `user_id = auth.uid() or is_admin()` |
| section_reactions | none | | | deny-all, RPC only |

Admin policy labels: `blogs`, `templates`, `gallery items`, `locations`, `trips`, `trip companions`, `trip stops`.

**Storage policies (`storage.objects`)**

| Policy | Cmd | Rule |
|---|---|---|
| admin read media | SELECT | `bucket_id='media' and is_admin()` |
| admin upload media | INSERT | `bucket_id='media' and is_admin()` |
| admin delete media | DELETE | `bucket_id='media' and is_admin()` |
| admin read blog audio | SELECT | `bucket_id='blog-audio' and is_admin()` |
| admin upload blog audio | INSERT | `bucket_id='blog-audio' and is_admin()` |
| admin update blog audio | UPDATE | `bucket_id='blog-audio' and is_admin()` |
| admin delete blog audio | DELETE | `bucket_id='blog-audio' and is_admin()` |

Public reading works through the **public bucket URL** (`/object/public/...`), which skips RLS.
Anonymous users can't list buckets.

### 4.4 Functions (live)

| Function | Security | Callable by | Purpose |
|---|---|---|---|
| `my_role()` | definer | everyone (used in RLS) | current user's `profiles.role` |
| `is_admin()` | definer | everyone (used in RLS) | role in admin/super_admin |
| `handle_new_user()` | definer | trigger only | create profile on sign-up; first user → super_admin, else pending |
| `set_user_role(uuid, text)` | definer | authenticated (checks super_admin) | change role |
| `reject_account(uuid)` | definer | authenticated (checks super_admin) | delete a pending `auth.users` row |
| `purge_unconfirmed_signup(text)` | definer | anon, authenticated | delete unconfirmed `@users.skywalker.app` users |
| `stamp_blog_author()` | definer | trigger only | write `data.authorName` from `display_name`/username |
| `restamp_blog_authors()` | definer | trigger only | re-stamp posts when `display_name` changes |
| `restamp_comment_avatars()` | definer | trigger only | update `author_avatar` on comments when avatar changes |
| `stamp_section_comment()` | definer | trigger only | decide guest vs member, sanitize, validate email, **IP-hash rate limit** (5 per 10 min, no duplicate within 1 h); reads `request.headers` (`cf-connecting-ip`, `x-forwarded-for`, `x-real-ip`) |
| `section_reactor(text)` | definer | nobody (internal) | reactor id |
| `section_reaction_counts(text, text)` | definer | anon, authenticated | per-section counts + "mine" |
| `toggle_section_reaction(text, text, text, text)` | definer | anon, authenticated | add/remove reaction |
| `save_trip(jsonb, jsonb, jsonb, boolean)` | **invoker** | authenticated (checks admin) | create (`is_new` true), edit-only (false) or upsert (null) a trip, then replace companions and stops, in one transaction |
| `unfile_location_children()` | invoker | trigger only | before a location is deleted: delete its trips, then unfile its posts and photos |
| `admin_storage_usage()` | definer, `search_path=''` | authenticated (checks admin) | storage/DB size breakdown; reads `storage.objects`, `pg_database_size` |
| `admin_storage_files()` | definer, `search_path=''` | authenticated (checks admin) | every stored file with the records that reference it (Settings file manager) |
| `sync_trip_data()` | invoker | trigger | mirror trip columns into `data`, bump `updated_at` |
| `sync_blog_hierarchy()` | invoker | trigger | derive `location_id` from trip; mirror `pinId`/`tripId` into `data` |
| `sync_gallery_item_hierarchy()` | invoker | trigger | derive trip/location from post/trip; mirror into `data` |
| `cascade_trip_location()` | invoker | trigger | trip moves → its posts/photos move |
| `cascade_blog_trip()` | invoker | trigger | post changes trip or location → attached photos follow |
| `check_trip_companion_bounds()` | invoker | trigger | companion dates inside trip |
| `check_trip_stop_bounds()` | invoker | trigger | stop dates inside trip |
| `check_trip_shrink()` | invoker | deferred constraint trigger | trip can't shrink past companions/stops |

### 4.5 Triggers (live)

| Table | Trigger | Timing | Function |
|---|---|---|---|
| auth.users | on_auth_user_created | AFTER INSERT | handle_new_user |
| auth.users | on_auth_user_display_name_change | AFTER UPDATE OF raw_user_meta_data | restamp_blog_authors |
| auth.users | on_auth_user_avatar_change | AFTER UPDATE OF raw_user_meta_data | restamp_comment_avatars |
| blogs | blogs_sync_hierarchy | BEFORE INSERT/UPDATE | sync_blog_hierarchy |
| blogs | blogs_stamp_author | BEFORE INSERT/UPDATE | stamp_blog_author |
| blogs | blogs_cascade_trip | AFTER UPDATE OF trip_id, location_id (when either changed) | cascade_blog_trip |
| gallery_items | gallery_items_sync_hierarchy | BEFORE INSERT/UPDATE | sync_gallery_item_hierarchy |
| locations | locations_unfile_children | BEFORE DELETE | unfile_location_children |
| trips | trips_sync_data | BEFORE INSERT/UPDATE | sync_trip_data |
| trips | trips_cascade_location | AFTER UPDATE OF location_id | cascade_trip_location |
| trips | trips_check_shrink | AFTER UPDATE OF start_date, end_date, DEFERRABLE INITIALLY DEFERRED | check_trip_shrink |
| trip_companions | trip_companions_check_bounds | BEFORE INSERT/UPDATE | check_trip_companion_bounds |
| trip_stops | trip_stops_check_bounds | BEFORE INSERT/UPDATE | check_trip_stop_bounds |
| section_comments | stamp_section_comment | BEFORE INSERT | stamp_section_comment |

**Triggers on `auth.users`** are the most fragile part of a move: a dump of `public` alone
won't include them, and they must be recreated after `auth` exists.

Restore note: `blogs` BEFORE triggers rewrite `data` on every insert. When restoring
**data-only** dumps, either disable triggers (`session_replication_role = replica`) or
accept the re-stamping. Stamping is deterministic, so the result is the same as long as
`auth.users`/`profiles` are restored **before** `blogs`.

---

## 5. Storage buckets (live)

| Bucket | Public | Size limit | Allowed MIME | Contents / path layout |
|---|---|---|---|---|
| `media` | yes | 50 MB (52428800) | any (null on purpose: HEIC with no MIME type) | `<yyyy-mm-dd>/<uuid>.<ext>` photos, videos, canvas audio; `drawings/<yyyy-mm-dd>/<uuid>.png` |
| `blog-audio` | yes | 25 MB (26214400) | audio/mpeg, audio/mp3, audio/mp4, audio/x-m4a, audio/m4a, audio/aac, audio/wav, audio/x-wav, audio/wave, audio/vnd.wave | background music |

Free-tier quotas (1 GB storage, 500 MB DB) are **hard-coded** in `src/lib/storageUsage.js:5`
(`FREE_TIER`) for the Settings meters. On the NAS these numbers become meaningless; change
them in code later if wanted.

---

## 6. Environment variable names

**App (Vite, baked into the client bundle at build time):**

| Name | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | API base URL. On the NAS: the self-hosted Kong/API URL |
| `VITE_SUPABASE_ANON_KEY` | publishable/anon key (never a service-role key) |

(Vite built-ins also read: `BASE_URL`, `DEV`.)

**Maintenance scripts (shell only, never in `.env`):**

| Name | Used by |
|---|---|
| `SUPABASE_URL` | `scripts/photo-privacy/lib/storage.mjs` (falls back to `VITE_SUPABASE_URL`) |
| `SUPABASE_SERVICE_ROLE_KEY` | `scripts/photo-privacy/*` writes |
| `STRIP_ALL_CONFIRMED` | safety flag in `strip-existing.mjs` |

**New ones a self-hosted Supabase stack will need** (names from its `.env` template; set your own values):
`POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, `DASHBOARD_USERNAME`,
`DASHBOARD_PASSWORD`, `SITE_URL`, `API_EXTERNAL_URL`, `SUPABASE_PUBLIC_URL`,
`ENABLE_EMAIL_SIGNUP`, `ENABLE_EMAIL_AUTOCONFIRM` (set **true**: no mail can be confirmed),
`DISABLE_SIGNUP` (false), plus the storage file-size limit variable. Check the current
template, as the names change between releases.

`.mcp.json` points at the hosted Supabase MCP endpoint (OAuth, no secrets). It won't apply to a NAS.

---

## 7. Drift: code, migration files and the live database

As of 2026-12-05 the live migration history covers **all 24 files** and every one's effect
is present live. Before that day the history ended at `20261125040814_admin_storage_usage`.
Four files had been applied by hand and were recorded afterwards (history rows only, the
live objects were checked first), and `admin_storage_files` was applied that day:

| Migration file | In repo | Recorded live | Effect present live? | Consequence |
|---|---|---|---|---|
| `20261021040000_blog_drawings_bucket.sql` | **deleted** (staged) | no | no: no `blog-drawings` bucket | fine. Drawings now go to `media/drawings/` (`drawings.js:137`) |
| `20261202000000_restamp_comment_avatars.sql` | yes | yes (recorded 2026-12-05) | **yes** (function + `on_auth_user_avatar_change`) | applied by hand earlier; history now matches |
| `20261202010000_admin_storage_files.sql` | yes | yes (applied 2026-12-05) | yes | Settings file manager (`storageUsage.js:41`) works again |
| `20261203000000_blog_photos_follow_location.sql` | yes, **untracked in git** | yes (recorded 2026-12-05) | **yes** (trigger now fires on `trip_id, location_id`) | applied by hand earlier; history now matches |
| `20261203010000_location_delete_order.sql` | yes, untracked | yes (recorded 2026-12-05) | yes (`unfile_location_children` + `locations_unfile_children`) | applied by hand |
| `20261203020000_save_trip_edit_guard.sql` | yes, untracked | yes (recorded 2026-12-05) | yes (live `save_trip` has 4 args, `is_new` default null) | applied by hand. Code still calls it without `is_new`, so it behaves as the old upsert until `tripStore.js:148` TODO is done |

Other things that exist **in code or live but not in any migration file**:

- `anon`, `authenticated`, `service_role` roles and Supabase's default table grants (§4).
- `auth` and `storage` schemas and their own triggers (`storage.buckets`/`storage.objects`
  lifecycle and `update_updated_at_column` triggers belong to Supabase, not this app).
- The `supabase_realtime` publication itself (migrations only add tables to it if it exists).
- `request.headers` GUC (set by PostgREST) read in `stamp_section_comment`.
- `pgcrypto` installed in schema `extensions`.
- Dashboard settings listed in §3.7.
- `src/types/hierarchy.d.ts` was generated from `supabase gen types` on 2026-11-24 and may lag the schema.

**Implication:** the 24 files, applied in order, now reproduce the live `public` schema, so
either a live schema dump or "migrations + data" works for the NAS. Dashboard settings and
the Supabase-provided pieces above still have to be set up separately.

---

## 8. What a full backup must contain

1. **Postgres roles** (`supabase db dump --role-only`)
2. **Schema** of `public` plus app objects in `auth`/`storage` (the three `auth.users` triggers, storage policies, bucket rows)
3. **Data**: `public.*`, `auth.users` + `auth.identities` (**contains password hashes; treat the dump as a secret**), `storage.buckets`, `storage.objects` (metadata rows)
4. **Storage files**: the actual objects in `media` and `blog-audio` (they live in Supabase's object store, **not** in the database dump)
5. Repo: `.env` values recorded somewhere safe (not in git), `photo-map.config.json` and `photo-map.manifest.json` (gitignored, local only)

Sketch (placeholders only):

```sh
# Connection string from Dashboard → Project Settings → Database (keep it out of git)
supabase db dump --db-url "<DB_URL>" --role-only -f roles.sql
supabase db dump --db-url "<DB_URL>"             -f schema.sql
supabase db dump --db-url "<DB_URL>" --data-only --use-copy -f data.sql
# Storage objects: download each bucket, e.g. with the CLI's experimental
# `supabase storage cp -r ss:///media ./media` (check `supabase storage --help`),
# the S3-compatible endpoint, or a script using the service-role key.
```

Free-tier note: inactive free projects get **paused**, and there are no automatic
downloadable backups on Free. Run the dump on a schedule (e.g. Synology Task Scheduler)
into a NAS share with Hyper Backup on top.

---

## 9. NAS-specific gotchas

1. **Absolute upload URLs in `jsonb`.** Every `data` column (blogs, templates, gallery_items,
   locations, trips) stores `https://<old-host>/storage/v1/object/public/<bucket>/<path>`.
   After restoring, rewrite the host part (e.g. `update ... set data = replace(data::text, '<old>', '<new>')::jsonb`,
   with triggers in mind; see §4.5), or keep a reverse-proxy alias. `section_comments.author_avatar`
   and `user_metadata.avatar` hold avatar ids, not URLs.
2. **Client IP for guest-comment rate limiting.** `stamp_section_comment` hashes
   `cf-connecting-ip` → `x-forwarded-for` → `x-real-ip`. Behind Synology's reverse proxy,
   make sure `X-Forwarded-For`/`X-Real-IP` reach PostgREST via Kong. Otherwise every guest
   shares one hash and the whole site gets 5 guest comments per 10 minutes. The code
   comment treats `cf-connecting-ip` as unforgeable, which only holds behind Cloudflare.
3. **Upload size.** 50 MB in three places on Supabase (bucket, global limit, `files.js`).
   On the NAS also raise the reverse-proxy body size (nginx `client_max_body_size`) and the
   self-hosted storage file-size limit.
4. **Auth without email.** Turn on autoconfirm and leave SMTP unset. Synthetic `@users.skywalker.app`
   addresses are never mailed. Existing users keep their passwords if `auth.users` is restored
   as-is **and** the stack uses compatible GoTrue settings.
5. **JWT secret changes.** A new stack has a new `JWT_SECRET`, so a new anon key. Rebuild the
   front end with the new `VITE_SUPABASE_ANON_KEY`. Existing browser sessions will be signed out.
6. **Realtime** needs the `supabase_realtime` publication to hold the six tables in §3.5
   (a schema dump includes `ALTER PUBLICATION`; check after restore).
7. **Postgres version**: live is 17. Use the same major version in the self-hosted stack.
8. **Resources**: the self-hosted stack is roughly 10 containers. Check the NAS model's RAM
   (several GB recommended) before committing.
9. **HTTPS** is needed for the PWA, service worker and secure cookies. Use Synology's
   certificate (Let's Encrypt) on the reverse proxy for both the front end and the API host.
