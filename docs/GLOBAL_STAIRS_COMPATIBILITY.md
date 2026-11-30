# Observatory global stairs: compatibility inventory

Inventory of the existing application at f7e9d06. This checklist is a baseline for the global map work; unchecked items still need implementation or verification, not approval to remove them. The painted Kingdom map (`js/v6-map.js`) is a separate feature and is outside this work.

## Existing behavior to preserve

- [ ] The Campus Health Observatory route, the Stairs card, `stair`/`pulse` routes and `#stairs`; returning to the KMKU campus view.
- [ ] All existing `STAIRS` IDs, names, coordinates and shared points, survey overlays and F21 distinctions; missing or estimated values remain labelled. `HWCampusData` derives records without rewriting `STAIRS`.
- [ ] Search, filters, grouped markers, selection, stop disc, details, illustrative or surveyed preview, and keyboard access. Existing list/details fallback remains usable when WebGL or map data fails.
- [ ] Climb and workout forms, GPS check-in, history, visited markers, sigils, progress, Stair Sense and other features linked through `m.sid`. Old stair and pulse entries and storage keys must continue to work.
- [ ] Fantasy and realistic campus looks, illustrative terrain and contours, custom campus buildings, trees, landmarks, layers, sky/weather, compass, zoom, rotation, tilt, full screen, fit, avatar, and simulated demo walk. Campus-only scenery and local weather must not be presented as worldwide measurements.
- [ ] Pixel styling, phone layout, accessible labels, reduced motion and existing performance choices. Map attribution and scale remain visible.
- [ ] The existing file:// / standalone, offline and failed-network experiences. The service worker caches same-origin map assets on first use and does not cache external services or account requests. A global basemap needs its own explicitly documented availability and attribution.
- [ ] Live device location is memory-only, never published or included in saved camera state. Manual browsing must work without location permission.

## Integration constraints

- `observatory/map.js` currently has campus bounds, minimum zoom 15.5, generated local terrain and campus GeoJSON. `observatory/main.js` lazily loads it and its data. The caller is `js/v6-campus.js`; the existing controller exposes selection, camera, layers and lifecycle methods.
- `HWStairs` resolves selections against `STAIRS`, assumes a campus angle/category in its picker and uses fixed step arrays for the campus records. Shared records need a separate supported selection path, with absent measurements explicitly unknown. A persistent shared ID in `m.sid` must remain meaningful even when the shared service is unavailable. Do not mutate the campus list or substitute guessed measurements.
- Cloud requests use `HWCloud.api`, including refresh and the project's publishable configuration. Database migrations live in `supabase/migrations`; their RLS and grants are part of the security boundary. Publicly readable approved stops must not expose submitter identities, reports or private locations. Pending submissions require a real moderation workflow and duplicate checking on the server, not only in the UI.
- The existing map has DOM markers and screen-space clustering, 3D heart stops, terrain, models, particles, weather and an optional avatar. It caps pixel ratio at 1.5, avoids idle animation in several layers, and contains a documented workaround for terrain marker depth reads. These are hypotheses and prior observations, not a measurement of this checkout on a phone.
- No new runtime dependencies are allowed by `AGENTS.md`. The existing MapLibre distribution is pinned and vendored. A worldwide tile provider must be selected with an appropriate licence, attribution, production usage terms and configuration; the public OpenStreetMap tile servers are not an unlimited production backend.

## Verification targets

- Existing coverage: `tests/71-observatory-map*`, `72`, `74`–`90`, `91-stairs-added`, `33-stairs`, `83-stairs-in-campus`, `02-schema`, `20-pwa`, `21`–`22` cloud and `42-kingdom-map`.
- Add meaningful coverage for viewport-limited queries (including antimeridian), stale responses, clustering/selection, permission denied, offline or failed provider, duplicate submissions, moderation and reporting permissions, unknown steps, shared-ID history and the existing KMKU behavior.
- Measure a reproducible mobile viewport and device/browser, camera movement, render times or frame distribution, network and initial assets before and after. Software WebGL test results are not representative phone measurements. Do not claim an improvement without comparable measurements.

## Deployment and moderation

1. Confirm PostGIS is installed in Supabase's `extensions` schema. Apply
   `supabase/migrations/20261130000000_shared_stairs.sql` using `supabase db push`
   against the existing linked project, or run the migration in that project's SQL editor.
2. Deploy the repository's web files with the existing publishable key and authentication configuration.
   For a smoke test, submit a staircase at a public location with an account. Confirm it appears
   under **Check my submissions** and becomes discoverable after moderation.
3. Review the queue in the Supabase SQL editor as a database administrator. Use the public name,
   notes, step count, and coordinates to check whether a submission is a distinct, publicly accessible
   staircase. Leave the step count blank when unknown.

```sql
select id, name, notes, steps, extensions.st_x(position) as lng,
       extensions.st_y(position) as lat, status, created_at
from public.hw_shared_stairs
where status = 'pending' order by created_at;

select stair, reason, count(*) as reports
from public.hw_shared_stair_reports group by stair, reason;

-- Replace the UUID, then choose approved or rejected.
update public.hw_shared_stairs set status = 'approved'
where id = '00000000-0000-0000-0000-000000000000';
```

An approved stop can be set back to pending while investigating a report. A rejected
stop is hidden and does not block a later corrected submission. The duplicate radius is
12 metres, which can also flag distinct nearby stairs. The campus duplicate warning
uses the local KMKU records. Data submitted directly through the RPC still needs moderator review.

The world basemap uses OpenFreeMap vector tiles with on-map attribution. The map
starts on a globe and transitions to a flat projection on zoom. **2D view** stays
flat at all zoom levels. **World overview** returns to the globe, and the optional
**Tile grid** in the map menu shows selectable zoom-15 tile boundaries at street zoom.
The grid is drawn locally and uses the same coordinates as the map.

Standard OpenStreetMap raster tiles are requested if the vector source fails.
They require network access and follow the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
The world view does not prefetch or precache third-party tiles.

World stairs uses Mapterhorn elevation tiles in 3D from zoom 9, and OpenFreeMap
building and label data for buildings, places, streets and landmarks. The globe has a starfield and an atmospheric rim.
Its bundled overview tile uses the public-domain [Natural Earth II shaded relief](https://www.naturalearthdata.com/downloads/50m-raster-data/50m-natural-earth-2/),
resampled to a 384-pixel Web Mercator tile and drawn below the vector labels at low zoom.
Regional views show hillshade. Street view adds height-tinted buildings, landmark symbols and decorative tree canopies inside mapped parks and woods.
Canopies are illustrative and their positions do not show surveyed trees. Performance mode skips hillshade and the canopies.
Coverage and building heights depend on the map data. Choosing **2D view**, or losing access to
the elevation tiles, keeps the base map usable without relief. These sources are
credited on the map. Tapping an individual heart opens the KMKU stop panel and its
climb action. **Use my location** places the character chosen by the existing
KMKU avatar settings. **Hide character** removes the marker from the view.

The device location request recentres the World view. Tile and staircase services receive
the area being viewed as part of ordinary browsing, including after recentering. No
device location field is published or saved. A submission sends only the coordinates
the user explicitly confirms and the fields they enter. Public stop details can be viewed
without an account. Submission and reporting require sign-in.

When tiles are unavailable, the map uses a plain background and the shared list can still
work. When the shared service is unavailable, the basemap can still work, with earlier
results for the overlapping view available in memory during the same visit. The KMKU fallback
list, history, and local logging still work offline. Outside KMKU the map uses a tilted basemap with OpenFreeMap building extrusions at close zoom, the same 3D heart-stop model used at KMKU, and the keyboard-accessible results list. World hearts float and spin above the basemap while keeping their heart shape. Reduced motion holds the 3D heart still. Drawn hearts provide a fallback if the model fails to load. Building coverage and heights depend on OpenStreetMap data. The 2D view remains available. Campus models, local
weather, GPS check-in, landmarks, effects, and geometry stay in the KMKU view. Shared
sessions use the same stair entry format, with a `shared:<uuid>` ID and the saved name.
The same climb and heart-rate workout forms accept user-entered step counts. Community
step counts are displayed separately and do not fill a workout automatically.

## Performance check

A 380 × 800 Chromium viewport using SwiftShader, reduced motion, and stubbed building
models ran 30 updates with the same visible campus staircase keys. The baseline
recreated 210 cluster buttons and took 139.7 ms of synchronous JavaScript in that
sample. The updated filter recreated zero buttons and took 0.3 ms. This isolates
repeated filter work and does not measure panning frame rate or 3D rendering on a phone.
The World view caps rendering at 1.5 device pixels per CSS pixel, or one in
Performance mode. It loads its own terrain and keeps campus scenery in the campus view.

For KMKU on slower devices, select **Performance** under **Settings → Animation &
Performance → Visual Quality**. This uses the existing drawn heart stops, generated
buildings and flat tree art in place of the campus GLBs. It leaves campus controls,
selection, coordinates and logging available. Auto, Balanced and High retain the
full scene and its existing reduced-motion behavior.


## Sign-in on the replacement Supabase project

In Authentication → URL Configuration for project `eqapddliqaryydbifxob`, set
the Site URL and an allowed Redirect URL to
`https://healthwizkingom.github.io/Healthwiz-Kingdom/`. The project currently
redirects test email verification requests to `http://localhost:3000`.
Request a fresh email link after saving the settings. Public email delivery
needs a configured SMTP provider. Google sign-in needs its own OAuth setup.
The four Edge Functions are deployed to this project and need its own
`GEMINI_API_KEY` secret before the AI features can be verified.

## Shared staircase photos

A submission can include a camera photo or an existing image. The browser scales
it to at most 960 pixels on the longest edge and re-encodes it as JPEG to remove
camera metadata. The photo and stop are saved in one transaction. The public map
fetches the image only when someone opens the heart panel, and only while the stop
is approved. Moderators can inspect the pending JPEG through the database before
approving the stop. Photo records are removed when their stops are deleted.
