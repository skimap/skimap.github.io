# The card and the picture of a ski day

Approved by the owner on 27 December 2026.

## What and why

Opening an own ski day showed its track, date and resort only. It now has a card with the day's numbers, and a picture of the day to send to others. The picture also brings people to the site.

## Rules

- Four numbers: runs, height skied, distance skied without lifts, and the steepest 200 m.
- The steepest 200 m stands in the preview of a day being added too, where the average of the steepest run stood. On 19 old recordings that average was 16 to 41 %, which hides the steep parts. Over 100 m one day came out at 90 %, most likely an error in the heights; over 200 m the days gave 21 to 60 %. Steeper than 45 degrees is left out, and a run shorter than 200 m counts whole.
- The card opens with the day, from the list or from the "your day is on the map" notification. Closing it leaves the track and the line at the top; a tap on that line brings the card back.
- A track opened from Reports has no card: it is somebody else's day.
- The picture holds the resort, the date, the track, the four numbers, siterkep.hu and the map's sources. It has no name. The day of adding is never shown as the day of skiing.
- The picture is made on the phone and is sent nowhere by us. Its track is the stored one, with its ends already cut.
- The picture always has the steepness map. With another layer on, "Share picture" changes to it first.
- No top speed: errors of the position distort it, and it rewards skiing too fast.

## Parts

- `frontend/src/day/summary.ts`: the numbers, from the points that `GET /day/uploads/<id>` already gives. The distance is the one in the list of days.
- `frontend/src/day/dayPicture.ts`: the texts, the crop of the map and the drawing. What it shares with the picture of all ski areas is in `areasPicture.ts`.
- `frontend/src/components/ShownDaySheet.tsx` and `useDayPicture.ts`: the card, and taking the picture. The map is photographed as soon as the track is drawn, because a phone opens its share window only right after a tap.
- `frontend/src/day/preview.ts`: `frameFor` keeps the first view of a day inside the shape of the picture.

## Approaches

- **Numbers worked out on the phone: chosen.** No server update, and days already added have them at once.
- Numbers kept by the day server: the list could show them too, but it needs an update and a pass over all days.
- A picture made by a server: the same on every phone, but the track would have to leave it for that.
