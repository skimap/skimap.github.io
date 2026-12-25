import {describe, expect, it} from 'vitest'
import {format, STRINGS} from './i18n'
import {projectFiles, readProjectFile} from './testSupport'

describe('format', () => {
    it('fills placeholders', () => expect(format('Segment {k} of {n}', {k: 3, n: 6})).toBe('Segment 3 of 6'));
    it('fills a repeated placeholder and leaves unknown ones', () => {
        expect(format('{a}{a} {b}', {a: 1})).toBe('11 {b}');
    });
});

describe('STRINGS', () => {
    it('names a passkey the way the sign-in sheet does', () => {
        const hu = Object.values(STRINGS.hu).join('\n');
        expect(hu).not.toMatch(/jelkulcs/i);
        expect(STRINGS.hu['account.addPasskey']).toMatch(/^Hozzáférési kulcs/);
        expect(STRINGS.en['account.addPasskey']).toContain('Face ID');
    });
    it('has every key in both languages', () => {
        expect(Object.keys(STRINGS.hu).sort()).toEqual(Object.keys(STRINGS.en).sort());
    });
    it('uses the same placeholders in both languages', () => {
        const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        for (const k of Object.keys(STRINGS.en) as (keyof typeof STRINGS.en)[]) {
            expect(holes(STRINGS.hu[k]), k).toEqual(holes(STRINGS.en[k]));
        }
    });
    it('has the segment sheet strings', () => {
        expect(STRINGS.en['seg.of']).toBe('Slope section {k} of {n}');
        expect(STRINGS.hu['seg.of']).toBe('{k}. pályaszakasz / {n}');
        expect(STRINGS.en['legend.tapSegment']).toBe('Tap a slope section for its numbers');
    });
});

describe('unused strings', () => {
    it('has no bare share key', () => {
        expect('share' in STRINGS.hu).toBe(false);
        expect('share' in STRINGS.en).toBe(false);
    });
});

const KEYS = ['here', 'send', 'label', 'set', 'routeMe', 'clear', 'setBy', 'banner', 'moved', 'everyone', 'there', 'away', 'chip', 'untitled', 'setting', 'clearConfirm'].map(k => `meet.${k}`)
const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',')

describe('meet strings', () => {
  it.each(KEYS)('%s exists in both languages with the same placeholders', k => {
    const hu = (STRINGS.hu as Record<string, string>)[k], en = (STRINGS.en as Record<string, string>)[k]
    expect(hu).toBeTruthy()
    expect(en).toBeTruthy()
    expect(holes(hu)).toBe(holes(en))
  })
  it('spot checks', () => {
    expect(STRINGS.en['meet.routeMe']).toBe('Route me there')
    expect(STRINGS.hu['meet.everyone']).toBe('Mindenki ott lesz kb. {min} perc múlva')
    expect(STRINGS.en['meet.chip']).toBe('Meet · {min} min')
    expect(STRINGS.hu['meet.setBy']).toBe('{name} állította be · {ago}')
  })
})

describe('sun strings', () => {
    it('keeps the placeholders of the softening hint', () => {
        expect(STRINGS.hu['sun.hint.soften']).toContain('{time}');
        expect(STRINGS.en['sun.hint.soften']).toContain('{time}');
    });
    it('has the panel and card strings', () => {
        for (const k of ['sun.now', 'sun.time', 'sun.day.today', 'sun.day.tomorrow', 'sun.loading', 'sun.noData', 'sun.card.unnamed',
            'sun.card.strip', 'sun.card.estimate', 'sun.card.estimateTerrain', 'sun.card.estimateTrees', 'sun.card.estimateBare'] as const) {
            expect(STRINGS.hu[k], k).toBeTruthy();
            expect(STRINGS.en[k], k).toBeTruthy();
        }
        expect(STRINGS.en['sun.card.strip']).toContain('{day}');
    });
});

describe('unused strings', () => {
    // Every key must appear as a quoted literal somewhere outside i18n.tsx (or match a dynamic prefix used by a template).
    const src = [...projectFiles('src'), ...projectFiles('e2e')].filter(([p]) => p !== 'src/i18n.tsx' && !/\.test\.tsx?$/.test(p)).map(([, t]) => t).join('\n');
    const dynamic = ['route.unnamed'];
    it('has no key that nothing refers to', () => {
        const unused = Object.keys(STRINGS.hu).filter(k => !dynamic.some(d => k.startsWith(d)) && !src.includes(`'${k}'`) && !src.includes(`"${k}"`) && !src.includes(`\`${k}\``));
        expect(unused).toEqual([]);
    });
    it('has dropped the keys the redesign left behind (about is also a More row id, so the scan cannot see it)', () => {
        for (const k of ['about', 'legend.piste', 'lang.switch', 'offline.open', 'route.open', 'live.open', 'sheet.date']) {
            expect(k in STRINGS.hu, k).toBe(false);
            expect(k in STRINGS.en, k).toBe(false);
        }
    });
});

describe('add your day copy', () => {
  it('says a deleted day leaves the map after tonight\'s update', () => {
    expect(STRINGS.en['day.deleteConfirm']).toBe("Delete this ski day from the map? It leaves the map after tonight's update.")
    expect(STRINGS.hu['day.deleteConfirm']).toContain('esti frissítés után')
  })
  it('has the added-descents line in both languages', () => {
    expect(format(STRINGS.en['day.addedN'], {n: 2})).toBe('2 descents added')
    expect(format(STRINGS.hu['day.addedN'], {n: 2})).toBe('2 lesiklás hozzáadva')
  })
  it('uses the agreed Hungarian wording', () => {
    expect(STRINGS.hu['day.signIn.title']).toBe('Jelentkezz be a síelős napod hozzáadásához')
    expect(STRINGS.hu['day.stat.drop']).toBe('Lesiklott szint')
    expect(STRINGS.hu['reports.done']).toBeTruthy()
    expect(STRINGS.en['reports.done']).toBe('Done')
  })
})

describe('names (UX sequences naming pass)', () => {
  const NAMES: [string, string, string][] = [
    ['layer.heat', 'Popular runs', 'Népszerű pályák'],
    ['layer.sun', 'Sun and shade', 'Napsütés'],
    ['layers.title', 'Map view', 'Térképnézet'],
    ['more.title', 'More', 'Menü'],
    ['account.open', 'Account', 'Fiók'],
    ['bar.route', 'Route', 'Útvonal'],
    ['bar.day', 'Add day', 'Új nap'],
    ['bar.friends', 'Friends', 'Barátok'],
    ['route.title', 'Plan a route', 'Útvonaltervezés'],
    ['live.title', 'Ski with friends', 'Síelés barátokkal'],
    ['live.start', 'Share my location', 'Helyzetem megosztása'],
    ['live.offline', 'No connection to group', 'Nincs kapcsolat a csoporttal'],
    ['offline.save', 'Save for offline use · {mb} MB', 'Mentés offline használatra · {mb} MB'],
    ['more.link', 'Share or open a link', 'Link megosztása vagy megnyitása'],
    ['link.title', 'Share or open a link', 'Link megosztása vagy megnyitása'],
    ['link.shareView', 'Share this map spot', 'Térképrészlet megosztása'],
    ['more.language', 'Language · Nyelv', 'Nyelv · Language'],
    ['more.day', 'Add your ski day', 'Síelős napod hozzáadása'],
    ['day.title', 'Add your ski day', 'Síelős napod hozzáadása'],
    ['day.signIn.title', 'Sign in to add your ski day', 'Jelentkezz be a síelős napod hozzáadásához'],
    ['day.mine', 'Your ski days', 'Síelős napjaim'],
    ['day.stat.steepest', 'Steepest run (average)', 'Legmeredekebb lesiklás (átl.)'],
    ['day.stat.drop', 'Vertical skied', 'Lesiklott szint'],
    ['day.signIn.passkey', 'Continue with a passkey (Face ID, fingerprint or screen lock)', 'Folytatás hozzáférési kulccsal (arc, ujjlenyomat vagy képernyőzár)'],
    ['day.signIn.create', 'Create a passkey (Face ID, fingerprint or screen lock)', 'Hozzáférési kulcs létrehozása (arc, ujjlenyomat vagy képernyőzár)'],
    ['day.signIn.unsupported', 'This browser does not support passkeys.', 'Ez a böngésző nem támogatja a hozzáférési kulcsot.'],
    ['day.signIn.noKey', 'This device has no passkey for this site.', 'Ezen az eszközön nincs hozzáférési kulcsod ehhez az oldalhoz.'],
    ['sheet.title', 'Recorded run', 'Felvett lesiklás'],
    ['sheet.error', `Could not load this recorded run's numbers.`, 'Nem sikerült betölteni a felvett lesiklás adatait.'],
    ['sheet.avg', 'Average steepness', 'Átlagos meredekség'],
    ['seg.avg', 'Average steepness', 'Átlagos meredekség'],
    ['sheet.max', 'Steepest part', 'Legmeredekebb rész'],
    ['seg.max', 'Steepest part', 'Legmeredekebb rész'],
    ['seg.title', 'Slope section', 'Pályaszakasz'],
    ['seg.of', 'Slope section {k} of {n}', '{k}. pályaszakasz / {n}'],
    ['legend.tapSegment', 'Tap a slope section for its numbers', 'Koppints egy pályaszakaszra a részletekért'],
    ['seg.signed', 'Marked grade', 'Kitáblázott'],
    ['seg.measured', 'Measured', 'Mért'],
    ['seg.within', 'Matches its marked colour', 'Megfelel a kitáblázott színének'],
    ['seg.edge', 'On the edge of its marked colour', 'A kitáblázott színe határán van'],
    ['seg.easier', 'Easier than marked', 'Könnyebb a kitáblázottnál'],
    ['seg.onAverage', 'On average', 'Átlagosan'],
    ['seg.stretch0', 'It has a blue stretch of {pct}%', 'Van benne egy {pct}%\u2011os kék rész'],
    ['seg.stretch1', 'It has a red stretch of {pct}%', 'Van benne egy {pct}%\u2011os piros rész'],
    ['seg.stretch2', 'It has a black stretch of {pct}%', 'Van benne egy {pct}%\u2011os fekete rész'],
    ['seg.steeper', '1 colour steeper than marked', '1 színnel meredekebb a kitáblázottnál'],
    ['seg.steeper2', '{n} colours steeper than marked', '{n} színnel meredekebb a kitáblázottnál'],
    ['seg.ungraded', 'No marked grade', 'Nincs kitáblázott besorolás'],
    ['seg.passes', 'Based on {n} recorded runs', '{n} felvett lesiklás alapján'],
    ['legend.thin', 'Few or partial recordings', 'Kevés vagy hiányos felvétel'],
    ['seg.roughPart', 'The recordings cover only part of it', 'A felvételek csak egy részét fedik le'],
    ['seg.rough', 'Few recorded runs (1–2)', 'Kevés felvett lesiklás (1–2)'],
    ['route.blue', 'Up to blue', 'Kékig'],
    ['route.red', 'Up to red', 'Pirosig'],
    ['route.nolifts', 'Avoid lifts', 'Felvonók nélkül'],
    ['follow.go', 'Start', 'Indítás'],
    ['follow.stop', 'End route', 'Útvonal vége'],
    ['pin.title', 'Dropped pin', 'Kitűzött pont'],
    ['pin.label', 'Name', 'Név'],
    ['pin.time', 'Time', 'Mikor'],
    ['meet.set', 'Set meeting point', 'Találkozó kijelölése'],
    ['meet.setting', 'Setting…', 'Kijelölés…'],
    ['meet.clear', 'End meeting point', 'Találkozó lezárása'],
    ['meet.clearConfirm', 'End meeting point for everyone?', 'Lezárod a találkozót mindenkinek?'],
    ['report.button', 'Report a problem', 'Hiba jelzése'],
    ['owner.build', 'Map update', 'Térképfrissítés'],
    ['owner.rebuild', 'Update the map now', 'Térkép frissítése most'],
    ['owner.build.none', 'No map updates yet', 'Még nem volt frissítés'],
    ['day.preview', 'Your ski day', 'A síelős napod'],
    ['day.previewAt', 'Your ski day at {resort}', 'A síelős napod: {resort}'],
    ['day.checking', 'Checking your ski day...', 'A síelős napod ellenőrzése...'],
    ['day.unconfirmed', `We couldn't confirm it arrived. Look in Your ski days below before you try again.`, 'Nem tudtuk megerősíteni, hogy megérkezett. Nézd meg lent a Síelős napjaim listát, mielőtt újra próbálod.'],
    ['day.reject.too_many_parts', 'This file has too many separate descents. Try a single ski day.', 'Ebben a fájlban túl sok különálló lesiklás van. Próbálj egyetlen síelős napot.'],
    ['day.reject.too_long', 'This track runs longer than a day. Try a single ski day.', 'Ez a nyomvonal hosszabb egy napnál. Próbálj egyetlen síelős napot.'],
    ['day.reject.too_large', 'This file is over 5 MB. Export a single ski day.', 'Ez a fájl 5 MB-nál nagyobb. Exportálj egyetlen síelős napot.'],
    ['day.reject.full', 'The map cannot take more ski days right now.', 'A térkép most nem fogad több síelős napot.'],
    ['day.reject.sign_in', 'Please sign in again to add your ski day.', 'Jelentkezz be újra a síelős napod hozzáadásához.'],
    ['day.reject.duplicate', 'This ski day has already been added.', 'Ez a síelős nap már hozzá van adva.'],
    ['day.batch.addN', 'Add {n} ski days', '{n} síelős nap hozzáadása'],
    ['day.batch.addOne', 'Add 1 ski day', '1 síelős nap hozzáadása'],
    ['day.batch.more', 'Add more ski days', 'További síelős napok hozzáadása'],
    ['day.mineError', `Couldn't load your ski days.`, 'A síelős napjaid nem töltődtek be.'],
    ['day.showFailed', 'This ski day could not be shown just now. Try again.', 'Ez a síelős nap most nem jeleníthető meg. Próbáld újra.'],
    ['day.deleteConfirm', `Delete this ski day from the map? It leaves the map after tonight's update.`, 'Törlöd ezt a síelős napot a térképről? A ma esti frissítés után tűnik el onnan.'],
    ['day.deleteAccountConfirm', 'This deletes your account, every ski day you added to the map and the original files too. It cannot be undone.', 'Ez törli a fiókodat, minden hozzáadott síelős napodat a térképről és az eredeti fájlokat is. Nem vonható vissza.'],
    ['day.deleteFailed', 'That ski day was not deleted. Try again.', 'Ez a síelős nap nem lett törölve. Próbáld újra.'],
    ['report.track', 'Report this ski day', 'Síelős nap jelentése'],
    ['report.done.track', 'Thanks. Its line is off the map now. The colours of the slopes follow after tonight’s update.', 'Köszönjük. A vonala most már nem látszik a térképen. A lejtők színe a ma esti frissítés után követi.'],
    ['report.done.trackQueued', 'Thanks. The site owner will check this ski day.', 'Köszönjük. Az oldal tulajdonosa megnézi ezt a síelős napot.'],
    ['seg.daysHere', 'Ski days here', 'Síelős napok itt'],
    ['seg.trackUndated', `A visitor's ski day`, 'Egy látogató síelős napja'],
    ['reports.track', 'Ski day', 'Síelős nap'],
    ['day.stopShowing', 'Stop showing', 'Megjelenítés vége'],
    ['day.backDays', 'Your days', 'Napjaim'],
    ['day.backReports', 'Reports', 'Jelentések'],
    ['reports.undock', 'Back to the full window', 'Vissza a teljes ablakhoz'],
    ['reports.archive', 'Archive ski day', 'Archív síelős nap'],
    ['reports.segment', 'Slope section', 'Pályaszakasz'],
    ['reports.descent', 'Recorded run', 'Felvett lesiklás'],
    ['est.note', 'Rough estimate from the terrain. No recorded runs here yet.', 'Becslés a domborzatból. Itt még nincs felvett lesiklás.'],
    ['route.estimated', '≈ estimated from the terrain and the marked grade', '≈ becsült érték: a terep és a kitáblázott nehézség alapján'],
    ['seg.trackDescentsOne', '1 descent', '1 lesiklás'],
  ]
  it.each(NAMES)('%s', (k, en, hu) => {
    expect((STRINGS.en as Record<string, string>)[k]).toBe(en)
    expect((STRINGS.hu as Record<string, string>)[k]).toBe(hu)
  })
  it('more rows and their sheets share a title', () => {
    for (const l of ['en', 'hu'] as const) {
      const S = STRINGS[l]
      expect(S['more.link']).toBe(S['link.title'])
      expect(S['more.day']).toBe(S['day.title'])
      expect(S['more.offline']).toBe(S['offline.title'])
    }
  })
})

describe('one word for a recorded run in Hungarian', () => {
    it('is "felvett", in every text and in the help', () => {
        const all = Object.values(STRINGS.hu).join('\n') + readProjectFile('src/components/InfoSheet.tsx')
        expect(all).not.toMatch(/rögzített/i)
    })
    it('keeps a number and its ending on one line', () => {
        expect(Object.values(STRINGS.hu).filter(t => /%-/.test(t))).toEqual([])
    })
})
