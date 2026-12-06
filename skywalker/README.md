# Skywalker

A travel journal you lay out like a scrapbook. Write stories on a free-form canvas
(photos, polaroids, collages, stickers, notes, video, music), pin them to places on a
3D globe, group them into multi-stop trips, and browse every photo in a gallery.
Readers can comment and react to each section of a story.

Built with React 19, Vite 6, Tailwind 4, MapLibre GL JS (OpenFreeMap tiles) and Supabase.
It also installs as a PWA (iOS and Android).

## Quick start

```sh
nvm use            # Node 24 (from .nvmrc); package.json requires >= 22
npm ci
cp .env.example .env   # optional: leave the key blank for mock mode
npm run dev
```

Then open http://localhost:5173.

## Environment variables

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL (Dashboard → Project Settings → API) |
| `VITE_SUPABASE_ANON_KEY` | The project's **publishable / anon** key |

Only use the publishable key. Every `VITE_*` variable ends up in the client bundle,
so a `service_role` key must never go here.

## Two data modes

The app picks its backend at startup ([src/lib/supabase.js](src/lib/supabase.js)):

- **Supabase mode**: both env vars are set. Data, auth, storage and realtime come
  from Supabase, and access is enforced by RLS.
- **Mock mode**: either var is unset. The stores (`collection.js`, `blogStore`,
  `commentStore`, `tripStore`) read and write `localStorage` instead
  ([src/lib/storage.js](src/lib/storage.js)), with fake latency so the Promise API
  behaves the same. There is no sign-in, and editing is always allowed. This is useful for
  UI work offline. It is also what CI builds.

Every feature should work in both modes.

## Accounts and roles (Supabase mode)

Roles: `pending` → `user` → `admin` → `super_admin`.

- The **first** account to sign up on a fresh project becomes `super_admin`.
- Everyone after that starts as `pending` and can't do anything until a super admin
  approves them (or rejects them, which deletes the sign-up) on `/account`.
- Anyone can read published stories. Only `admin` / `super_admin` can create, edit or
  delete content.

## Database migrations

The schema lives in [supabase/migrations/](supabase/migrations/), as timestamped SQL
files. Apply them **in filename order** to a new project, for example with the
Supabase CLI:

```sh
supabase link --project-ref <your-ref>
supabase db push
```

The data model (locations/pins, trips and trip stops, blogs, photos) is described in
[docs/data-architecture-spec.md](docs/data-architecture-spec.md); its status note at the
top says which parts of the proposal shipped. The canvas editor's original design is
archived in [docs/archive/canvas-editor-spec.md](docs/archive/canvas-editor-spec.md); the
editor that shipped differs, and the note at the top lists how.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm run lint` | ESLint over the whole project |
| `npm test` | Run the Vitest unit tests once (`src/**/*.test.js`) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run pwa-assets` | Regenerate PWA icons and splash screens in `public/pwa/` from `art/brand/logo.png` |
| `npm run scrapbook-art` | Cut the sticker sheets in `art/sheets/*.svg` into `public/scrapbook/` and update `src/data/scrapbookArt.json` |
| `npm run photo-map` | Publish your allowlisted photos to the `/globe` photo map (see [Photo map](#photo-map)) |
| `npm run photo-privacy:audit -- --list <objects.json>` | Read-only report of stored files that still carry GPS (see [Photo privacy](#photo-privacy)) |

Unit tests sit next to the module they cover (`src/lib/geo.js` → `src/lib/geo.test.js`)
and import `describe`/`it`/`expect` from `vitest` explicitly. CI
([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs `npm ci` → `lint` →
`build` → `test` on Ubuntu for every push to `main` and every PR.

## Photo map

`/globe` is the one globe page (`/maps` redirects there; the homepage's
globe section is the same component without the photo map). It shows a
heatmap of your photos, a sheet of them by day, and a Places screen, from
one dataset:

- **The site's own photos**: gallery uploads and every photo in a published
  post (cover, canvas, collage). One without GPS of its own sits at its
  post's place, else its trip stop, trip or pin, and takes the post's date
  ([src/lib/sitePhotos.js](src/lib/sitePhotos.js)).
- **Photos you publish with `npm run photo-map`** (below). The import skips
  any photo that's already in a post or the gallery (same capture minute
  and pixel size), so each shows once.

Until you publish any, `npm run dev` adds generated sample data (never
included in a build).

### Adding your own photos

1. **Put the photos in a folder outside the repo** (for example
   `C:/Users/you/Pictures/photo-map-source`). Phone exports (JPEG, HEIC) and
   Google Takeout folders both work; Takeout's `.json` sidecars are read
   when a photo's own EXIF has no location or date. (`photo-map-source/`
   inside the repo is gitignored too, but outside is safer.)
2. **Copy `photo-map.config.example.json` to `photo-map.config.json`**
   (gitignored) and set:
   - `sourceDir`: that folder.
   - `allowlist`: the photos to publish, as paths relative to `sourceDir`.
     `*` matches within a folder, `**` any folders (`"2025/japan/*.HEIC"`,
     `"best/**"`). Or list them one per line in a text file and set
     `allowlistFile`. **Nothing else is ever published.**
   - `sources` (optional): what the viewer's Info shows as each photo's
     source, by folder: `{ "match": "nas/**", "label": "NAS" }`. Photos
     with a Google Takeout sidecar are "Google Photos" automatically; the
     rest get `defaultSource`.
   - `postLinks` (optional): tie photos to a post, so the viewer links to it:
     `{ "match": "2025/japan/**", "blogId": "<post id>" }`. Without a rule, a
     photo links to a published post whose dates include its day and whose
     location is within 50 km.
   - `hiddenZones`: places never to show, such as home and work:
     `{ "name": "Home", "lat": …, "lng": …, "radiusKm": 1.5 }`. The radius
     must be at least 1 km (the import refuses smaller ones).
3. **Dry run:** `npm run photo-map -- --dry-run`. It prints what would be
   published, grouped by place, and every photo it skipped with the reason:
   not on the allowlist (counted, never opened), no GPS, no date, already on
   the site, inside a hidden zone, unsupported (videos), or unreadable.
   Nothing is written. (The "already on the site" check reads your site's
   public posts and gallery with the key in `.env`; `--no-site-check` skips
   it.)
4. **Publish:** `npm run photo-map`. The first run downloads GeoNames place
   names once (~2.5 MB, into `scripts/.cache/`); after that it works
   offline.
5. **Review** with `npm run dev` → `/globe` before committing anything:
   `public/photo-map/` is gitignored until you remove that line from
   `.gitignore`.

Re-running is safe: unchanged photos aren't re-encoded, ids stay the same
(kept in the gitignored `photo-map.manifest.json`), and photos you take off
the allowlist disappear from `public/photo-map/`.

### What gets published, and what doesn't

- **Position:** hidden zones are checked on each photo's true position;
  survivors are rounded to 2 decimals (about 1 km), and the rounded point is
  checked against the zones again. No other offset is added.
- **Date only:** `takenAt` is a day (`2025-04-23`), never a time; output
  files are named by random id, not by date or original name.
- **Images:** re-encoded to WebP with sharp (full size ≤ 2048 px, 256 px
  square thumbnails) with no EXIF, GPS, XMP or camera data; rotated upright
  first. HEIC is converted with `heic-convert`.
- **Place names:** the nearest city or regional seat from GeoNames
  (CC BY 4.0), credited in the map's attribution line.

## Photo privacy

**New uploads** (gallery, post covers, canvas photos) are cleaned in the
browser before they're stored ([src/lib/stripMetadata.js](src/lib/stripMetadata.js)):
JPEG, PNG and WebP lose their EXIF/GPS/XMP/IPTC losslessly (JPEGs keep only
their orientation, so they stay upright); other photo formats are
re-encoded to JPEG, or refused if the browser can't. The date and location
used to place a photo on the globe are still read from the original first.
MP4/MOV videos lose their location ([src/lib/stripVideoLocation.js](src/lib/stripVideoLocation.js)):
everything in `udta` except camera make/model, software and date (so `©xyz`,
`loci`, XMP, Samsung `smta` and unknown vendor atoms), Apple's
`com.apple.quicktime.location.*` values, XMP and Samsung `sefd` boxes are
blanked in place, and timed metadata tracks that can carry a location
(iPhone `mebx` with location keys, GoPro `gpmd`, `camm`…) have their samples
zeroed and the track removed. The clip isn't re-encoded: same size, same
audio and video data. If a location can't be removed safely (a fragmented
file, sample tables that don't add up) or is still readable afterwards,
the upload is refused with a message. WebM is uploaded as it is (it has
no standard location field).

**Files stored before this** can still carry GPS. Check them (read-only):

```sh
# storage listing, e.g. from the Supabase SQL editor, saved as objects.json:
#   select name, metadata->>'mimetype' as type from storage.objects where bucket_id = 'media';
npm run photo-privacy:audit -- --list objects.json
node scripts/photo-privacy/audit-git.mjs   # anything committed to git
```

Clean them with `scripts/photo-privacy/strip-existing.mjs`. Without
`--apply` it only checks. With `--apply` it backs every original up to
`~/skywalker-photo-backups/<run>/` (outside the repo, verified by SHA-256),
uploads a GPS-free copy to the **same path** (URLs don't change), and
re-downloads it to check. It needs `SUPABASE_SERVICE_ROLE_KEY` set in your
shell for that run only (never in `.env`, never committed), and refuses to
run on everything until you've tried a few (`--limit 3`).

**Restore** from a run's backup:

```sh
node scripts/photo-privacy/restore-originals.mjs --manifest ~/skywalker-photo-backups/<run>/manifest.json --apply
```

**Coordinates in the database** are saved to 2 decimals (about 1 km) for
pins, posts, trip stops and gallery photos (`roundPublicCoord` in
[src/lib/geo.js](src/lib/geo.js)), so a photo's exact GPS is never stored.
Rows saved before that are rounded by
`scripts/photo-privacy/round-coordinates.mjs`: it previews how far each one
moves, checks your hidden zones (from `photo-map.config.json`, on your
machine only) and leaves anything inside one for you to decide; `--apply`
backs the exact values up to `~/skywalker-photo-backups/db-<time>/` first,
and `--restore <that>/rows.json --apply` undoes it.

**Unused uploads** can be removed with
`scripts/photo-privacy/delete-orphans.mjs --only <path,…>`: each file is
re-checked against every table, backed up (verified), then deleted;
`restore-originals.mjs` puts them back.

## Routes

| Path | Page |
|---|---|
| `/` | Landing: hero carousel and story feed |
| `/blogs` | All stories |
| `/blogs/:id` | Read a story, with comments and reactions |
| `/blogs/new`, `/blogs/edit/:id` | Scrapbook editor (admin only in Supabase mode) |
| `/blogs/drafts` | Drafts (admin only in Supabase mode) |
| `/globe` | 3D globe with pins and trips (`/maps` redirects here) |
| `/gallery` | Photo and video gallery |
| `/account` | Sign in, profile, avatar, account approval |

## Project layout

```text
src/
  pages/        route components
  components/   UI, including Editor/Canvas (scrapbook editor) and the globe
  lib/          data stores, Supabase client, geo, EXIF, media helpers
  data/         scrapbook art catalogue, keyword dictionary
  types/        JSDoc type definitions (hierarchy.d.ts)
supabase/migrations/   database schema
public/        static assets (scrapbook art, avatars, PWA icons, countries.geojson)
art/           source artwork for the two asset scripts (not shipped)
scripts/       the asset-generation scripts
docs/          specs
```
