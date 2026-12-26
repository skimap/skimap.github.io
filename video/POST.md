# Texts for posting

The new privacy notice is live since 24 December. Pull request 49, whose shorter names the film shows, is merged. On the day of posting run `node video/facts.mjs` again: the film says 16 recorded runs, marked blue, red on average.

## With the long film

> Volt már, hogy egy kék pálya közepén egyszer csak sokkal meredekebb lett alattad a lejtő?
>
> Csinálok egy ingyenes sítérképet, a siterkep.hu-t. Síelők felvett lesiklásaiból számolja ki, melyik szakasz mennyire meredek, és aszerint színezi a pályákat.
>
> Amit még tud:
> 🔎 ha nem tudod a síterep nevét, írj be egy közeli települést
> ☀️ megmutatja, hol süthet a nap, és kérhetsz naposabb utat
> 👨‍👧 tervez csak kék utat, ha gyerekkel vagy kezdővel mész
> 📍 kijelölhettek rajta találkozót a barátaiddal
> 📶 ha előre elmented, térerő nélkül is megy
>
> Már 4 789 lesiklás van rajta, de a szakaszok csaknem fele még egyetlen lesikláson alapul. Ebben kérem a segítségeteket: ha rögzíteni szoktad a síelésedet, tedd fel egy napodat! Egy GPX-fájl kell hozzá és egy belépés, a videó végén lépésről lépésre megmutatom. A térképre név és dátum nélkül kerül.
>
> 👉 https://siterkep.hu/?add=1
>
> Saját projekt, úgyhogy kérdezzetek, kritizáljatok nyugodtan!
>
> A napsütés és a meredekség becslés, a helyszíni táblák az irányadók. Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com

4,789 recorded runs, the number that the film shows too (`COUNT` in `lejto/film.js`), and 4,198 of 9,488 sections (44 %) resting on one recorded run: `video/facts.mjs`, 26 December. Read them again on the day of posting. The number of ski areas is left out on purpose: it counts some twice, a wide region beside its parts.

## Shorter, for Reels

> Kéknek jelölik, itt mégis piros. A siterkep.hu síelők felvett lesiklásaiból mutatja, melyik szakasz mennyire meredek. Ingyenes, és a te napod is felkerülhet: https://siterkep.hu/?add=1
> Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com

## Answers

**Mi lesz a felvételemmel?** A lesiklások kerülnek a térképre, a szezonnal együtt; név, dátum és pontos idő nélkül. A nap első és utolsó 300 méterét levágjuk. Az eredeti fájlt megőrizzük, de nem tesszük közzé.
(`day/store.py` `export_stream`, `add_upload`; `day/clean.py` `TRIM_M`; privacy notice, sections 2 and 3)

**Ki látja?** A lesiklásaidat bárki, a térkép nyilvános. Az látszik, hogy melyik lesiklások tartoznak egy naphoz, és a sebesség is kiszámítható belőlük; az nem, hogy kié és melyik nap volt.
(privacy notice, section 3)

**Törölhetem?** Igen, a síelős napjaid között bármikor törölheted a napot, vagy az egész fiókodat. A térképről a következő frissítéssel tűnik el.
(`day/store.py` `delete_account`, the app's list of ski days; copies in backups: privacy notice)

**Honnan lesz GPX-fájlom?** Olyan fájl kell, amelyben az időpontok is benne vannak. Stravánál a strava.com oldalon (nem az alkalmazásban) nyisd meg a síelésedet, és a három pont menüjében: Export GPX. Más alkalmazásban keresd a megosztást vagy az exportálást.
(the app's own help, `gpx.*` in `frontend/src/i18n.tsx`)

**Kerül valamibe?** Nem.

**Miért kell belépni?** Hogy csak te törölhesd, amit feltettél. Nevet és e-mail-címet nem tárolunk.
(`day/store.py` `accounts`; privacy notice, section 2)

**Biztos, hogy jó a mérés?** Telefonok és órák felvételeiből számoljuk, egy felvétel tévedhet. Ezért jó, ha minél több van. Mindig a helyszíni táblák az irányadók.

## Before posting

- The day server on the VM runs today's code, and last night's map update was green.
- `https://siterkep.hu/?add=1` opened once from the Facebook app on a phone.
- Facebook's Sharing Debugger: "Scrape again" for `https://siterkep.hu/` and `https://siterkep.hu/?add=1`.
- Each group's rule on own projects.
