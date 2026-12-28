# Texts for posting

On the day of posting run `node video/facts.mjs` again: the film says marked blue, 35 % and red on average.

## With the long film

> Volt már, hogy egy kék pálya közepén egyszer csak sokkal meredekebb lett alattad a lejtő?
>
> Csinálok egy ingyenes sítérképet, a siterkep.hu-t. Síelők felvett lesiklásaiból számolja ki, melyik szakasz mennyire meredek, és aszerint színezi a pályákat.
>
> Amit még tud:
> 🔎 ha nem tudod a síterep nevét, írj be egy közeli települést
> 🌨️ ötnapos időjárás és friss hó a síterepek oldalán, és az is, mi van nyitva, ahol a síterep közli
> ☀️ megmutatja, hol süthet a nap, és választhatsz naposabb utat
> 👨‍👧 tervez csak kék utat, ha gyerekkel vagy kezdővel mész
> 📍 kijelölhettek rajta találkozót a barátaiddal
> 📶 ha előre elmented, térerő nélkül is megy
>
> Már több mint 4 900 lesiklás van rajta, de a szakaszok csaknem fele még egyetlen lesikláson alapul. Ebben kérem a segítségeteket: ha rögzíteni szoktad a síelésedet, tedd fel egy napodat! Egy GPX- vagy FIT-fájl kell hozzá és egy belépés, a videó végén lépésről lépésre megmutatom. A térképre név és dátum nélkül kerül.
>
> 👉 https://siterkep.hu/?add=1
>
> Saját projekt, úgyhogy kérdezzetek, kritizáljatok nyugodtan!
>
> A napsütés és a meredekség becslés, a helyszíni táblák az irányadók. Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com · Nyitvatartás: LiftRadar (CC BY 4.0), kitzsteinhorn.at, intermaps.com, lawine.salzburg.at, lawinenwarndienst-niederoesterreich.at

4,931 recorded runs, rounded down as in the film (`COUNT` in `lejto/film.js`), because the number changes every night; and 4,181 of 9,524 sections (44 %) resting on one recorded run: `video/facts.mjs`, 28 December. Read them again on the day of posting. The number of ski areas is left out on purpose: it counts some twice, a wide region beside its parts.

## With the short film on uploads

> Rögzíted a síelésedet telefonnal vagy órával? Akkor sítérképet is rajzolhatsz vele.
>
> A siterkep.hu síelők felvett lesiklásaiból számolja ki, melyik pályaszakasz mennyire meredek. Már több mint 4 900 lesiklás van rajta, de a szakaszok csaknem fele még egyetlen lesikláson alapul, és sok pályáról nincs adat.
>
> Így teheted fel egy napodat:
> 1. Töltsd le a síelésedet a sportappodból, GPX- vagy FIT-fájlként.
> 2. Nyisd meg: https://siterkep.hu/?add=1. Lépj be, és válaszd ki a fájlt.
> 3. Nézd meg, és tedd fel. Másnap már rajta van a térképen.
>
> Név és dátum nélkül kerül fel. A nap első és utolsó 300 métere lemarad, kivéve azt a végét, amelyik liftnél vagy pályán van. Ha gyakran síelsz, a telefonod Megosztás menüjéből még rövidebb: ezt egyszer kell beállítani, az Új nap alatt leírtam, hogyan.
>
> Ingyenes, saját projekt. Kérdezzetek nyugodtan!
>
> A meredekség becslés, a helyszíni táblák az irányadók. Térkép: © OpenStreetMap közreműködők

## With the short film on the other features

> Egy síelős nap a siterkep.hu-val. Ingyenes sítérkép, és azt is mutatja, melyik pályaszakasz mennyire meredek valójában.
>
> 🔎 Előző este: ha nem tudod a síterep nevét, írj be egy közeli települést. A síterep linkjét elküldheted a többieknek, a térképet pedig elmentheted, ha nem lesz térerő.
> 👨‍👧 Reggel: tervez csak kék utat, és menet közben megmondja, merre tovább.
> ☀️ Délelőtt: megmutatja, hol süthet a nap.
> 🍲 Délben: hütték, bárok és WC-k a térképen, és az út odáig.
> 📍 Délután: találkozó a barátaiddal.
>
> Keresd meg a síterepedet: https://siterkep.hu
>
> A napsütés és a meredekség becslés, a helyszíni táblák az irányadók. Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com

## Shorter, for Reels

> Kéknek jelölik, itt mégis piros. A siterkep.hu síelők felvett lesiklásaiból mutatja, melyik szakasz mennyire meredek. Ingyenes, és a te napod is felkerülhet: https://siterkep.hu/?add=1
> Térkép: © OpenStreetMap közreműködők · Időjárás: Open-Meteo.com

## Answers

**Mi lesz a felvételemmel?** A lesiklások kerülnek a térképre, a szezonnal együtt; név, dátum és pontos idő nélkül. A nap első és utolsó 300 méterét levágjuk, kivéve azt a végét, amelyik liftnél vagy pályán van. A nap teljes útvonalát, a magasságokat és az időpontokat megőrizzük, amíg nem törlöd, de nem tesszük közzé. Mást, például nevet vagy pulzust, nem tartunk meg a fájlból.
(`day/store.py` `export_stream`, `add_upload`; `day/clean.py` `TRIM_M`; privacy notice, sections 2 and 3)

**Ki látja?** A lesiklásaidat bárki, a térkép nyilvános. Az látszik, hogy melyik lesiklások tartoznak egy naphoz, és a sebesség is kiszámítható belőlük; az nem, hogy kié és melyik nap volt.
(privacy notice, section 3)

**Törölhetem?** Igen, a síelős napjaid között bármikor törölheted a napot, vagy az egész fiókodat. A térképről a következő frissítéssel tűnik el.
(`day/store.py` `delete_account`, the app's list of ski days; copies in backups: privacy notice)

**Honnan lesz fájlom a síelésről?** GPX- vagy FIT-fájl kell, amelyben az időpontok is benne vannak. Strava: a strava.com oldalon (nem az alkalmazásban) nyisd meg a síelésedet, és a három pont menüjében: Export GPX. Garmin: a connect.garmin.com oldalon a fogaskerék alatt: Export to GPX. Slopes: a naplóban a nap három pontja alatt: Export As, GPX. Más alkalmazásban keresd a megosztást vagy az exportálást.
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
