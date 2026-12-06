# The vector map goes live

Date: 2026-12-06. Status: approved by the owner on 2026-12-06.

This is project 1 of 4:

1. vector map live
2. segment surfaces (`2026-12-06-segment-surfaces-design.md`)
3. offline packages
4. route planning and sharing

## Intent

The owner liked the MapLibre vector demo ("I like the vectors now"). This release puts the live site on it, keeping everything the site does today, and adds a "you are here" dot. It also lays the ground the later projects need:

- tiles on Cloudflare R2
- a self-hosted basemap that can be stored offline
- the whole tile build running in GitHub Actions

## Goals

1. **MapLibre replaces Leaflet, with parity for today's features:**
   - ski area search and markers (MapLibre's clustered GeoJSON source replaces leaflet.markercluster)
   - the steepness/heat switch and the legend
   - share links in the address (`#zoom/lat/lon[/heat]`, unchanged so old links keep working)
   - the EN/HU switch
   - the About box
2. **Descents drawn as vector lines** in the European piste colours, from the same export the demo used (about 5.6 MB). They replace the raster piste tiles.
3. **The heat map stays a raster layer** from the existing `heat.pmtiles` (about 25 MB). *My call:* it works today, and redrawing it as vectors gains nothing yet.
4. **A self-hosted winter basemap:**
   - OpenStreetMap data from the Protomaps daily build (ODbL, with attribution), styled light and wintry
   - hillshading from Copernicus GLO-30
   - one low-detail file for the whole region, plus a detailed extract around each resort

   No API key is needed, and the Carto and MapTiler code and secrets go away.
5. **A "you are here" dot.**
   - A locate button shows position and heading, and can follow the user.
   - iPhones ask for compass permission on the first tap.
   - It works without network, because GPS does not need it.
6. **Tapping a descent** opens a bottom sheet in the style of the approved segment sheet: date, length, drop, average and steepest steepness. The segment sheet replaces it in project 2.
7. **Hosting.** Tiles are served from an R2 bucket behind `tiles.siterkep.hu`.
   - The siterkep.hu DNS is already on Cloudflare's free plan.
   - CORS allows siterkep.hu and local development.
   - Cloudflare caching sits in front.
8. **Build.** A new GitHub Actions workflow runs on pushes that change `tracks/`, and on demand. It:
   - builds `ski_renderer`
   - exports descents and packs them with tippecanoe
   - packs the heat layer
   - cuts the basemap and hillshade extracts
   - uploads everything to R2 using repository secrets

   The existing Pages deploy stays as it is and points at the new tile URLs.

## Non-goals

These come later as small follow-ups: the demo's season filter, colour-blind patterns and density view. Segment surfaces, offline packages and routing are projects 2–4.

## Constraints

- **Phone first:** it must work at 375 px with touch targets of 44 px or more.
- **Hungarian and English strings.**
- **GPL-3 for the site; ODbL attribution for OpenStreetMap and OpenSkiData.**
- **R2 free tier:** 10 GB storage and 10 million reads a month, with no egress fees.
- **GitHub Pages hosts the app; R2 hosts the tiles.**
- **The GPX archive is in the repo** (`tracks/`, about 1,590 files, 220 MB).

## Approaches considered

- **Keep Leaflet and add vector tiles through a plugin.** Rejected: it is slow with this many lines, which is why vectors were dropped before.
- **Keep MapTiler or Carto as the basemap.** Rejected: their terms do not allow stored offline packages, and both need keys.
- **Picked: MapLibre with PMTiles and a self-hosted Protomaps basemap,** as proven in the demo.

## Owner's part

- Create the R2 bucket.
- Attach `tiles.siterkep.hu` to it.
- Create an R2 API token and add it as GitHub repository secrets.

Exact steps will come with the plan. Cloudflare may ask for a card to enable R2, even on the free tier.

## Unknowns and left to the builder

- **Basemap extract size.** Estimated well under the 10 GB free tier. Measure it first: the Protomaps download host was not reachable from the design session.
- **The detail:** extract zoom levels and bounds, the winter style, hillshade encoding, and how B2 uploads are retired.
