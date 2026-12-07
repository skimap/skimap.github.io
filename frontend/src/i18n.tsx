// Hungarian / English UI strings. Hungarian is the default for Hungarian browsers, English for
// everyone else; the choice is remembered. Add a key to both languages.
import {createContext, ReactNode, useContext, useEffect, useState} from 'react'

export type Lang = 'hu' | 'en';

export const STRINGS = {
    hu: {
        'layer.piste': 'Meredekség',
        'layer.heat': 'Hőtérkép',
        'group.blue': 'Kék (könnyű)',
        'group.red': 'Piros (közepes)',
        'group.black': 'Fekete (nehéz)',
        'lift': 'Felvonó / emelkedő',
        'heat.title': 'Merre síelnek a legtöbben',
        'heat.rare': 'Ritkán',
        'heat.often': 'Gyakran',
        'legend.show': 'Jelmagyarázat',
        'legend.hide': 'Jelmagyarázat elrejtése',
        'legend.piste': 'Meredekség a lejtő mentén',
        'search': 'Síterep keresése...',
        'locate': 'Saját helyzetem',
        'about': 'A Sítérképről',
        'share': 'Link másolása erre a nézetre',
        'share.done': 'Link másolva',
        'lang.switch': 'English',
        'loading': 'Sítérkép betöltése...',
        'error': 'Nem sikerült betölteni a térképadatokat.',
        'tiles.error': 'A térkép most nem érhető el. Ellenőrizd az internetkapcsolatot.',
        'tiles.retry': 'Újrapróbálom',
        'sheet.title': 'Lesiklás',
        'sheet.date': 'Dátum',
        'sheet.length': 'Hossz',
        'sheet.drop': 'Szintkülönbség',
        'sheet.avg': 'Átlagos',
        'sheet.max': 'Legmeredekebb',
        'sheet.loading': 'Adatok betöltése...',
        'sheet.error': 'Nem sikerült betölteni a lesiklás adatait.',
        'sheet.close': 'Bezárás',
        'locate.denied': 'A helymeghatározás nincs engedélyezve. A böngésző beállításaiban kapcsolhatod be.',
        'locate.unavailable': 'A helyzeted most nem határozható meg.',
        'locate.timeout': 'A helymeghatározás túl sokáig tartott. Próbáld újra.',
        'locate.compass': 'Iránytű nélkül csak a helyzetedet mutatjuk.',
        'seg.of': '{k}. szakasz / {n}',
        'seg.long': '{len} hosszú',
        'seg.avg': 'Átlagos',
        'seg.max': 'Legmeredekebb',
        'seg.signed': 'Jelölt',
        'seg.measured': 'Mért',
        'seg.within': 'A jelölt besoroláson belül',
        'seg.steeper': 'Meredekebb a jelöltnél',
        'seg.steeper2': 'Két fokozattal meredekebb a jelöltnél',
        'seg.offPiste': 'Nem jelölt pályán',
        'seg.ungraded': 'Nincs jelölt besorolás',
        'seg.tilt': '{pct}%-kal {side} dől',
        'seg.right': 'jobbra',
        'seg.left': 'balra',
        'seg.level': 'Keresztben vízszintes',
        'seg.drop': 'Lefelé nézve a {side} széle kb. {m} méterrel mélyebben van, mint a {other}.',
        'seg.rightEdge': 'jobb',
        'seg.leftEdge': 'bal',
        'seg.passes': '{n} telefonos lesiklásból',
        'seg.rough': 'Durva becslés: kevés lesiklás',
        'seg.title': 'Szakasz',
        'legend.contours': 'Szintvonal 5 méterenként',
        'legend.thin': 'Csak 1–2 lesiklás',
        'legend.tapSegment': 'Koppints egy szakaszra a részletekért',
    },
    en: {
        'layer.piste': 'Steepness',
        'layer.heat': 'Heat map',
        'group.blue': 'Blue (easy)',
        'group.red': 'Red (intermediate)',
        'group.black': 'Black (difficult)',
        'lift': 'Lift / climb',
        'heat.title': 'Where people ski most',
        'heat.rare': 'Rarely',
        'heat.often': 'Often',
        'legend.show': 'Legend',
        'legend.hide': 'Hide legend',
        'legend.piste': 'Steepness down the slope',
        'search': 'Search ski areas...',
        'locate': 'Show my location',
        'about': 'About Skimap',
        'share': 'Copy a link to this view',
        'share.done': 'Link copied',
        'lang.switch': 'Magyar',
        'loading': 'Loading the ski map...',
        'error': 'Could not load the map data.',
        'tiles.error': 'The map is unavailable right now. Check your connection.',
        'tiles.retry': 'Try again',
        'sheet.title': 'Descent',
        'sheet.date': 'Date',
        'sheet.length': 'Length',
        'sheet.drop': 'Drop',
        'sheet.avg': 'Average',
        'sheet.max': 'Steepest',
        'sheet.loading': 'Loading the numbers...',
        'sheet.error': 'Could not load this descent\'s numbers.',
        'sheet.close': 'Close',
        'locate.denied': 'Location is turned off for this site. You can allow it in the browser settings.',
        'locate.unavailable': 'Your position is not available right now.',
        'locate.timeout': 'Finding your position took too long. Try again.',
        'locate.compass': 'No compass: showing your position only.',
        'seg.of': 'Segment {k} of {n}',
        'seg.long': '{len} long',
        'seg.avg': 'Average',
        'seg.max': 'Steepest',
        'seg.signed': 'Signed',
        'seg.measured': 'Measured',
        'seg.within': 'Within its grade',
        'seg.steeper': 'Steeper than signed',
        'seg.steeper2': 'Steeper than signed by 2 grades',
        'seg.offPiste': 'Not on a marked piste',
        'seg.ungraded': 'No grade signed',
        'seg.tilt': 'Tilts {pct}% to the {side}',
        'seg.right': 'right',
        'seg.left': 'left',
        'seg.level': 'Level across',
        'seg.drop': 'Looking downhill, the {side} edge sits about {m} m lower than the {other}.',
        'seg.rightEdge': 'right',
        'seg.leftEdge': 'left',
        'seg.passes': 'Built from {n} phone passes',
        'seg.rough': 'Rough: few passes',
        'seg.title': 'Segment',
        'legend.contours': 'Height every 5 m',
        'legend.thin': 'Only 1–2 passes',
        'legend.tapSegment': 'Tap a segment for its numbers',
    },
} as const;

/** Fills {name} placeholders; an unknown one stays as written. */
export function format(template: string, vars: Record<string, string | number>): string {
    return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

export type StringKey = keyof typeof STRINGS.hu;

const STORAGE_KEY = 'skimap.lang';

function initialLang(): Lang {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'hu' || saved === 'en') return saved;
    } catch { /* private mode */ }
    return (navigator.language || 'hu').toLowerCase().startsWith('hu') ? 'hu' : 'en';
}

interface LangState {
    lang: Lang;
    setLang: (l: Lang) => void;
    t: (key: StringKey) => string;
}

const LangContext = createContext<LangState>({lang: 'hu', setLang: () => {}, t: k => STRINGS.hu[k]});

export function LangProvider({children}: { children: ReactNode }) {
    const [lang, setLangState] = useState<Lang>(initialLang);
    useEffect(() => { document.documentElement.lang = lang; }, [lang]);
    const setLang = (l: Lang) => {
        setLangState(l);
        try { localStorage.setItem(STORAGE_KEY, l); } catch { /* private mode */ }
    };
    return <LangContext.Provider value={{lang, setLang, t: k => STRINGS[lang][k]}}>{children}</LangContext.Provider>;
}

export const useLang = () => useContext(LangContext);
