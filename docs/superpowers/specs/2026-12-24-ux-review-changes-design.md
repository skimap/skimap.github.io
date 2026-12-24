# Changes after the design review of 24 December

Status: written 2026-12-24 for the owner to read. The owner asked for a plan of all four blocks, and later the same day for a video (E). Nothing is built.

The review looked at the live site (build `20261223-2301-d1e59ac`) on a phone, a phone held sideways, a tablet and a laptop, in
light and dark, in Hungarian and English. This page says what changes and why. Each block has its own plan and its own pull
request, and is useful without the others:

| Block | Plan (`docs/superpowers/plans/`) | Map build needed |
|---|---|---|
| A. Make it trustworthy | `2026-12-24-ux-a-trust.md` | no |
| B. A better slope card | `2026-12-24-ux-b-slope-card.md` | no |
| C. A first screen that explains itself | `2026-12-24-ux-c-first-screen.md` | no |
| D. A calmer map | `2026-12-24-ux-d-calmer-map.md` | only for the background map in two files |
| E. Showcase video | `2026-12-24-ux-e-video.md` | no |

Order: A, B, C, the look of D (tasks 1 and 2), then E. A and B change the same card, so B starts from A. E films the finished app, so it comes after them. The
background map in two files (D, tasks 3 and 4) can go in beside anything, and E does not wait for it.

## A. Make it trustworthy

**A1. The background map comes back.** About 3 in 150 requests for a piece of the background map got the whole file (712 MB) instead.
When that hits the first request, the map stays white until the page is reloaded: the app asks once and never again. A failed
request is now asked again: the file's description after 0.4, 1.5 and 4 seconds, a map tile once after 0.4 seconds. A map that is
still missing its background tries again after 10, 30 and then every 60 seconds, and at once when the connection returns. A
saved area is still used first, without waiting.

**A2. "Marked" and "measured" stop contradicting each other.** Today a card can show a blue circle, an arrow, a red circle and
"Within its grade". The rule judges the average, and the second circle shows the steepest part. The rule stays. The second circle
becomes the average, and the steepest part gets its own sentence:

| Case (sections on the live map) | English | Hungarian |
|---|---|---|
| Average over the marked colour by more than 2 points (80) | 1 colour steeper than marked (as today) | 1 színnel meredekebb a kitáblázottnál |
| Average over it by 2 points or less (29) | On the edge of its marked colour | A kitáblázott színe határán van |
| Even the steepest part is below it (226) | Easier than marked | Könnyebb a kitáblázottnál |
| Everything else (925) | Matches its marked colour | Megfelel a kitáblázott színének |
| Added when the steepest part is a harder colour than the average (581) | It has a red stretch of 39% | Van benne egy 39%-os piros rész |

**A3. The warning gives its real reason.** "Few recorded runs (1–2)" also stands on 1,554 sections with 3 or more recorded runs. There
it becomes "The recordings cover only part of it" / "A felvételek csak egy részét fedik le".

**A4. Each resort once in the search.** 27 of the 35 recorded resorts come up twice when typed. They become one entry. Every entry
shows its country, and those with recordings say "recorded ski days" / "felvett síelős napok".

**A5. Privacy notice.** Today's notice is Hungarian only, describes ads the site does not have, and says nothing about
accounts, uploaded ski days, sharing a position with friends, or what is kept on the phone. The block writes a draft in both languages
from what the code does. **The owner reads it, and only then does it replace the page.** It is a draft, not legal advice.

## B. A better slope card

1. **The tapped place stays in view.** The card covers the lower 60 % of a phone and often the slope just tapped. The map now slides just
   enough to bring the tapped point above the card (on a laptop: beside it). It never slides while a route is being followed, or
   after the person has moved the map. Closing the card does not move it back.
2. **Names and dates.** "2" becomes "Run 2" / "2. pálya", "8b" becomes "Run 8b" / "8b pálya"; real names stay. Dates read the same on every card
   ("14 February 2025").
3. **"Route here" is the main button** on the three slope cards (slope section, marked run, recorded run), at the bottom
   where the pin card has it. It leads to the tapped point.
4. **Ski days and reporting move to the end**, into one closed row "Ski days here · 3". On the recorded run's card, "Report this ski
   day" becomes a plain button below everything.
5. **Black samples get a light ring**, so they show on the dark cards.

## C. A first screen that explains itself

1. **It opens on the recorded Alpine resorts** (24 of 35 on a phone), not on all of Europe. A link still opens where it points.
   A link with a zoom like `12.5` works too; today it silently opens Europe.
2. **The colour key starts closed** on screens under 1024 px wide or 700 px high, where it covers the map, with the colour strip still visible. On a laptop it
   starts open and the first view leaves room for it.
3. **One sentence, once**: "See how steep ski slopes really are, from recorded ski days. Pick a ski area to start." / "Nézd meg, milyen
   meredekek valójában a sípályák, felvett síelős napok alapján. Válassz egy síterepet!" It goes away for good with its X, or once the person reaches a ski area. Never shown
   to someone who opened a link.
4. **One route button on phones**: the one in the bottom bar. The search field gets its width back. The laptop keeps its button.

## D. A calmer map

Zoomed out to whole slopes, the map draws the recorded lines, the shading, contours every 5 m, dividing lines, arrows and white stripes on top of each
other. Three looks were drawn on the live map at Kitzsteinhorn. Two were first ideas: fewer lines, and one flat colour per section. **The owner chose a third on
24 December: "preserve the original segment coloring, but hide the runs behind them, remove height lines, etc."**

The picture the owner chose from: `2026-12-24-calm-map-chosen.webp`, beside this file.

- **Stays, at every zoom:** the steepness colours inside each slope section exactly as now, pale and striped where recordings are few; names, lifts, dashed official
  runs; the pale flat areas and their small dashes (asked for on 23 December).
- **Goes, at every zoom:** the recorded lines behind a slope section, the dividing lines between sections, and the direction arrows. The height lines went too, and came
  back the same day (the owner: "I want the height lines back", then "a little less": one every 10 m).
- **Comes back on a tap:** the tapped section shows its outline, its direction arrow and the yellow tilt arrows, as now. A tapped recorded run, or a shown ski day, is drawn on top.
- Recorded lines outside every slope section stay, or those places would be empty. So do the lines when zoomed out further (up to 14 in the address bar), where sections are not
  drawn.
- The Studio keeps today's look, with everything on it.

It works with the map files that are live today, so it needs no map build, and the shading shows in full from 15 in the address bar.

**The background map in two files.** Cloudflare stores files up to 512 MB on Free, Pro and Business plans ([its docs](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)); ours is 712 MB, so every piece
comes from the far end every time. Measured on the live file: zooms 0–10 are 330 MB, zooms 11–15 are 383 MB. Two files fit. The app must
understand two files **at least a week before** the build makes them, or phones with an old app lose the background when zoomed out.
Saved areas keep working and fetch the background again on their next update, as after any new background map.

## E. A video that asks for ski days

The owner wants a Hungarian video for social media and Facebook groups that shows what the site can do and brings in more recorded ski days, made with
HyperFrames. Two wishes come with it: new graphical ideas are welcome, and **the video must not misrepresent the project**. What could look better is improved in the
app first and filmed after.

**One film, two shapes.** 30 to 40 seconds, upright (1080x1920) for Reels, Stories and TikTok, and 4:5 (1080x1350) for the Facebook feed and groups. It works without sound: every
statement is text on screen. A cover picture and the Hungarian post text come with it. The owner posts it; no session ever does.

**What it says.** One thing to remember: *the marked colour does not tell you how steep a slope is, recorded ski days do, and yours is missing.* The opening is a real case: run 1 at
Kitzsteinhorn is marked blue, and 16 recorded runs show a stretch of it that averages 33.5 %, which is red. The honest reason to ask: 45 % of the slope sections rest on one single
recorded run.

**Truth rules.**
- Everything that looks like the app is the app: filmed from the live version, with real data. Nothing is drawn to look like a screen.
- An animation inside the app's picture exists in the app. An idea that comes up while making the video is built and live first, or it stays out. Titles and cuts around the app's picture are free.
- Every number comes from the live map on the day of the render, with its source written down.
- What is an estimate is called one (sun, snow, times of runs nobody recorded). What has a condition says so (friends are seen while the app is open; a new day is on the map after the nightly update).
- No other person's ski day, name or position is shown. Friends in the film have made-up names on a test server.

**Ready for the people it brings.** Four gaps would waste the campaign, so they close first:
- A link to the site shows no picture and no description when posted.
- The app asks for a GPX file and nowhere says how to get one out of a ski app.
- Links tapped inside Facebook open in Facebook's own browser. Google refuses to sign people in inside such browsers ([its announcement](https://developers.googleblog.com/2021/06/upcoming-security-changes-to-googles-oauth-2.0-authorization-endpoint.html?m=1)), and passkeys are reported not to work reliably there. Adding a day needs a sign-in.
- The privacy notice does not describe what adding a day stores (A6). It must be right before strangers are asked for their recordings.

## Approaches weighed

- **White map:** only splitting the file (fewer bad answers, but still no second try), or only trying again. Trying again comes first: small, works for
  any failure, needs no build. The split makes the map faster.
- **Marked and measured:** changing the rule to judge by the steepest part would turn 372 sections "steeper than marked" overnight. Rejected; the words were wrong, not the
  rule.
- **Keeping the slope in view:** map padding (only `LocateControl` may set it, and it would fight route following), a lower card (hides the numbers), or one
  small slide. The slide.
- **Search:** removing double entries in the build would leave older `areas.json` files wrong. Done in the app.
- **Hiding the recorded lines:** the lines do not know which section they lie in, so they cannot be filtered out without a build. A snow-coloured ground under the shading,
  in the shape of the sections, covers exactly those that lie behind one.

- **The video:** a plain screen recording (honest, but slow and unreadable on a phone), a drawn explainer (pretty, but shows an app that does not exist), or the real app filmed and cut with large
  text. The last.

## Left out on purpose

Typing place names into the route fields (its own project). Pinch zoom of the page and the light map in dark mode (the owner's choices). The "Offline
maps" sheet offering a resort at any zoom. Opening where the person last looked.
