"""Something to call the ski areas that have no name on OpenStreetMap: about one in five, most of them a single lift.

The lift's own name where the area has just one that says something ("Skilift Halblech"), otherwise the nearest town, which
the app and the pages word as a place near it. Both only fill an empty `name`: a name from anywhere else, put into
areas.json before this runs, wins.
"""
from __future__ import annotations

import re

# What a lift is, in the languages of the map, and who made it: a name of nothing else names no place.
KINDS = re.compile(r'''(?ix) ^(?:
    (?:ski|schi|schlepp|teller|bügel|seil|sessel|anker|übungs|kinder|baby|bébé|trainings|schlitten|rodel|zauber|dorf|haupt|alpin|bygel|knapp|ankar|barn|sitt|rep|mini)*
    (?:lifte?n?s?|lyft|heis|trekk|teppich|bahn)
    | (?:förder|lauf)band | ski | schi | alpin | gro(?:ß|ss)er? | kleiner? | stora | lilla | nedre | övre | norra | södra
    | télé(?:ski|siège|corde) | tapis | roulant | fil | neige | école | tappeto | tappetino | sciovia | seggiovia | funivia | campo | scuola | ex | baby
    | lyžařsk[ýá] | vlek | vleky | lanov[áý] | dráha | lanovka | dětský | wyciąg | narciarski | orczykowy | talerzykowy | z | niskim | prowadzeniem | liny
    | vučnica | vlečnica | sedežnica | žičnica | sípálya | sífelvonó | felvonó | tányéros | csákányos | hiihtohissi | hissi | skitrekk | skíðalyfta
    | бугель | бугельный | бугельний | подъёмник | подъемник | підйомник | крісельний | однокрісельний | кресельный | мультиліфт | мультилифт | бебіліфт | бебилифт | лифт | ліфт | влек
    | platter | drag | t-?bar | j-?bar | rope | tow | magic | carpet | conveyor | chair | chairlift | travelator | handle | poma
    | tatrapoma | transporta | doppelmayr | leitner | poma | borer | bühler | wiegand
    | [a-z] | [ivx]+ | [a-z]*\d+[a-z]*
)$''')
LATIN = re.compile(r'[A-Za-z\u00c0-\u024f]')
NUMBER = re.compile(r'\s+(?:(?:nr\.?|lift)\s*)?(?:\d+|[ivx]+)$', re.I)


def _says_something(name: str) -> bool:
    return any(len(w) > 2 and not KINDS.match(w) for w in re.findall(r"[^\W_][\w'’.-]*", name))


def lift_name(names: list[str | None]) -> str | None:
    """The name that an area's lifts give it; None where they give none or several."""
    found = set()
    for name in names:
        # "(not working)" is no part of it, "Hinterreitlift I" and "II" are one place, and of two languages the first will do
        plain = NUMBER.sub('', re.sub(r'\s*\([^)]*\)', '', name or '').split(',')[0].strip()).strip()
        if plain and _says_something(plain):
            found.add(plain)
    return found.pop() if len(found) == 1 else None


def fill_names(areas: list[dict], lifts: list[dict]) -> int:
    """Gives each area without a name `unnamed` and, from its lifts (as tools.europe writes them), a name; else `near`,
    the nearest of its `towns` (tools/towns.py). Returns how many now have something to be called."""
    of: dict[str, list] = {}
    for lift in lifts:
        for aid in lift.get('areas') or []:
            of.setdefault(aid, []).append(lift.get('name'))
    n = 0
    for a in areas:
        if (a.get('name') or '').strip():
            continue
        a['unnamed'] = True
        a['name'] = lift_name(of.get(a['id'], []))
        if not a['name'] and a.get('towns'):
            names = a['towns'][0][1:]  # the local name, where it can be read here
            a['near'] = next((n for n in names if LATIN.match(n)), names[0])
        n += bool(a['name'] or a.get('near'))
    return n
