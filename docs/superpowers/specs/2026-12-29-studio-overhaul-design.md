# A new Studio interface: design

**Why.** Working on a file means reaching for buttons far away at the top, picking a tool first, and confirming what is already visible on the map. The list of resorts mixes places with work and places without. The owner asked for an overhaul, saw a clickable mockup and approved it.

**What the owner approved** (four pull requests, each merged on its own)

1. One card at the bottom of the map holds the open file: its timeline and all its buttons, on a laptop and on a phone. No button row at the top, no tools.
2. The resort list shows the places with something waiting first, the rest folded, with a search.
3. Files in two groups, "Nézd meg" and "Nincs velük gond", the second with one button to approve them all and Undo instead of a dialog.
4. The previous map and the recent changes under "Előzmények".

**Decisions**

- No tool modes. Dragging an end of the timeline trims and saves when it is let go, with Undo. Dragging across the middle marks a part; "Kivágom" cuts it out. A click on the open file's line on the map moves the nearest end the same way. "Ugrás kivágása" cuts out a jump, "Vágások vissza" takes all of it back.
- "Hivatalos" is one switch. On also approves, off keeps the approval. The file stays open. An official file shows only that mark.
- The numbers of a slope section explain themselves: pointing at one (a tap on a phone) says what it means; otherwise the line says why the section waits.
- A ski day is named after the skier (`trackName`, from the optional usernames), never by the raw id.
- Phones: map on top, list or card as a bottom sheet. A sheet takes half of the screen at most and only what its content needs; it pulls down to its head (a card: its head and main buttons) and a list up to 85 %. A card stays small from one file to the next. Laptops: the list floats on the left, the card at the bottom, the map fills the rest. Dark mode too.
- Keys for approve, bin, hide, official, undo, next, previous and the jumps stay. V, T, X go with the tools; S switches between files and sections.

**Approaches**

1. *Rebuild the resort view's layout around the existing logic (list model, edits, undo stack, server calls)* (chosen). Everything that decides what is sent stays as it is and stays tested.
2. A second Studio beside the old one behind a switch. Two versions to keep working, for one or two users.
3. Move the buttons only. The tools and the confirming would stay.

**Details for step 1**

- The sections get their tab already here, because the Section tool that let one be picked from the map goes away. With the tab open, a click on the map picks a section.
- Ticking files opens the card for several files; a plain click opens the file. On a phone the list stays while files are ticked.
- "Újra látszik" on a hidden file: `accept` for a ski day; the server has no such action for an archive file, so there it is `official` and, unless it was official, `unofficial` after it, undone together.
- App only, the server does not change.

**Details for step 2**

- The first page has the same shape as a resort: the map, a panel on the left or a sheet from the bottom, and the tabs "Teendők", "Előzmények" and "Lomtár". The map shows the number of things to do at each resort.
- What counts as something to do: new files, files not on the map, and reports, those of slope sections too. Uncertain sections do not count, as nearly every resort has them.
- "Kezdés" opens the first resort and its first file. A resort opens on its new files, else on the reported ones, else on all.
- "Előzmények" only gathers the map's version and the recent changes here; step 4 gives it its look. An editor sees the map's version there, as before on the first page.

**Details for step 3**

- A file waits while nobody decided about it, or while a report about it is open. Hiding is a decision, so a hidden file is done. The chips are "Teendő", "Kész" and "Mind"; the tab counts what waits.
- "Nézd meg" holds the waiting files with a warning, a report or a trim nobody approved, and says which. All others are under "Nincs velük gond". "Mind jóváhagyása" takes only what the list shows, so a search narrows it. More than 500 files go in several calls with one Undo.
- The open file is tinted, not ticked; it stays in its place while it is open, even when a change settles it.
- The first page counted hidden files too. The server leaves them out now (`studio_resorts`); without the server's update only that number stays higher.

**Details for step 4**

- The live map stands in a card at the top; the changes follow by day ("Ma", "Tegnap", then the date), each with what happened, to what, when and by whom.
- An action on several files says how many, and on one file which one. The day server sends this (`files` in the log); without its update the line says "Több fájl" as before.
- After Undo the line stays where it is and says "Visszavonva". An error stands at its line.
- The words of the log are those of the buttons ("Jóváhagyva", not "Ellenőrzöttnek jelölve").
- The bin's rows look like the file list's: name, then date, resort and since when it is there.
