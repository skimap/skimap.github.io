# Licences of the data

The program code is under the licence in [LICENSE](LICENSE). The data is not: this page says what applies to it.

| Data | Where | Licence |
|---|---|---|
| Lifts, official runs, ski areas and everything made with them: slope sections, routes, estimates for Europe, area lists | the map files on `tiles.siterkep.hu` (`tracks`, `segments`, `surface`, `europe` `.pmtiles`; `segments`, `areas`, `routes`, `routes-eu`, `resorts`, `offline` `.json`, `cards/eu/`), and in this repository `json/ski_areas/`, `json/slopes/`, `frontend/public/day-resorts.json`, `day/resorts.json`, `day/slopes.bin` | [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), through [OpenSkiData](https://openskidata.org) / [OpenSkiMap.org](https://openskimap.org), which also uses [Skimap.org](https://skimap.org), [Who's On First](https://whosonfirst.org) and © [Mapterhorn](https://mapterhorn.com/attribution) |
| The background map, the towns near each ski area and the huts | `base/…` and the towns in `areas.json` on `tiles.siterkep.hu`, `tools/towns.tsv.gz` in this repository; the huts, with their hours, websites and phones, `huts.json` there and `tools/huts.tsv.gz`, `tools/hut_info.tsv.gz` here | ODbL 1.0. © OpenStreetMap contributors, made with [Protomaps](https://protomaps.com) |
| Heights, terrain shading | `base/…`, and inside steepness, sun and routes | Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30 |
| Tree heights used for the shade | inside `sun` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). ETH Zurich, Lang et al. 2022 |
| Weather | asked while the app runs, not stored here | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Open-Meteo.com](https://open-meteo.com/) |
| Which lifts and slopes are open | asked while the app runs, not stored here; the names and measures of the lifts and slopes that are reported on in `tools/status_names.tsv.gz` | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). LiftRadar ([liftradar.eu](https://liftradar.eu/)), which reads the resorts' own pages; the app names those that ask for it |
| Hours of lifts in South Tyrol | in `tools/status_names.tsv.gz` and `status/` on `tiles.siterkep.hu` | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). [Open Data Hub](https://opendatahub.com/) |
| Map lettering (Noto Sans) | `assets/fonts/` on `tiles.siterkep.hu` | [SIL Open Font License 1.1](frontend/font-license.txt) |
| Recorded ski days | not in this repository any more; its old versions hold some | They belong to the people who recorded them. They were given for making this map; no licence for other uses is given |

If you publish something made from the map files, name the sources above, and offer a database made from the ODbL files under the ODbL too.
