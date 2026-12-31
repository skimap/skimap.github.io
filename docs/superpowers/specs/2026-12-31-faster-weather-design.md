# Snow and weather that come sooner: design

**Why.** The snow on a slope's card took 5 to 9 seconds for the first slope in an area (measured on the live site, 2026-12-31). The next slope there took 0.4 to 1.

**Cause.** Our copy of Open-Meteo keeps only the pieces of the weather files that somebody asked for. In a new area it fetches 60 to 110 pieces from Amazon, and within one question it does so mostly one after the other. A slope a few kilometres away needs almost none.

**What changes**

1. *One question for each value, all at once* (`day/snowweather.py`: 11 values; `live/forecast.py`: 6). The copy then fetches for all of them at the same time. The values are the same. Answers for other hours than the rest are not put together: that counts as a failure.
   For the snow the 10 days are also asked for in 3 parts (`DAY_PARTS`), so 33 questions go out together. The French model, which the Pyrenees get, has 2 to 10 times as many pieces as the others, and those of one value lie one behind the other in time. The days are named by date, so an answer for other hours is noticed.
2. *The last forecast first.* From one hour to three (`LATE_S`, `LATE_MAX`) it is shown at once, and a new one is fetched for the next look. Between three and six hours the live server asks first, as before. The free service is still asked with one question, because each one counts against its limits.

3. *The area on the map is loaded ahead* (the owner said yes, 2026-12-31). While the map shows a ski area, the app sends its rough place, to 0.1 of a degree, to `GET /day/snow/ahead?lat&lon`: 204 at once, and the day server loads the weather there in the background. The app says each place once in half an hour, the server loads each once an hour. At most 2 of the 3 places at the weather copy are for this, so a tapped slope never waits behind it; when both are taken it is left out. Nothing in summer. An older server answers 404, which the app ignores. The privacy notice says so in both languages.

**Measured** on a copy of the weather server in a cloud session, new areas: 1.3 to 4.6 s before for the snow, 0.4 to 1.4 s after. The VM is further from the files, so its numbers are higher; measure there after the update. With the area loaded ahead (0.2 to 0.3 s there), the first tap took 0.02 to 0.15 s, for the server alone.

**Not chosen**

- Loading every ski area ahead on the server: 4 to 6 MB for each area, again after every new run of a weather model.
- Fewer values or days: the snow model needs them.
- A larger store or more memory for the copy: the pieces are missing because nobody asked for them yet, not because they were thrown away.

On the live server after the first two steps (0.4 s of each is only the way there): 0.4 to 1.0 s with the area loaded ahead, 0.7 to 7 s straight away, 6 to 10 s in the Pyrenees. The three parts, in a cloud session: 0.3 to 1.8 s in the Pyrenees where it was 2.5 to 7.5, and 0.2 to 0.8 s elsewhere where it was 0.7 to 1.0. The first question for a weather model after the program starts takes longer than any after it.
