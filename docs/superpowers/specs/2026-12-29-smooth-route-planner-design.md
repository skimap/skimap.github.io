# Smooth route planner (motion, step 2 of 5)

Approved as a clickable mockup on 2026-12-29 ("The other two mockups are approved for work"; feel: "The between preset is good").

## Goal
On a phone, opening the route planner, putting it away and getting it back read as one thing that moves:
- The route card shrinks into its black bar, by the finger or by itself, and grows out of it again.
- The planner takes over the screen: search and the bottom bar slide out while the From and To card comes in, and back.
- What stays (status line, map controls, map key) glides to its new place.

Not in this step: laptops (step 5), buttons, lists and the route's ways (step 3), the route line (step 4). With reduced motion everything is in place at once, as today.

## Approaches
1. **Truth at once, pictures move (chosen).** The app's state changes the moment the finger lets go; React puts the bar, the search and the bottom bar on the page; what left is a picture without a role that turns into them. Same as cards in step 1. Taps, tests and screen readers never wait for a motion.
2. Keep everything mounted and drive one progress value. Follows the finger most easily, but the search field, its list and the bottom bar would stay on the page unseen, with their state, focus and names.
3. An animation library. More code to load, and stepping in JavaScript stutters while the map draws.

## How it works
- **Fold** (`ui/fold.ts`, pure): for a sheet `h` tall, turning into a bar from `start` visible px on, gives for each place `y` the look of the sheet, of a black shape over it (two rounded ends and what is between them) and of the bar's text. Shifts, scales and fades only: a clip waits for the map to draw and falls behind the rest (seen on film). 0 is the small size, 1 the bar; past 1 it gives a little and does not shrink further.
- **Sheet stage** (`ui/sheetStage.ts`) also hears of bars. A sheet that folds and leaves while a bar comes: its picture turns into the bar, which is there from the start, unseen, and takes over at the end. A bar that leaves while such a sheet opens: the sheet starts as the bar, with the bar's picture in it, and grows. A bar without a sheet rises and fades in or out.
- **The finger**: with a planned route the planner's lowest size is the bar instead of "closed". Pulling on the bar opens the planner under the same finger.
- **Pieces** (`ui/pieces.ts`): search row, bottom bar, the sun view's time slider and the From and To card each have a side they leave to. They come and go with a calm spring. While the finger folds the planner, the pictures of the hidden ones come in and the card goes out with it.
- **Glide** (`components/useGlide.ts`): the status line with the map controls, and the map key, go to a new place instead of jumping. Not after a turn of the phone.

## Edge cases
- Caught on the way, closed while it opens, opened while it closes: go on from what is seen.
- Nothing planned: the planner slides out as before; the pieces still move.
- While following, the follow bar takes the black bar's part.
- Another sheet over the planner: covered as before.
- The bar lies higher than the small planner (the sun view's time slider is back under it): the finger pulls it to its usual place, and let go it rides up. A fold takes at least 70 px of pull.
- The same route planned again when the planner opens: the boxes of the other ways stay, so the card does not shrink and grow.
