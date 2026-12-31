# Tile hosting on Cloudflare R2

The map reads its tiles from `https://tiles.siterkep.hu`: an R2 bucket behind Cloudflare.
The **Build and publish tiles** workflow (`.github/workflows/tiles.yml`) fills it. This is the
one-time setup. Cloudflare may ask for a payment card to turn R2 on, even on the free tier
(10 GB storage, 10 million reads a month, no egress fees).

1. **Bucket.** Cloudflare dashboard → R2 Object Storage → Create bucket → name `siterkep-tiles`.
2. **Domain.** The bucket → Settings → Custom domains → Connect domain → `tiles.siterkep.hu`.
3. **CORS.** The bucket → Settings → CORS policy → Add:
   ```json
   [{"AllowedOrigins": ["*"],
     "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["range", "if-match"],
     "ExposeHeaders": ["etag", "content-length", "content-range"], "MaxAgeSeconds": 86400}]
   ```
4. **Token.** R2 → Manage R2 API tokens → Create API token → permission *Object Read & Write*,
   applied to the `siterkep-tiles` bucket only. Copy the Access Key ID and Secret Access Key;
   they are shown once. Never paste them anywhere but GitHub.
5. **GitHub secrets.** Repository → Settings → Secrets and variables → Actions → New repository secret:
   - `R2_ACCOUNT_ID`: the account ID on the R2 overview page
   - `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`: from step 4
   - `R2_BUCKET`: `siterkep-tiles`
6. **Caching.** siterkep.hu zone → Caching → Cache Rules → Create rule: hostname equals
   `tiles.siterkep.hu` → *Eligible for cache*, edge TTL *Use cache-control header if present*.
   By default Cloudflare does not cache `.pmtiles` or `.json`.
7. **CORS on cached copies.** Cloudflare caches one copy of each file and keeps the CORS header
   it was first served with. That is why step 3 allows every origin (`*`): the files are public and
   sent without cookies, so the header is then the same for every page (siterkep.hu, www., a local
   dev server). Cloudflare does not let a Transform Rule set `Access-Control-Allow-Origin` here,
   so there is no rule to add.
8. **First build.** The tiles workflow runs on its own when this branch reaches `main` (it changes
   `tools/`); you can also start it: Repository → Actions → *Build and publish tiles* → Run workflow.
   The first run also builds the basemap and hillshade, which takes longest; later runs reuse them.
   The site deploy waits for it: until `latest.json` exists the deploy workflow stops at
   *Tiles are live* and the site already online stays up, and when the tiles workflow succeeds it
   starts the deploy again. A red deploy run before the first tiles build is expected.
9. **Check.** Open `https://tiles.siterkep.hu/latest.json`: it should be JSON with a `version`. Then
   check that the CORS header survives the cache, even for a request that sent no `Origin`:
   ```sh
   curl -s -o /dev/null https://tiles.siterkep.hu/latest.json        # warms the cache, no Origin
   curl -sI -H "Origin: https://siterkep.hu" https://tiles.siterkep.hu/latest.json | grep -i -e access-control -e cf-cache
   ```
   The second command should print `access-control-allow-origin: *`. If it prints no
   `access-control` line, the map will fail in browsers for files a crawler fetched first.

## Headers

GitHub Pages cannot send headers of our own, so Cloudflare adds them. Other sites may show one page of ours inside theirs, the map of a ski area at `/embed/`, and no other: a page that people sign in on must not be shown inside a stranger's. So there are two rules, in siterkep.hu zone → Rules → Transform Rules → Modify Response Header → Create rule.

**Rule 1, the site.** *Custom filter expression* → *Edit expression*:

```
(http.host in {"siterkep.hu" "www.siterkep.hu"} and not starts_with(http.request.uri.path, "/embed/"))
```

with *Set static* for each line:

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=31536000` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Content-Security-Policy` | the line below |

```
default-src 'self'; script-src 'self' 'unsafe-inline' https://accounts.google.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://accounts.google.com; img-src 'self' data: blob: https://tiles.siterkep.hu https://*.googleusercontent.com; font-src 'self' https://tiles.siterkep.hu; connect-src 'self' https://tiles.siterkep.hu https://live.siterkep.hu https://api.open-meteo.com https://accounts.google.com https://cloudflareinsights.com; worker-src 'self' blob:; frame-src 'self' https://accounts.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'
```

The browser blocks every address that this line does not name. **Before the app loads from a new host, add the host here and in Cloudflare**, or it stays blocked on the live site. To try a changed line without blocking anything, name the header `Content-Security-Policy-Report-Only` for a while: the browser's console then says what it would have blocked. Take the rule off if anything stops working.

**Rule 2, the map for other sites.** Expression:

```
(http.host in {"siterkep.hu" "www.siterkep.hu"} and starts_with(http.request.uri.path, "/embed/"))
```

with *Set static* for `Strict-Transport-Security`, `X-Content-Type-Options` and `Referrer-Policy` as above. **No `X-Frame-Options` and no `frame-ancestors` here:** either one empties the map on every site that shows it.

Check, after both: the first command prints `x-frame-options: DENY`, the second prints nothing.

```sh
curl -sI https://siterkep.hu/ | grep -i x-frame-options
curl -sI https://siterkep.hu/embed/ | grep -i -e x-frame-options -e frame-ancestors
```

## What the bucket holds

- `latest.json`: the manifest the site reads first (cached for 60 s). It is written last, only
  after every file of a build uploaded, so a failed build never shows.
- `v/<version>/`: the files of one build (descent vectors, stats, heat, slope surfaces, routes and so on),
  `manifest.json`, that build's own copy of `latest.json`, and `hashes.json`, the SHA-256 of each file. The three
  newest builds are kept, and always the live one and the one before it.
- A file with the same bytes as the live one is not uploaded again: the new manifest names the old address, and
  phones that hold the file fetch nothing. So a manifest may name files in an older build's folder, and such a
  file stays as long as a kept build names it.
- `base/<area>-<YYYYMMDD>/`: basemap and hillshade around the tracks, cut from the Protomaps build of that date,
  and `area.json`, the map squares and zooms they were cut for and the version of the shading. Cut again when
  tracks reach a square they lack, when the zooms in `tools/tiles_config.json` change, or when older than `basemap_max_age_days` (90); those a
  kept build uses stay, older ones are deleted. A cut for new squares keeps the old ones and takes a wider
  margin around the new ones, so that the next new track nearby needs no cut.
- `basemaplow.pmtiles` beside them: zooms 0–10 once more, with only what the map style draws (`tools/basemap_style.json`).
  A phone opens the map with it, because Cloudflare keeps files up to 512 MB and the whole basemap is larger.
  Without it the app reads the whole basemap.
- A new basemap may be swapped in after the map. When there is a previous one, the cut runs beside the build:
  if it is not done in time, the map is published over the previous basemap and the new one replaces it a few
  minutes later, with its own `offline-<area>-<date>.json`.
- `assets/`: fonts and map icons.
- `t/`: a picture of each recorded ski area, which chats show for a link to it, and `pictures.json`, what each was made
  from. The workflow "Pictures of the ski areas" makes the changed ones after a map build.

## A build that loses slopes is not published

Before publishing, the build compares itself with the live map. It stops, changing nothing in the bucket, when a
ski resort's slopes are all gone or over 20 % shorter (a loss under 300 m never counts), or when there are over
10 % fewer descents. What was done on purpose in the studio does not count: hidden slopes, and tracks that were
hidden or binned (the day server names them, so redeploy it to get this). A track shortened in the studio
(trimmed or cut, not hidden or binned) is not named, so it can still stop a build. The table of every resort,
live and new, is in the run's log and summary page.

If the loss is meant: Repository → Actions → *Build and publish tiles* → Run workflow, and give the reason in
`accept_changes`. The reason is public (the run's log and summary page), so name nobody in it. Such a run counts
as yours: it also publishes while automatic builds are paused.

## What a build computes again

Results are kept between builds in the workflow's cache (`build/cache`) and in the bucket, as far as possible for each
ski area by itself, so a new resort costs its own work and not everybody's:

| Stage | Kept for each | Computed again when |
|---|---|---|
| Slope surfaces, the longest one | connected skied area | a track, official run, lift or decision **there** changes |
| Terrain shading of the basemap | map square, copied from the live basemap | the square is new, or `VERSION` in `tools/build_hillshade.py` is raised |
| European route files | ski area | its runs or lifts change, or the speed table does (when times really move) |
| Sun, European sun and terrain shading | ski area or map square, in the bucket | it is new, or its slopes change |
| `routes.json`, Europe's slopes, the basemap itself | the whole | any of their inputs change |

A change to the code or to the packages a stage runs computes that stage again for all, once. The log says how much came
from the cache: `surface: 42 areas, 40 from the cache`, `eu routes: 3029 areas, 3016 from the cache`,
`5810 tiles (5600 from the live one)`.

## The Sunday compare

Builds reuse what earlier builds computed. To find out whether that is still right, the automatic build on a Sunday
(UTC) computes everything again, publishes the fresh map, and then ends red if the cache held something else. The
phone then says "the last map update failed" (and that the old map stays up), although the new map **is** live.
To tell it from a real failure, look for `cache differs` in the run's log; it names the stage and the files.
A red run does not redeploy the site; the next build that succeeds does. Nothing has to be done unless it comes
back the next Sunday.

## Back to the previous map

If a build published a broken map: press **Back to the previous map** in the studio (owner or editor, see
[setup-day.md](setup-day.md)), or go to Repository → Actions → *Back to the previous map* → Run workflow, and give
the `version` that `https://tiles.siterkep.hu/latest.json` shows now (the run refuses if that is no longer the
live one). It writes the previous build's manifest back as `latest.json` and pauses automatic builds. A build
you start by hand (*Build and publish tiles* → Run workflow) publishes as usual and ends the pause; a build
that was already running when you went back publishes nothing.

Recorded tracks deleted or hidden since that build stay hidden in the app: it asks the day server which
ones are off the map (redeploy the server to get this). Slope surfaces and the heatmap that were made with
their help stay as they were until the next build.

`protomaps_build` in `tools/tiles_config.json` is `"latest"`: when a rebuild is due, the run checks
Protomaps' daily files (https://build.protomaps.com/YYYYMMDD.pmtiles) from today back 14 days with
`pmtiles show` and cuts from the newest one that answers. A date (YYYYMMDD) there pins that build instead.
If a run warns that the basemap was not rebuilt, no daily file answered, the extract failed or the cut was over
3 GB (then lower `resort_max_zoom`); the tracks were still published over the previous basemap, and the next run
tries again. With no previous basemap, a cut over 3 GB stops the build.
