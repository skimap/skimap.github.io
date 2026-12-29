# Smooth cards and whole-screen pages

First of five steps that give the app one kind of motion. Approved on 2026-12-29 as a mockup; the numbers below were chosen on a page with sliders.

## What is wrong

Measured at 375 x 812: a card pulled up does not follow the finger and then jumps 284 px in one frame; pulled down from its large size it jumps 284 px on release and slides back; closed, it is gone in one frame. The drag only moves the card down, a size change is a new `max-height`, and a closed sheet is taken off the page at once.

## What it becomes

- The card follows the finger both ways, at any place between its sizes. Past its largest size it stretches a little.
- Let go, it carries on with the finger's speed and settles at the size it would have reached, closed included. A quick flick always goes one size on.
- A pull on the card's content moves the card first. The content scrolls once the card is at its largest, and the rest of the same pull scrolls it. A pull down scrolls the content back to its top first.
- It can be caught at any moment.
- Opening rises from the bottom; closing slides out, with the X, Back or a tap too.
- A card opened from another covers it, and uncovers it when it closes.
- The route card's one line and its full content fade into each other by the card's place.
- Content that arrives later makes the card grow instead of jump.
- Whole-screen pages do the same, and are pulled down by their header. A page inside one comes in from the side.
- From 640 px the floating card rises a little and fades.
- Reduced motion: everything is in place at once; a card still follows the finger.

## Numbers

One spring for cards: .42 s, 18 % less than critical damping (bounce 30 of 100), none when closing, on whole-screen pages and above a panel. Thrown on by .171 s of the finger's speed. Stretch `d·.4 / (1 + d·.4 / 90)`.

## Approaches

- **Springs worked out beforehand and handed to the browser as keyframes (chosen).** They run beside the page's own work, so the map drawing or React building the content does not make a card stutter. Where the card is at any moment comes from the formula, so it can be caught.
- A spring stepped each frame, as in the mockup: simpler, but it stutters just when a card opens, because the map is busy then.
- A motion library: 30 kB or more for what is about 60 lines.

## Rules for the build

- At rest the card is laid out as before, cut at its size, so keyboard, screen reader and wheel reach all of it. Only while it moves between sizes is it laid out at full height and shifted down.
- What slides out is a copy without role, test id, focus or touch. The real one is gone at once, so nothing else has to know that something is still moving, and a card whose data is already gone keeps its last content.
- `onBox` tells where the card will rest, once, when it starts to go there.
- The bottom padding belongs to the content or the footer, so the content runs to the edge of the screen.

## Not included

Route planner's own opening and its black bar, small things, map, laptop panels: the next four steps.
