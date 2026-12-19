# UX rules

The decisions behind these rules are in `docs/superpowers/specs/2026-12-11-ux-sequences-design.md`; the findings they come from are in `docs/ux/2026-12-11-sequence-audit.md`.

## Naming rules

1. Rows and sheet titles name what the person wants to do or reach ("Plan a route", "Ski with friends"), and a row's label equals the title of the sheet it opens.
2. Buttons are verbs that say what happens next ("Start", "Save for offline use", "Report a problem"); never "Set", "OK", "Go" without an object when an object fits.
3. One word per concept across the app: a ski day is a "ski day" (not day/tracks/files); a tapped line is a "run" (marked piste) or a "recorded run" (phone track); a 60 m piece is a "slope section".
4. Never name how the app works: no layers, build, passes, passkey (spell it by what the person does), signed/measured-by-model, following.
5. A name must not collide inside one screen or language: Sun/Nap (layer vs day), Sunday vs Sun.
6. Button labels must match the action's direction: "Route here", not "Route from me", when it routes to a thing.
7. Hungarian is written from the Hungarian skier's phrase ("Mentés offline használatra"), not by following the English word order; check against how Hungarian ski sites word it.
8. Count nouns pluralise correctly in EN (`{n} descent(s)`).

## UX rules

1. **Stack, never replace.** A sheet opened from a sheet remembers it; Back and the close button return to it. A selected thing (run, segment, pin) survives a sheet on top of it (prevents D1, D2).
2. **Closing is not discarding.** X on a plan (route, preview) minimises it; only an explicit Clear/Discard ends it (D3, D6).
3. **Back undoes the last step the person took**, including a pick, a detent change and a detour to sign in (D4, D6).
4. **Mode state belongs to the session, not to the layer's mount:** time of day, day, chosen options stay while the person switches layers and come back (D5).
5. **Every flow ends with a next action**: Done, plus the obvious follow-up ("Add another day", "Show on map"); the leading button says Close once there is nothing to cancel (D7).
6. **No silent no-ops:** a link, paste or tap that does nothing says why in a toast (D9, D12).
7. **Return focus and place:** restore focus to the opener, and the scroll and size of a sheet reopened in the same session (D8, D10).
8. **No error before an action:** empty states are hints in neutral colour; red appears only after the person tried something (D11).
9. **A sheet stack is at most two deep.** A third sheet replaces the one underneath the top; no navigation history beyond that.
