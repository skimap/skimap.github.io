# siterkep.hu map app: sequence and naming audit (390x844 phone)

Method: built the app from a detached worktree (day server and group server faked in the browser, local tiles), drove Chromium with touch at 390x844, deviceScaleFactor 1. Scripts: `/tmp/claude-0/s/548310603789/scratchpad/ux-audit/s1.mjs` ... `s12.mjs`, helper `lib.mjs`. Screenshots: `/tmp/claude-0/s/548310603789/scratchpad/ux-audit/shots/`. "Back" = `history.back()` (device Back gesture). Code paths are relative to `frontend/src/`.

Not verified: the real passkey ceremony (OS dialog), the real live-group server, real GPS (location was denied in the test browser), iOS Safari swipe-back.

Headline: the app has one sheet slot. `openSheet` replaces whatever sheet was on top and `Sheets` holds only `{top, route, follow}` (`components/sheets.ts:44-60`). Back always returns to the bare map, never to the sheet you came from, and the covered sheet's data is cleared (`components/SkiMap.tsx:225-231`). Most Medium defects below are this one design choice seen from different angles.

---------------------------------------------------------------------------------------------------

# Part A: sequences

Legend: OK = continuity respected; DEFECT = see ranked list (D-numbers).

## A1. Open a run, open a segment from it, Back, Back (s1.mjs, s1-run.png, s1-seg.png, s1-back1.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| Tap a run at z13 | Run card ("Descent") | Card opens; one history entry pushed | OK |
| Zoom to z15 with the card open | Card stays | Card stays; map free to move | OK |
| Tap a segment (z14+) | Segment card on top of / in addition to the run card | Segment card replaces the run card; run highlight gone | DEFECT D1 |
| Pan map with segment card open | Card stays | Stays | OK |
| Back | Back to the run card (or at least one step) | Closes to bare map | D1 |
| Back again | Leaves the app (it is the first entry) | Leaves the app (`about:blank` in test) | OK, but the person gets no "you are about to leave" cue since the first Back already emptied the screen |

## A2. Plan a route, close, pan, reopen (s2.mjs, s2-route-empty.png, s2-picking.png, s2-planned.png, s2-closed.png, s2-reopen.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| More > Route | Sheet with From/To | Sheet; a red "Your position is not available: tap your start on the map" shows before the person did anything (s10-hu-route.png) | D11 |
| Tap From's field | Pick on map | Sheet hides, banner "From: Tap the map / Cancel" | OK |
| Tap To, route computes | Route line, summary, Go | Fitted once, From/To shown as raw coordinates "47.1891, 12.6848" (s2-planned.png) | D11 (naming of points) |
| Choose Blue | Route re-plans | Sheet stays, input kept | OK |
| X (close) | Sheet closes, route stays visible to read the map | Route line disappears from the map too (s2-closed.png) | D3 |
| Pan elsewhere, More > Route | Route and inputs still there | From/To and "Blue" kept, view not moved (smoke also checks this), route redrawn | OK (inputs are kept) |
| Back while picking To | Cancel the pick, sheet returns | Pick banner and whole route sheet vanish | D4 |
| Back with the sheet open | Closes sheet | Closes sheet | OK |

## A3. Search a resort, open it, change layer, share link, open shared link (s3.mjs, s3-search.png, s3-layers.png, s3-link.png, s3-shared.png, s3-opened.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| Fresh start, no hash | Overview of Europe (z5) | OK | OK |
| Type "kaprun", pick | Fly to resort | Flies; field is emptied, nothing shows which resort you are in | D12 |
| Layers > Heat map | Layer changes, sheet stays so you can compare | Sheet stays, key swaps, URL gains `/heat` | OK |
| Esc | Close | Closed; focus drops to `<body>` | D8 |
| More > Links > Share this view | Link copied, confirmation | Sheet closes at once, "Link copied" toast; clipboard has `#14/47.20313/12.68650/heat` | OK |
| Open that link in a new tab | Same view and layer | Same centre, zoom, heat layer | OK |
| Paste own link into Open | Jump (no change here) | Sheet closes, nothing visibly happens | Low, no feedback that "you are already here" (D12) |

## A4. Sun: open, slider, tap run, close, reopen (s4.mjs, s4-sun.png, s4-card.png, s4-about.png, s4-roundtrip.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| Open `#.../sun` | Sun panel, slider at now/8:00 | 8:00 | OK |
| Slider to 12:00, tap a run | Run card shows the strip for 12:00 | Card ("14 · Black Mamba") above the panel, slider stays 12:00 | OK |
| With the run card open: More > About, Esc | Back to the run card | Card gone, selection gone (s4-about.png) | D1 |
| Close card | Slider stays 12:00 | Stays | OK |
| Layers > Steepness > Sun > close | Time kept at 12:00 | Time back to 8:00 | D5 |
| Reload | Back to defaults is acceptable | 8:00 | OK |
| Day control | "Today / Tomorrow / Sun" | The third day is "Sun" (Sunday) beside a layer also called "Sun" (s4-card.png) | D13 (naming) |

## A5. More > Offline > save > Back (s5.mjs, s5-offline.png, s5-saving.png, s5-reopen.png, s5-more.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| More > Offline maps | Sheet with "This area" | "Save offline . 12 MB" | OK |
| Save, then Back at once | Download continues, with a visible sign | Sheet closes to bare map; the download finished (reopen shows "Saved"). Progress outside the sheet was not verified | OK, unverified sign |
| More row value | Shows what is saved | "12 MB" (no word "saved") | Low (naming) |
| Reopen sheet | One list | "This area: Saved" and "Saved areas: Kaprun" list the same resort twice (s5-reopen.png) | D12 |
| Back from the Offline sheet | Return to More | Goes to bare map | D1 |

## A6. Sign in from Account, Back (s7.mjs, s6-signin-plain.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| More > Account (signed out) | Sign-in | Plain "Sign in" sheet with "Cancel" at left | OK |
| Back | Back to More (where you were) | Bare map | D1 |
| After a real sign-in | Opens the Account sheet (`SkiMap.tsx:425`) | Per code; not run (needs a real passkey) | n/a |

## A7. Add your day: pick, preview, Add, done, what next (s7.mjs, s7b.mjs, s7-pick.png, s7-preview.png, s7-signin.png, s7-reopen.png, s7-done.png, s7-after-done.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| Pick GPX | Preview, map fits the day | Preview ("Your day at Kaprun", 1 descent, 382 m), map flew in | OK |
| Add, signed out | Sign in, then continue with the same day | Sign-in sheet replaces the day sheet | D6 |
| Cancel/Back from sign-in | Back to the preview | Bare map; the preview line is gone from the map. Reopening More > Add your day shows the preview text again but the map line stays off | D6 |
| Double-tap Add (signed in) | One upload | Exactly one POST | OK (guarded) |
| Done | Clear end state and a next step | "Thanks, it's in / 1 descents added" and the top-left button still says "Cancel" (s7-done.png). No "add another", no "see it on the map" | D7 |
| Esc, reopen | Fresh start | Back at "Choose a GPX file" with "Your days" below | OK |
| Esc with a preview showing | Discards silently | Discards silently, no "discard this preview?" | Low, folded into D6 |

## A8. Deep links followed by Back (s8.mjs, s8-pin.png, s8-pin-route.png, s8-review.png)
| Step | Expected | Actual | Verdict |
|---|---|---|---|
| Shared pin link `?pin=...&label=Lunch&at=12:30` | Pin card, map centred | Pin card "Lunch / 12:30 / Route from me", query cleaned from the URL | OK |
| "Route from me" | Route to the pin from my position | Pin card and marker vanish; From says "Tap the map" with the red "Your position is not available" because location is off; Back returns to the bare map, not the pin | D2 |
| Back, Back | Map, then leave | Map, then leave | OK |
| `#.../sun` deep link, More > About, Back | Back to the sun map | Sun map, panel intact | OK |
| Back again | Leaves the app | Leaves (as any web page) | OK |
| `?review=1` signed out | Some answer | Nothing happens, no message | D9 |
| Bogus `?join=` | Some answer | Nothing | D9 |

## A9. Rotate / resize mid-sheet (s7b.mjs, s9-landscape-day.png)
Day sheet open at 390x844, rotated to 844x390 and back: the sheet stays open and moves to the wide card layout (380 px wide, bottom-right); state survives. OK. Not run: rotation with a long preview/results list open in landscape (390 px height).

## A10. Switch language mid-flow (s10.mjs, s10-more-hu.png, s10-more-en.png)
More > Route (HU) > More > Language: the row toggles in place, More stays open, the whole UI re-labels at once, and the route sheet underneath keeps its state and comes back in the new language. OK. The Language row has no chevron and looks like a setting, which is right.

## A11. Extra sequences (s11.mjs, s12.mjs, s11-about-large.png, s11-search-over-route.png, s11-locate.png)
| Sequence | Result | Verdict |
|---|---|---|
| About: expand to large, scroll 400 px, close, reopen | Back at medium size, scroll 0 | D10 |
| Run card, then More, then Esc | Run card gone | D1 |
| Run card, then Layers > Heat map, close | Run card closed when the layer changed (by design, `SkiMap.tsx:115`) but nothing says so | D1 |
| Route sheet open, search "kitz", pick Kaprun | Map flies, route sheet stays | OK |
| Locate with location denied | Message appears as status; no way out other than the browser settings | OK |

---------------------------------------------------------------------------------------------------

## Ranked continuity defects

No High defects: nothing in the walked sequences destroyed typed or picked data permanently. (The nearest is D6, a previewed day that can be lost by cancelling sign-in, but reopening restores it.)

### Medium
**D1. One sheet slot: opening a sheet drops the previous one, and Back never returns to it.**
Seen in A1, A4, A5, A6, A11. Run card to segment card, run card to More, More to Offline/Account/About, sign-in to Day.
Cause: `components/sheets.ts:44-48` (`openSheet` sets `top`, keeps only the route), `components/SkiMap.tsx:225-231` (clears `selected`/`segment`/`pin` whenever `top` changes), `components/useBackClose.ts` (one history entry for all sheets, `createBackCloser` hands the entry from sheet to sheet).
Fix: add a small `previous: SheetId | null` (or a stack of depth 2) to `Sheets`. Rows opened from More, Account to Reports/Your days, sign-in to the sheet that asked, and the pin's Route from me record `previous`; `closeSheet` reopens `previous`. Do not clear `selected`/`segment` while a sheet is merely stacked on top of them. For run to segment, keep the run id and let the segment card's Back return to the run card. Test: "More > Offline > Back lands on More".

**D2. Pin to "Route from me": the pin disappears and Back does not return; the label does not match when there is no position.**
Cause: `components/SkiMap.tsx:260-264` (`setPin(null); show('route')`), `openSheet('route')` leaves no way back; label `pin.routeFromMe` (`i18n.tsx`, PinCard.tsx:67). The action routes TO the pin from the person's position; with location denied the From field says "Tap the map" and a red alert.
Fix: rename to "Route here" / "Útvonal ide", keep the pin and marker while the route exists, and when there is no fix say "Allow location, or tap your start on the map" as a neutral hint rather than a red alert. Pair with D1.

**D3. Closing the route sheet erases the route from the map, though the inputs are kept.**
Cause: `components/sheets.ts:54-58` (`closeSheet('route')` sets `route:false` unless following), while `RouteSheet` stays mounted with its state (`SkiMap.tsx:450`), so reopening replans. The person who closes the sheet to look at the map loses the line they just planned.
Fix: closing the sheet should only minimise it: keep the route on the map, show the existing one-line bar (the follow bar's layout, with Open / Clear), and make Clear the thing that ends the route.

**D4. Back while picking From/To closes the whole route sheet.**
Cause: `components/RouteSheet.tsx:244` `useBackClose(open && !covered, onClose)` is not aware of `picking`.
Fix: while `picking`, the handler passed to `useBackClose` should call `onPicking(null)` (cancel the pick, sheet returns) instead of `onClose`.

**D5. Sun time resets to "now" every time the layer is re-entered.**
Cause: `components/useSun.ts:135` `setSlotState(todayAt(info.tz))` runs each time the layer becomes active; `components/SkiMap.tsx:116` also closes the run card on layer change.
Fix: set the slot to now only the first time in a session (or when the stored slot is older than the current hour); keep `slot` across layer switches.

**D6. Add your day: sign-in detour strands the preview.**
Cause: `components/SkiMap.tsx:421-425` (sign-in replaces Day, `signInFor`), `components/DaySheet.tsx:213` closes with `close` which removes `day-preview-line`; the sheet's view state survives, the map layer does not (A7: line off, sheet shows preview again after reopen).
Fix: do not clear the preview on a sign-in detour; on return from sign-in reopen Day with the same preview and map line. Treat Cancel with an unsent preview as discard, and say it ("Discard this day?") only when a preview exists.

**D7. Add your day: the end state is a dead end.**
Cause: `components/DaySheet.tsx:305` uses `kind="task"` so the leading button always reads "Cancel", also after "Thanks, it's in". `day.addedN` has no plural form (`i18n.tsx`: "1 descents added", also HU "1 lesiklás hozzáadva" is fine because HU has no plural).
Fix: after success show a primary "Done" button (closing), a secondary "Add another day", and switch the leading label to "Close". Use "1 descent added".

### Low
**D8. Focus is lost on every sheet close** (`active` = `BODY` after each close in the logs of s3/s4/s5/s7). `components/BottomSheet.tsx` neither moves focus into the sheet on open nor restores it to the opener on close. Fix: on open focus the title or first control; on close restore `document.activeElement` saved at open.

**D9. Links that do nothing say nothing.** `?review=1` for a non-owner (`SkiMap.tsx:176-182` ends the request silently) and an invalid invite. Fix: a toast "Invalid or expired link" / "This link is for the site owner".

**D10. Sheets forget scroll and size.** About reopened at medium, scroll 0 (`BottomSheet.tsx:34` resets detent on `open`). Fix: remember detent and scroll per sheet id for the session.

**D11. Route sheet opens in an error state and speaks coordinates.** Red "Your position is not available" before any action; From/To show "47.1891, 12.6848" (`RouteSheet.tsx:103,126`). Fix: show a quiet hint, and name picked points "Pin on map" / "Pont a térképen" (or the nearest run/lift name).

**D12. Small feedback gaps.** Search field empties after picking a resort with no "you are in X" (SkiAreaSelector); Offline lists the current resort twice ("This area" and "Saved areas"); pasting a link for the view you are already on gives no feedback.

**D13. Name collisions inside Sun** (see Part B): "Sun" is a layer, a day ("Sun" for Sunday, `components/SunPanel.tsx:18`) and a state; in Hungarian "Nap" is sun, day and "Napod hozzáadása".

Count: High 0, Medium 7 (D1-D7), Low 6 (D8-D13).

---------------------------------------------------------------------------------------------------

# Part B: naming

Walked: every key in `i18n.tsx` (both languages), InfoSheet's inline text, and the rendered rows/sheets in EN and HU (shots `s10-hu-*.png`, `s10-more-hu.png`). Labels not listed are fine as they are (e.g. Cancel/Mégse, Close/Bezárás, Delete/Törlés, Search ski areas/Síterep keresése, From/Honnan, To/Hová, Share route/Útvonal megosztása, Invite friends/Barátok meghívása, Join/Csatlakozás, Resume download/Letöltés folytatása).

| # | Where | EN now | HU now | Problem | Proposed EN | Proposed HU |
|---|---|---|---|---|---|---|
| 1 | Layer name (chip, Layers sheet) | Steepness | Meredekség | Fine for the layer, but the default map is "the ski map"; a skier does not think "I am in the steepness layer" | Steepness | Meredekség (keep; just make it the first of "what to show") |
| 2 | Layer | Heat map | Hőtérkép | Technical/visual word; the key says "Where people ski most" | Popular runs | Népszerű pályák |
| 3 | Layer | Sun | Nap | HU "Nap" = sun, day and the start of "Napod hozzáadása"; EN "Sun" also the Sunday button | Sun and shade | Napsütés |
| 4 | Map controls button + sheet title | Map layers | Térképrétegek | "Layers" is GIS vocabulary | Map view | Térképnézet |
| 5 | More title | More | Továbbiak | OK in EN; a junk-drawer name | More (keep) | Menü |
| 6 | More row | Route | Útvonal | Noun; the row starts a task | Plan a route | Útvonaltervezés |
| 7 | More row, sheet | Group | Csoport | Does not say what it does for you | Ski with friends | Síelés barátokkal |
| 8 | Group sheet button | Start a group | Csoport indítása | Start vs. the stop button "Stop sharing": different concepts | Share my location | Helyzetem megosztása |
| 9 | Group status | Group offline | Csoport offline | Means "no connection to the group", reads like the group has ended | No connection to group | Nincs kapcsolat a csoporttal |
| 10 | More row | Offline maps | Offline térképek | OK in EN; HU loan word | Offline maps | Térkép térerő nélkül |
| 11 | Offline button | Save offline . 12 MB | Mentés offline . 12 MB | Word order reads like a translation | Save for offline use . 12 MB | Mentés offline használatra . 12 MB |
| 12 | More row vs sheet | Share or open a link / Links | Link megosztása vagy megnyitása / Linkek | Row and sheet title differ; two verbs | Share or open a link (both) | Link megosztása vagy megnyitása (both) |
| 13 | Links sheet | Share this view | Nézet megosztása | "View" is app vocabulary | Share this map spot | Térképrészlet megosztása |
| 14 | More row | Language | Nyelv | A person who landed in the wrong language cannot find it | Language / Nyelv | Nyelv / Language |
| 15 | More row | Add your day | Napod hozzáadása | "Day" is vague; sign-in says "tracks", Account says "Your days" | Add your ski day | Síelős napod hozzáadása |
| 16 | Day sign-in title | Sign in to add tracks | Jelentkezz be a nyomvonalaid hozzáadásához | Third word for the same thing (day/tracks) | Sign in to add your ski day | Jelentkezz be a síelős napod hozzáadásához |
| 17 | Day list | Your days | Napjaim | See 15 | Your ski days | Síelős napjaim |
| 18 | Day pick | Choose a GPX file | GPX-fájl kiválasztása | GPX unavoidable but the person wants "my recording" | Choose your recording (GPX) | Válaszd ki a felvételt (GPX) |
| 19 | Day stat | Steepest avg | Legmeredekebb átl. | Reads as "steepest average" of what; abbreviation | Steepest run (average) | Legmeredekebb lesiklás (átl.) |
| 20 | Day stat | Total drop | Összes szintkülönbség | "Drop" is ambiguous; HU is heavy | Vertical skied | Lesiklott szint |
| 21 | Day done | 1 descents added | 1 lesiklás hozzáadva | EN plural bug | 1 descent added | 1 lesiklás hozzáadva |
| 22 | Day sheet left button after done | Cancel | Mégse | Action differs from name (nothing to cancel) | Close | Bezárás |
| 23 | Account/sign-in | Continue with a passkey / Create a passkey | Folytatás azonosítókulccsal / Azonosítókulcs létrehozása | "Passkey" is technical; HU invented word | Sign in with Face ID or fingerprint (passkey) | Belépés ujjlenyomattal vagy arcfelismeréssel (hozzáférési kulcs) |
| 24 | Run card title | Descent | Lesiklás | Third name for the tapped line (descent / run / track); skier sees "a run" | Recorded run | Rögzített lesiklás |
| 25 | Run/segment stats | Average / Steepest | Átlagos / Legmeredekebb | Adjective with no noun | Average steepness / Steepest point | Átlagos meredekség / Legmeredekebb rész |
| 26 | Segment sheet | Segment | Szakasz | App-internal unit (60 m piece) | Slope section | Pályaszakasz |
| 27 | Segment | Signed / Measured | Jelölt / Mért | "Signed" is jargon; route text uses "kitáblázott" for the same idea | Marked grade / Measured | Kitáblázott / Mért |
| 28 | Segment | Steeper than signed by 2 grades | Két fokozattal meredekebb a jelöltnél | Jargon | 2 colours steeper than marked | Két színnel meredekebb a kitáblázottnál |
| 29 | Segment | Built from {n} phone passes | {n} telefonos lesiklásból | "Passes" and "phone" are how it works | Based on {n} skiers' tracks | {n} síelő nyomvonala alapján |
| 30 | Legend | Only 1-2 passes | Csak 1-2 lesiklás | Same | Few tracks (1-2) | Kevés nyomvonal (1-2) |
| 31 | Legend | Height every 5 m | Szintvonal 5 méterenként | EN names it differently from HU | Contour lines every 5 m | Szintvonal 5 méterenként |
| 32 | Route options | Blue / Red | Kék / Piros | Not clear it caps difficulty (needs confirming against the router) | Up to blue / Up to red | Kékig / Pirosig |
| 33 | Route toggle | No lifts | Felvonó nélkül | Reads as state, not choice | Avoid lifts | Felvonók nélkül |
| 34 | Route sheet button | Go | Indulás | Go starts live following, which the stop label calls "following" | Start | Indítás |
| 35 | Follow bar | Stop following | Követés leállítása | Describes how it works | End route | Útvonal vége |
| 36 | Route start | My location | Saját helyzetem | HU reads as translation of "position" | My location | Saját pozícióm |
| 37 | Pin sheet | Pin | Jelölő | Neutral | Dropped pin | Kitűzött pont |
| 38 | Pin button | Route from me | Útvonal tőlem | Action differs: it routes TO the pin | Route here | Útvonal ide |
| 39 | Pin fields | Label / Time | Felirat / Időpont | Label is vague | Name / Time | Név / Mikor |
| 40 | Meet card | Set / Setting... | Beállítás / Beállítás... | In HU "Beállítás" = Settings | Set meeting point | Találkozó kijelölése |
| 41 | Meet row | Clear | Törlés | Deletes for everyone | End meeting point | Találkozó lezárása |
| 42 | Report button | Report | Jelentés | HU = a written report | Report a problem | Hiba jelzése |
| 43 | Owner | Map build / Rebuild the map now | Térképfrissítés / Térkép frissítése most | "Build" is developer word (EN) | Map update / Update the map now | (keep) |
| 44 | Sun day control | Today / Tomorrow / Sun | Ma / Holnap / V | Sunday abbreviation collides with layer | Today / Tomorrow / Sunday | Ma / Holnap / Vasárnap |
| 45 | Account row value | Signed in | Bejelentkezve | The value repeats status where Account row lists "Sign in" otherwise: fine, but owner "Owner" is a role not a state | (keep) | (keep) |

Rows that need no change: Steepness (1), More (5), Offline maps in EN (10), Account/Fiók, About siterkep.hu, Invite friends, Join/Not now, tile error and retry, offline error strings.

Flagged names: 40 of 45 rows (rows 1, 5, 45 are "keep" notes, row 43 HU kept, row 10/12 partly).

## Naming rules to lock in
1. Rows and sheet titles name what the person wants to do or reach ("Plan a route", "Ski with friends"), and a row's label equals the title of the sheet it opens.
2. Buttons are verbs that say what happens next ("Start", "Save for offline use", "Report a problem"); never "Set", "OK", "Go" without an object when an object fits.
3. One word per concept across the app: a ski day is a "ski day" (not day/tracks/files); a tapped line is a "run" (marked piste) or a "recorded run" (phone track); a 60 m piece is a "slope section".
4. Never name how the app works: no layers, build, passes, passkey (spell it by what the person does), signed/measured-by-model, following.
5. A name must not collide inside one screen or language: Sun/Nap (layer vs day), Sunday vs Sun.
6. Button labels must match the action's direction: "Route here", not "Route from me", when it routes to a thing.
7. Hungarian is written from the Hungarian skier's phrase ("Mentés offline használatra"), not by following the English word order; check against how Hungarian ski sites word it.
8. Count nouns pluralise correctly in EN (`{n} descent(s)`).

---------------------------------------------------------------------------------------------------

# Part C: UX rules to lock in

1. **Stack, never replace.** A sheet opened from a sheet remembers it; Back and the close button return to it. A selected thing (run, segment, pin) survives a sheet on top of it (prevents D1, D2).
2. **Closing is not discarding.** X on a plan (route, preview) minimises it; only an explicit Clear/Discard ends it (D3, D6).
3. **Back undoes the last step the person took**, including a pick, a detent change and a detour to sign in (D4, D6).
4. **Mode state belongs to the session, not to the layer's mount:** time of day, day, chosen options stay while the person switches layers and come back (D5).
5. **Every flow ends with a next action**: Done, plus the obvious follow-up ("Add another day", "Show on map"); the leading button says Close once there is nothing to cancel (D7).
6. **No silent no-ops:** a link, paste or tap that does nothing says why in a toast (D9, D12).
7. **Return focus and place:** restore focus to the opener, and the scroll and size of a sheet reopened in the same session (D8, D10).
8. **No error before an action:** empty states are hints in neutral colour; red appears only after the person tried something (D11).
