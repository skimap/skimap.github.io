# Safety checks, undo and freshness

Status: approved by the owner on 2026-12-22; items 1 to 5 built. Item 6 is the owner's restore test.

1. **Check before publishing.** Before the manifest changes, compare with the live build. Stop, keep the old map and fail the
   run when a resort that had segments has none, when a resort's **skied length** falls by over 20 %, or when the
   recorded descents drop over 10 %. A planned change passes with a workflow input (`accept_changes`); its reason is
   printed in the log. The report lists the numbers per resort. Studio decisions of the day are counted first,
   so a clean-up by the editor is not an alarm. Length and not the number of segments, because the new cuts make fewer, longer segments on
   purpose. The first build with new segmenting still uses `accept_changes`, with its reason.
2. **Undo.** A "Back to the previous map" button in the Studio (owner and editor), with a confirmation. It points the
   manifest at the previous build. Two builds are kept today (`keep_track_builds` 2): keep 3, never prune the live one, and
   the next nightly publishes normally. Undo goes back one whole **build**. Swapping in a new basemap later (build speed S2)
   changes the same build in place and takes no slot. After an undo, automatic builds pause until the owner allows them, or the same fault returns. Map keys stay in GitHub, so the button starts a small workflow; the day server
   never gets them.
3. **Warning.** The day server's timer reads the public manifest. When the map is over 24 hours old, or the last build
   failed, the owner gets a push message (`day/webpush.py`), once per incident, and one when it works again.
4. **"Your day is on the map".** After a build that holds a visitor's new day, a push to those who turned it on for their
   account. Opens the map at that day. Asked for after an upload, never on arrival.
5. **Freshness.** The segment card shows the latest **winter** ("Last recorded in winter 2026/27"); older than 3 winters is marked.
   Never a month or a day: visitors' days are public with their season only (`date` is null in `descents.json`), and it stays that way.
6. **Restore test** (owner, about 30 minutes, nothing to build): restore the newest backup into an empty folder, compare the
   number of tracks, open two of them. The session writes the exact commands from the backup docs.

Order: 1 and 2 before any new segmenting goes live. 3 comes with S8, because both touch the timer on the VM. 4 and 5 after
the segmenting.
