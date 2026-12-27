# Weather on the ski areas' cards

Approved by the owner on 27 December 2026, with five days.

## What and why

The forecast was only in the sun view, for the hour on the slider. Somebody choosing where to ski wants the days side by side. The card of a ski area now begins with the next five: the sky, the temperature at noon and the fresh snow.

## Rules

- After 16:00 at the resort, when the lifts have closed, the list begins with tomorrow.
- Fresh snow is counted from 16:00 to 16:00, so what falls in the night stands at the morning after it.
- The sky is that of the lifts' hours, 9:00 to 16:00. Rain or snow names the day by what brings more water, from 1 mm of rain or 1 cm of snow.
- The numbers are for one height, about halfway up the runs, and the tile says which.
- A forecast older than an hour says its age, as in the sun view. Without one there is no tile.
- No weather on the card of a lift pass over many valleys, and none in the embedded map (the free service that stands in for our own is not for other people's pages).

## Parts

- `live/forecast.py`: six days, rain and showers. The app works with a server from before this: fewer days, and no rain.
- `frontend/src/resort/weather.ts`: the point that is asked, and the days made of the hours.
- `frontend/src/components/ResortWeather.tsx`: the tile. It keeps its place while the forecast is on its way, so that nothing moves under a finger.
- `frontend/src/sun/forecast.ts`: the phone keeps the newest 30 forecasts.

## Approaches

- **The hours the server already hands out, made into days on the phone: chosen.** One address, one answer kept for the card and the sun view.
- Daily values from Open-Meteo: ready made, but they run from midnight to midnight, and the server would keep a second answer for each area.
- The three days that were there: no server update, but only two of them are left in the evening.

A recorded area takes the point and height of the sun view, so both show one forecast. Any other one takes its row in `areas.json`. `sun-eu.bin` has a point for each of them too, but its list alone is 700 KB.
