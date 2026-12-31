# Our own weather server

The forecast of the sun view, of the sunny routes and on the ski areas' cards comes from Open-Meteo. Its free address is for non-commercial use only. This puts our own copy of the same program on the VM: the same forecasts, no fee, and commercial use allowed.

- **What it needs:** Docker, 8 GB of free disk (a 5 GB store that never grows, and the program), at most 1 GB of memory and one core. It loads only the pieces of the weather files that somebody asks for, from the public files Open-Meteo keeps at Amazon.
- **Who reaches it:** only the VM itself, on port 8789. The live server (`live/forecast.py`) asks it and hands the answer to the phones, as before.
- **The snow on a slope's card** needs it too: the day server (`day/snowweather.py`) asks the same address by itself, and never the free service. Without our own copy there is no snow prediction. `DAY_WEATHER` in `/etc/skimap-day.env` can name another address, or `off`.
- **Licence:** the data is CC BY 4.0, so the Open-Meteo credit in the app stays. The program is AGPL-3.0; we run it unchanged, so there is nothing to publish.

## Install it and switch over (on the VM)

1. Update the servers ([operations.md](operations.md)). Nothing changes for visitors yet.
2. Install it and compare it with today's source:

   ```bash
   sudo bash /opt/skimap-src/live/deploy/weather.sh install
   ```

   It must end with `The forecasts are the same.` If some places differ, a new forecast may have just come out: run it again after 15 minutes with `compare` in place of `install`.
3. Switch over:

   ```bash
   sudo bash /opt/skimap-src/live/deploy/weather.sh on
   ```

   It must end with `weather ok`.

Back to the free service at any time: the same command with `off`. To delete it too: `remove`.

A small check after the weather in the sun view and on a ski area's card shows that our own copy made that forecast. There is none when it came from the free service.

## When it stops

Visitors get the last forecast of an area for up to 6 hours, and after that the free service; an area nobody asked for before gets the free service at once. What came from there is replaced as soon as our copy answers again. A phone asks the free service itself only when the live server gives no sign of life (`/health`), no forecast, or no answer in 35 seconds. `https://live.siterkep.hu/health` says `weather down` in place of `weather ok`; a monitor can watch for those words. Why it stopped:

```bash
sudo docker logs --tail 50 skimap-weather
```

It starts again by itself after a crash or a reboot.

## Before the site earns any money

The free service must not be asked any more, in two places:

1. On the VM, so that our server never asks it:

   ```bash
   sudo bash /opt/skimap-src/live/deploy/weather.sh alone
   ```

2. On GitHub, so that phones never ask it: Settings, Secrets and variables, Actions, Variables, a new variable `FREE_WEATHER` with the value `off`. Then Actions, *Deploy to GitHub Pages*, **Run workflow**.

From then on, when our copy is down for more than 6 hours, the app says that there is no forecast. Do not run `compare` or `install` on a commercial site without thought: they ask the free service 12 times.

## A newer version

The version is fixed in `live/deploy/weather.sh`. Weather services change their models now and then, so once a season put the newest version's digest there, update the servers, and run `install` again: it compares by itself.
