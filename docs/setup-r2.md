# Tile hosting on Cloudflare R2

The map reads its tiles from `https://tiles.siterkep.hu`: an R2 bucket behind Cloudflare.
The **Build and publish tiles** workflow (`.github/workflows/tiles.yml`) fills it. This is the
one-time setup. Cloudflare may ask for a payment card to turn R2 on, even on the free tier
(10 GB storage, 10 million reads a month, no egress fees).

1. **Bucket.** Cloudflare dashboard → R2 Object Storage → Create bucket → name `siterkep-tiles`.
2. **Domain.** The bucket → Settings → Custom domains → Connect domain → `tiles.siterkep.hu`.
3. **CORS.** The bucket → Settings → CORS policy → Add:
   ```json
   [{"AllowedOrigins": ["https://siterkep.hu", "https://www.siterkep.hu", "http://localhost:5173"],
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
7. **First build.** Repository → Actions → *Build and publish tiles* → Run workflow. The first run
   also builds the basemap and hillshade, which takes longest; later runs reuse them.
8. **Check.** Open `https://tiles.siterkep.hu/latest.json`: it should be JSON with a `version`.

## What the bucket holds

- `latest.json`: the manifest the site reads first (cached for 60 s). It is written last, only
  after every file of a build uploaded, so a failed build never shows.
- `v/<version>/`: descent vectors, stats and heat for one build. The two newest are kept.
- `base/<key>/`: basemap and hillshade around the tracks. Rebuilt only when tracks reach a new area,
  or the zooms or Protomaps build in `tools/tiles_config.json` change; the current and the previous
  one are kept, older ones are deleted.
- `assets/`: fonts and map icons.

If a run warns that the basemap was not rebuilt ("no longer exists"), the pinned Protomaps daily build
has expired. The tracks were still published over the previous basemap, but new areas have no basemap
until you set `protomaps_build` in `tools/tiles_config.json` to a recent date from
https://maps.protomaps.com/builds/ and push.
