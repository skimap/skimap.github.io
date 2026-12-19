# Studio: a desk for curating tracks and segments

## Intent and why

The owner's father knows the Hungarian resorts on the map by heart. He wants to spend his spare time
making the map right: checking new visitor ski days, settling reports, sorting the old GPX archive,
and fixing tracks and segments that are wrong. Today none of that is possible for him: the archive
is files in a git repository, segments are recomputed every night with no way to keep a decision
about them, and the owner's tools are a phone sheet that only acts on reported tracks, one at a
time.

The studio is a separate page for him, on a laptop, where he works resort by resort and every
decision sticks.

## Decided with the owner (2026-12-19)

1. **Purpose:** both cleaning up the map's quality and managing the archive.
2. **Device and access:** a laptop browser. He signs in with his own passkey and has an *editor*
   role: everything about tracks and segments, nothing of the owner's (builds, accounts, emptying
   the bin).
3. **Where the archive lives:** moved onto the day server, next to the visitor uploads. One import
   of every GPX in `tracks/`: the files in `tracks/raw/all` are marked on the map, the ~1,400 others
   land as *unsorted*. The nightly build fetches archive tracks the way it fetches visitor tracks;
   the repository stops being where tracks live. The homeserver backup covers them.
4. **Track tools:** delete (to the bin), trim the ends, cut out a stretch in the middle (the track
   splits there), set resort / skier / date. No dragging points, no joining files.
5. **Segment decisions are tied to the place, not the id** (ids are renumbered every build):
   - *Accept:* a checked mark stored with the segment's shape; it returns to "needs review" when a
     later build's segment at that place differs by more than about 20%.
   - *Delete:* the stretch is hidden from the map and stays hidden while a rebuilt segment mostly
     covers the same ground.
   - *Edit:* which official run it belongs to (name and colour), and an override of its steepness
     grade. No moving cut points, no joining.
6. **Uploads go live first;** he checks afterwards. A new visitor ski day lands in his to-do as
   "new, not checked". Accepting marks it checked (reports then only queue, as "official" does
   today); deleting takes it off at the next build.
7. **Resort by resort:** the opening screen lists resorts with counts of what needs him (new ski
   days, reports, unsorted files, segments to review). Inside a resort: a big map on the right with
   everything there, his to-do list on the left, grouped by those four kinds; clicking an item
   highlights it on the map. The import guesses each file's resort from where it was recorded;
   files it cannot place go under "Unknown resort".
8. **Publishing:** overnight. In the studio his changes show at once (a live preview); a line says
   they go live after tonight's update. The owner keeps "Rebuild now".
9. **Full safety net:** originals are never changed (trims and cuts are stored as instructions on
   top of the original file, so any edit can be undone, also months later); deleting moves to a bin
   that only the owner can empty; every action is logged (who, what, when) and the owner gets a
   "Recent changes" list with Undo on each line.

## Goals

- He can go through a resort's backlog in one sitting without touching the phone app, git or GitHub.
- Every decision survives the nightly rebuild.
- Nothing he does can lose a recording.
- The owner can see and undo anything he did.

## Non-goals

- A general GPX editor (point dragging, joining, drawing).
- Changing how segments are cut (the terrain and the tracks decide; he only rules on the result).
- Phone layout for the studio (laptop first; it must not break on a tablet, nothing more).
- Real-time collaboration between owner and editor beyond "last write wins, everything logged".

## Anti-goals

- A decision that silently stops applying after a rebuild (segment verdicts that drift without
  returning to "needs review").
- Any path where a GPX original is overwritten or removed without the owner emptying the bin.
- A studio that needs the owner to run commands for routine work.

## Constraints

- Same stack as the rest: Python stdlib + sqlite day server (`day/`), React + TS + Tailwind +
  MapLibre front end (`frontend/`), the existing passkey sign-in, the existing nightly workflow.
- The day server runs on the owner's VM next to his game panel's nginx; no new services, no new
  ports, no stopping nginx.
- Storage stays on the VM disk (sqlite + the existing originals folder), backed up by the homeserver
  pull backup.
- Every string in Hungarian and English (the studio follows the browser language, like the app;
  his browser is presumably Hungarian).
- The tile build must keep working when the day server is unreachable: it then uses the archive as
  of the last successful export (cached in the bucket), never an empty archive.

## Approaches

- **Where the studio runs.** (a) A section inside the phone app — one code base, but the app's sheet
  model is built for phones and the studio needs a wide two-pane layout. (b) A second page of the
  same front-end build (`/studio`), sharing the map style, sign-in and API client — chosen. (c) A
  separate desktop app — duplicates sign-in and map code for no gain.
- **Where the archive lives.** (a) Keep it in git and commit his edits through the GitHub API —
  keeps history but every edit is a commit and a build trigger, and two sources of truth during the
  move. (b) The day server — chosen by the owner.
- **How segment decisions stick.** (a) Stable segment ids from the build — the cutting is
  order-dependent and would need a matching step anyway. (b) Store each decision with the segment's
  geometry and match it to the nearest rebuilt segment by overlap — chosen. The build applies hide
  and edit decisions when it exports segments; the studio shows "needs review" when the overlap
  drops under the threshold.
- **How edits reach the map.** Edits are instructions stored on the server (trim ranges, cut points,
  metadata, hidden, segment verdicts). The export applies them to the originals and hands the build
  finished GPX, so the renderer is unchanged.

## Settled after the builder check (designer's calls; the owner asked for no more questions)

1. **Unsorted files stay off the map** until he puts one on ("Add to map", the archive's form of
   Accept). Setting a resort alone does not publish. So the first build after the import draws
   exactly what it draws today (the 146 files of `tracks/raw/all`). Archive files have the same
   states as visitor days: on the map (checked or not), unsorted, in the bin.
2. **Segment data flow.** The build already publishes the segment geometries (`segments.pmtiles`,
   `segstats`); the studio reads them from the bucket. The build fetches the decisions in the same
   export as the archive and applies hide and edit decisions when it writes segments. When the day
   server is unreachable the build uses the last export it cached in the bucket (archive *and*
   decisions), never none: hidden segments must not come back.
3. **Segment review backlog.** No segment starts as "needs review" in bulk. The to-do lists only:
   reported segments, segments the build marks low-confidence (few recorded runs, or no official
   run matched), and accepted segments that drifted past the threshold. Every other segment is
   reachable on the map and can be accepted, hidden or edited from there.
4. **What segment edits touch.** A grade override replaces the grade in the segment tiles, the
   segment card's numbers and the legend colour. A hidden segment is left out of the segment tiles,
   the card and the offline index. Route planning is unchanged by both (it works on the run network,
   not on segments).
5. **Trim and cut apply to visitor days too.** One track model over both sources: edits are stored
   as point-index ranges on the stored point list of the original (the archive GPX as imported, a
   visitor upload's stored parts), so the original stays untouched and an edit is replayable.
6. **Scope.** The search and estimates work is a separate design and plan
   (`2026-12-19-europe-followups-design.md`), done before the studio.
7. **Reports.** The editor resolves reports with the same actions as the owner (hide, restore, mark
   official, dismiss). The owner's phone sheet stays as it is. Who is an editor is configured on the
   day server like the owners (an environment list next to `DAY_OWNERS`).

## Left to the builder

- The exact overlap measure for segment matching (e.g. buffered-line intersection over union) and
  how the 20% threshold maps onto it; the threshold lives in config.
- Resort guessing for the import (nearest track resort or European area centre within a radius).
- The studio's visual design within the app's existing tokens (laptop layout, two panes).
- How the live preview is drawn (client-side rendering of the edited GPX and decisions on top of
  the published tiles).
- Migration order: import, switch the build to fetch the archive, keep `tracks/` in the repository
  read-only until the owner confirms, then remove it in a separate commit the owner approves.
