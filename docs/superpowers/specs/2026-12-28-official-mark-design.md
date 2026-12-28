# Approve and Official as two marks: design

**Why.** In the Studio, approving a file also made it official: for a skier's day both buttons (and "Mark as checked" on a report) set `parts.official`, and the Official filter listed every archive file. There was no way to take Official back later than the next Undo, and skiers' days had no date.

**What the owner approved**

- A file is official only when somebody pressed Official. Official also approves the file.
- "Nem hivatalos" / "Unofficial" (key U) beside Official, on one file or many. It takes back the mark only; the approval stays.
- No file keeps the old mark: every file starts as not official, skiers' days and archive files alike. Approvals stay.
- The Studio shows the day a track was skied, in the list and in the open file. Only owners and editors see it; one sentence in the privacy notice says so.
- Nothing changes on the map. A report on an approved day still waits for a person.

**Approaches**

1. *A new column `tracks.official` for the mark; `parts.official` keeps its meaning for the server, "a person approved this run"* (chosen). The new column starts at 0, which is just what "no file keeps it" asks for, and nothing that guards approved days moves.
2. A new column for the approval, `parts.official` as the mark. The names would be right, but every stored day needs a migration, and reports, re-cleaning and the export would have to change together.
3. Only the filter and the button in the app. The server could not tell the two apart.

**Details**

- Official on an archive file does what Approve does (an unsorted file goes on the map), shows a hidden file again and sets the mark.
- "Mark as checked" on a report in the Studio sends a new action, `accept`: approve without the mark. "Mark official" in the owner's phone list still sends `official`.
- An undone approval never leaves the mark behind; an approval cannot be undone from the list of changes while a later Official stands on it (`changed_since`, as for any later change).
- `unofficial` does not stamp the file as changed: the map does not wait for anything.
- A day's date is `uploads.date`, read when the row is made; it is not copied, so it cannot go stale.
- New server and old app: works as before. New app and old server: Unofficial stays off, because no row says `official`.
