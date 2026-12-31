# Snow and weather that come sooner: design

**Why.** The snow on a slope's card took 5 to 9 seconds for the first slope in an area (measured on the live site, 2026-12-31). The next slope there took 0.4 to 1.

**Cause.** Our copy of Open-Meteo keeps only the pieces of the weather files that somebody asked for. In a new area it fetches 60 to 110 pieces from Amazon, and within one question it does so mostly one after the other. A slope a few kilometres away needs almost none.

**What changes**

1. *One question for each value, all at once* (`day/snowweather.py`: 11 values; `live/forecast.py`: 6). The copy then fetches for all of them at the same time. The values are the same. Answers whose hours differ (midnight passed in between) are not put together: that counts as a failure, and the next ask is right.
2. *The last forecast first.* From one hour to three (`LATE_S`, `LATE_MAX`) it is shown at once, and a new one is fetched for the next look. Between three and six hours the live server asks first, as before. The free service is still asked with one question, because each one counts against its limits.

**Measured** on a copy of the weather server in a cloud session, new areas: 1.3 to 4.6 s before for the snow, 0.4 to 1.4 s after. The VM is further from the files, so its numbers are higher; measure there after the update.

**Not chosen**

- Loading every ski area ahead on the server: 4 to 6 MB for each area, again after every new run of a weather model.
- Fewer values or days: the snow model needs them.
- A larger store or more memory for the copy: the pieces are missing because nobody asked for them yet, not because they were thrown away.

**Asked of the owner, not built:** the app says which area the map rests on (to about 10 km), and the day server loads it before the first tap.
