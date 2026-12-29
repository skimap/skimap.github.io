# A name people may choose: design

**Why.** In a group everybody types a name on every device, and in the Studio every skier's day is called "Ski day", so the owners and editors cannot tell whose day they are looking at.

**What the owner approved**

- Account has an optional "Your name" field: up to 24 characters, changed or cleared at any time. Two people may have the same name. A line under it says who sees it: the group and the people who check the recordings, never the public map.
- Groups: when signed in, the name is filled in on every device; another one can be typed for a group. Groups go on working without an account.
- Studio: a ski day carries the person's name everywhere it is named (file list, open file, reports, bin, recent changes); without a name "Síelő 4f2a1c" / "Skier 4f2a1c", the last six characters of the account id. Recent changes also show the name of who made them. Archive files keep their file names.
- Owners and editors therefore see which days belong to the same person, even without a name. The privacy notice says so in both languages, and no longer says that no name is stored.
- The name goes with the account.

**Approaches**

1. *`accounts.name`, joined in when a staff answer is made* (chosen). A changed or deleted name is right everywhere at once, the log included, and nothing has to be copied or cleaned up.
2. Copying the name into `tracks.skier` at upload. It goes stale on a change, survives the account, and old days would have none.
3. The name on the device only, sent along with an upload. Not on every device, and the Studio would trust the app.

**Details**

- Characters: the group server's rules (`live/server.py` `_plain`), after joining spaces, so that every saved name is also taken by a group.
- `GET /day/me` also answers `name` (null when none). `POST /day/me {"name": text or null}` saves it; an empty text clears it. A wrong one is 400 `bad_name`.
- Staff answers give `person: {"id": last six, "name": text or null}`, null for an archive file or a day that is gone. Never the whole account id. The export for the map build does not carry it.
- Two accounts joined: the name of the kept one stays; if it has none, the other's is taken.
- A group from the last visit goes on with the name used in it, not the account's.
- What the person typed is never overwritten by a name that arrives later.
- New server and old app: works as before. New app and old server: no field in Account, "Ski day" in the Studio.

**Not in it:** unique names, pictures, names on the public map, showing who sent a report or a name suggestion.
