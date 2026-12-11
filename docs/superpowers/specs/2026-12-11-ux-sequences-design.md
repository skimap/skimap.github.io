# Interaction sequences and names: design

The owner asked for a UX pass that is "more considerate of user interactions one after another", and for an "overview of menu naming and option naming to fit user intent". An audit walked 14 sequences on a 390×844 phone. It is kept at `docs/ux/2026-12-11-sequence-audit.md`; this design cites its defect ids (D1–D13) and its naming-table rows (B1–B45).

## Goals
- Each step a person takes keeps what the step before it built: a sheet opened from a sheet comes back, a planned route stays on the map, and a time picked in Sun survives a layer switch.
- Back and the close button undo the last step, not the whole flow.
- Every name says what the person wants, in one word per concept, in both English and Hungarian.
- The rules are written down (`docs/ux/rules.md`) so later work follows them.

## Non-goals
- No new features, and no visual restyle.
- Group-server, passkey and GPS behaviour stays as it is.

## Anti-goals
- A deep navigation stack that leaves people lost: the stack is at most two sheets deep.
- Renaming that makes a label longer than the row it sits in at 375 px.

## Approaches
- **A. A two-deep sheet memory** (chosen). `Sheets` gets `previous: SheetId | null`. Opening a sheet from a sheet records it, and close or Back reopens it. It is small, fits `sheets.ts`, and covers D1/D2.
- **B. A full navigation stack.** It can go deeper than any flow needs, and it makes Back's single history entry (`useBackClose`) much harder.
- **C. Fix each flow by hand.** This repeats the logic in each sheet and drifts.

## Behaviour (by defect)
- **D1: the sheet memory.**
  - These record `previous` and return to it: rows opened from More; Account to Reports or Your ski days; sign-in to the sheet that asked for it; run card to segment card; and the pin's "Route here".
  - The selected run, segment or pin survives while a sheet sits on top of it.
  - The depth is at most 2. Opening a third sheet replaces `previous` with the current top.
  - Back uses the same path as the close button.
- **D2: Route here.**
  - Rename "Route from me" to "Route here" (HU "Útvonal ide").
  - The pin and its marker stay while the route exists.
  - With no position, From shows the neutral hint "Allow location, or tap your start on the map".
- **D3: closing the route sheet minimises it.**
  - The route stays on the map.
  - A one-line bar, in the follow bar's layout, shows the route's summary with Open and Clear.
  - Only Clear, or planning a new route, removes the line.
  - Following keeps its existing bar.
- **D4: Back while picking From or To cancels the pick,** and the sheet returns. It does not close the sheet.
- **D5: the Sun time stays for the session.**
  - It is set to now on the first entry only, or when the kept time is in a past day.
  - Switching layers keeps it.
- **D6: a sign-in detour from Add your ski day returns to Day with the same preview and map line.**
  - Cancel on an unsent preview asks "Discard this ski day?" with Discard and Keep.
  - This applies to the single-file flow. The batch list already survives closing.
- **D7: the end state.**
  - After success, show a primary "Done" and a secondary "Add another ski day", and the leading button reads "Close".
  - "{n} descent(s) added" uses the correct plural.
  - The batch summary follows the same rule.
- **D8: focus.** On open, focus moves to the sheet's title. On close, focus returns to the element that opened it, if that element is still in the page.
- **D9: no silent no-ops.**
  - `?review=1` for a non-owner shows the toast "This link is for the site owner".
  - An invalid or expired invite shows "This invite has expired or is not valid".
  - Opening a link to the view already on screen shows "You're already here".
- **D10: size and scroll.** Each sheet remembers its size and scroll position for the session.
- **D11: no red before an action.**
  - The empty route sheet shows a neutral hint.
  - A point picked on the map is named after the nearest run or lift within 50 m, otherwise "Point on map" / "Pont a térképen".
- **D12: small feedback gaps.**
  - After picking a resort in search, a toast says "Showing {resort}".
  - Offline does not list the current area twice: "This area" is hidden when it is already among the saved areas.
- **D13: the Sun day control** reads Today / Tomorrow / Sunday (HU Ma / Holnap / Vasárnap). The layer is renamed as below.

## Names (rulings on the audit's table)
Rows not listed keep their current names. The two rows "Keep with change" change only as stated.

| Row | Decision | EN | HU |
|---|---|---|---|
| B2 | Change | Popular runs | Népszerű pályák |
| B3 | Change | Sun and shade | Napsütés |
| B4 | Change | Map view | Térképnézet |
| B5 | HU only | More | Menü |
| B6 | Change | Plan a route | Útvonaltervezés |
| B7 | Change | Ski with friends | Síelés barátokkal |
| B8 | Change | Share my location | Helyzetem megosztása |
| B9 | Change | No connection to group | Nincs kapcsolat a csoporttal |
| B10 | Keep | Offline maps | Offline térképek (the audit's HU wording reads oddly; "offline" is common Hungarian) |
| B11 | Change | Save for offline use · {size} | Mentés offline használatra · {size} |
| B12 | Change | The sheet title equals its row: "Share or open a link" | Link megosztása vagy megnyitása |
| B13 | Change | Share this map spot | Térképrészlet megosztása |
| B14 | Change | Language · Nyelv (bilingual row label in both languages) | Nyelv · Language |
| B15 | Change | Add your ski day | Síelős napod hozzáadása |
| B16 | Change | Sign in to add your ski day | Jelentkezz be a síelős napod hozzáadásához |
| B17 | Change | Your ski days | Síelős napjaim |
| B18 | Change | Choose your recording (GPX) | Válaszd ki a felvételt (GPX) |
| B19 | Change | Steepest run (average) | Legmeredekebb lesiklás (átl.) |
| B20 | Change | Vertical skied | Lesiklott szint |
| B21 | Plural fix | 1 descent added / {n} descents added | unchanged |
| B22 | Change | Close (after success) | Bezárás |
| B23 | Change | Continue with a passkey (Face ID, fingerprint or screen lock); create: "Create a passkey (Face ID, fingerprint or screen lock)" | Folytatás hozzáférési kulccsal (arc, ujjlenyomat vagy képernyőzár); létrehozás: "Hozzáférési kulcs létrehozása (arc, ujjlenyomat vagy képernyőzár)". The word stays because the phone's own dialog uses it |
| B24 | Change | Recorded run | Rögzített lesiklás |
| B25 | Change | Average steepness / Steepest part | Átlagos meredekség / Legmeredekebb rész |
| B26 | Change | Slope section | Pályaszakasz |
| B27 | Change | Marked grade / Measured | Kitáblázott / Mért |
| B28 | Change | {n} colours steeper than marked | {n} színnel meredekebb a kitáblázottnál |
| B29 | Change | Based on {n} recorded runs ("skiers" would be wrong: one skier can pass several times) | {n} rögzített lesiklás alapján |
| B30 | Change | Few recorded runs (1–2) | Kevés rögzített lesiklás (1–2) |
| B31 | Change | Contour lines every 5 m | unchanged |
| B32 | Change | Up to blue / Up to red (the router caps steepness: blue 25 %, red 40 %) | Kékig / Pirosig |
| B33 | Change | Avoid lifts | Felvonók nélkül |
| B34 | Change | Start | Indítás |
| B35 | Change | End route | Útvonal vége |
| B36 | Keep | My location | Saját helyzetem ("pozíció" is no better) |
| B37 | Change | Dropped pin | Kitűzött pont |
| B38 | Change | Route here | Útvonal ide |
| B39 | Change | Name / Time | Név / Mikor |
| B40 | Change | Set meeting point / Setting… | Találkozó kijelölése / Kijelölés… |
| B41 | Change | End meeting point | Találkozó lezárása |
| B42 | Change | Report a problem | Hiba jelzése |
| B43 | EN only | Map update / Update the map now | unchanged |
| B44 | Change | Today / Tomorrow / Sunday | Ma / Holnap / Vasárnap |

- Every label must fit its row at 375 px. Where one does not, the builder shortens it, keeping its verb and object, and notes it.
- Help and About text that names a renamed thing is updated to the new name.
- Strings that the smoke test or unit tests match are updated with them.

## Rules (to `docs/ux/rules.md`)
The audit's 8 naming rules and 8 UX rules, verbatim, with one added: "A sheet stack is at most two deep."

## Left to the builder
- Where the memory lives (`sheets.ts`), and how `useBackClose` hands its entry over.
- The minimised route bar's exact layout, within the follow bar's pattern.
- How the nearest-name lookup reuses existing run and lift data.
