# Finding a ski area by a nearby town: design

Approved by the owner on 25 December 2026.

**Why.** Some ski areas are better known by their town: Síaréna Vibe Park by Eplény, Kreischberg by Murau. The search knew only the ski area's own name.

**What a person sees.** "Eplény" finds Síaréna Vibe Park, "murau" finds Kreischberg. The town that matched stands under the name, before the country. Ski areas whose own name matches come first, then those found by a town, nearest first. Before anything is typed the list is as it was.

**Which towns.** At most five for each area: the three nearest towns or villages, and the two largest, all within 15 km of the slopes. Measured from the slopes, not the centre: a big area's centre can be far from its towns (KitzSki and Kitzbühel). Hungarian, English and German names count too, where OpenStreetMap has them.

**Approaches.**
- *OpenStreetMap's places, through Protomaps* (chosen): the source of the background map already, with the same licence, and it has the villages.
- *OpenSkiData's own locality*: only 1,151 of 2,472 named areas have one; Vibe Park has none.
- *GeoNames, places over about 500 people*: has no Eplény, and would be one more source to credit.

**Build time.** The town list is a file in the repository, made by hand with `python -m tools.towns OUT_DIR` and downloaded by no build. The towns are added to `areas.json` after the europe stage, outside its cache, and `tools/europe.py` does not import the new module: a change of the towns never makes that stage run again. A failure costs the towns, not the build.

**The studio** (asked for on 26 December). The list of resorts is found by a town in the same way, and a town typed as the resort of a file offers the resorts near it. The studio's names come from the day server, so the towns are those of the European area at that place (`frontend/src/studio/resortTowns.ts`).

**Not in it.** The file name suggestions of a recorded day, and searching for a town that has no ski area.
