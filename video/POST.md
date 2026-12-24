# Texts for posting

The new privacy notice is live since 24 December. **Do not post before pull request 49 is live** (the film shows its shorter names). On the day of posting run `node video/facts.mjs` again: the film says 16 recorded runs, marked blue, red on average.

## For ski groups

> Csinálok egy ingyenes sítérképet, a siterkep.hu-t: nem azt mutatja, milyen színűre festették a pályát, hanem hogy felvett lesiklások alapján valójában mennyire meredek. Van, ahol a kék pálya egy szakasza inkább piros, és ezt jó előre tudni, ha gyerekkel vagy kezdővel mész.
> Azt is mutatja, hol süthet éppen a nap, tud naposabb utat keresni, és a barátaiddal találkozót jelölhettek ki rajta.
> Sok pályáról viszont még csak egyetlen felvételünk van. Ha szoktad rögzíteni a síelésedet (Strava, Slopes vagy más, ami GPX-et ad), add hozzá egy napodat: https://siterkep.hu/?add=1
> Saját projekt, kérdezzetek, kritizáljatok nyugodtan!

## For Reels

> Kéknek jelölik, itt mégis piros. A siterkep.hu felvett lesiklásokból mutatja, milyen meredek a pálya. Add hozzá a síelős napodat: https://siterkep.hu/?add=1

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

- Pull request 49 is live.
- The day server on the VM runs today's code, and last night's map update was green.
- `https://siterkep.hu/?add=1` opened once from the Facebook app on a phone.
- Facebook's Sharing Debugger: "Scrape again" for `https://siterkep.hu/` and `https://siterkep.hu/?add=1`.
- Each group's rule on own projects.
