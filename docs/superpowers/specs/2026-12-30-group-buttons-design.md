# Icon buttons in the friends window

**Why:** the owner wants icons with fewer words in place of the full-width text buttons shown while sharing. Five long buttons under the names take 334 px of a phone. Approved from a mockup.

## What people see

- Under the names, a small heading ("Meeting point", or "Move the meeting point" once there is one) and a row of tiles, each an icon over one word: Suggest, On map, Here. A tile that cannot be used is left out, as its button was; the others share the row. The row takes a fourth tile later ("Split up", its own design).
- Below it Invite and Stop side by side, each an icon beside one word. Invite is blue while nobody else shares.
- On the meeting point's card Route and End side by side, in the same way.
- End asks "End meeting point for everyone?" across the whole row, as before; Stop now asks too ("Stop sharing your location?"), because a smaller button is easier to hit by accident. Both go back by themselves after 4 seconds.
- Starting and joining a group keep their full words: people agree there to show where they are.

## Approaches

- **Icon with one word** (chosen): a bulb or a pin alone is easy to misread, and a phone has no tooltip.
- Icons only: shorter still, but every action would have to be tried to learn it.
- Text buttons in two columns: the Hungarian sentences do not fit half a phone.

## Constraints

- The whole sentence stays as the button's name for screen readers and as its tooltip on a laptop, with the visible word in it, so that voice control finds it.
- Tiles and halves go to a new line rather than cut a word, at 320 px and with large text.
- Nothing changes on the server.

## Plan

1. `ui/IconAction.tsx` (tile and half), the new icons in `ui/icons.tsx`, texts in `i18n.tsx`.
2. `useArmed.ts`: the two taps of End, taken out of `MeetCard.tsx`, used by Stop too.
3. `GroupSheet.tsx`, `MeetCard.tsx`, their tests, and the button names in the browser test and the films' scripts.
