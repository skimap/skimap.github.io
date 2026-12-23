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

## What the bucket holds

- `latest.json`: the manifest the site reads first (cached for 60 s). It is written last, only
  after every file of a build uploaded, so a failed build never shows.
- `v/<version>/`: descent vectors, stats and heat for one build, and `manifest.json`, that build's own copy
  of `latest.json`. The three newest builds are kept, and always the live one and the one before it.
- `base/<area>-<YYYYMMDD>/`: basemap and hillshade around the tracks, cut from the Protomaps build of
  that date. Rebuilt from the newest Protomaps build when tracks reach a new area, when the zooms in
  `tools/tiles_config.json` change, or when it is older than `basemap_max_age_days` (90); those a kept
  build uses stay, older ones are deleted.
- `assets/`: fonts and map icons.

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
If a run warns that the basemap was not rebuilt, no daily file answered or the extract failed; the tracks
were still published over the previous basemap, and the next run tries again.
