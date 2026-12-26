"""What the iPhone shortcut shows after it sent a recording: one sentence or two, in the phone's language.

These texts are here and not in the app's i18n.tsx because the app is not there to say them.
"""
SAID = {
    "hu": {
        "added": "{place}{n} lesiklás hozzáadva. A ma esti frissítés után kerül a térképre. Ha valami nem jó, a siterkep "
                 "alkalmazásban, a Síelős napjaim között törölheted.",
        "bad_key": "Ez a kulcs nem érvényes. A siterkep Fiók oldalán készíts újat, és tedd a parancsba.",
        "upload_limit": "Mára elérted a napi korlátot. Próbáld újra holnap, vagy add hozzá a napot a siterkep alkalmazásban.",
        "too_many_requests": "Túl sok próbálkozás. Próbáld újra később.",
        "duplicate": "Ez a síelős nap már fent van.",
        "no_skiing": "Ebben a fájlban nem találtunk síelést.",
        "too_large": "Ez a fájl 5 MB-nál nagyobb. Egyetlen síelős napot ossz meg.",
        "too_long": "Ez a nyomvonal hosszabb egy napnál. Egyetlen síelős napot ossz meg.",
        "bad_point": "Ebből a fájlból hiányoznak a magasságok. Exportáld a napot magassággal együtt.",
        "busy": "Most sokan töltenek fel. Próbáld újra egy perc múlva.",
        "full": "Most nem tudunk több napot fogadni. Próbáld újra később.",
        "server_error": "A szerver hibázott, ezért nem került fel semmi. Próbáld újra egy perc múlva.",
        "": "Ezt nem tudjuk GPX-ként olvasni, ezért nem került fel semmi. FIT- vagy ZIP-fájlt a siterkep alkalmazásban adhatsz hozzá.",
    },
    "en": {
        "added": "{place}{n} added. It joins the map after tonight's update. If something is wrong, delete it in the siterkep "
                 "app, under Your ski days.",
        "bad_key": "This key is not valid. Make a new one on siterkep's Account page and put it in the shortcut.",
        "upload_limit": "You've reached today's limit. Try again tomorrow, or add the day in the siterkep app.",
        "too_many_requests": "Too many tries. Try again later.",
        "duplicate": "This ski day has already been added.",
        "no_skiing": "We found no skiing in this file.",
        "too_large": "This file is over 5 MB. Share a single ski day.",
        "too_long": "This track runs longer than a day. Share a single ski day.",
        "bad_point": "The heights are missing from this file. Export the day with elevation.",
        "busy": "Many people are uploading right now. Try again in a minute.",
        "full": "We can't take more days right now. Try again later.",
        "server_error": "The server had a problem, so nothing was added. Try again in a minute.",
        "": "We can't read this as GPX, so nothing was added. You can add a FIT or ZIP file in the siterkep app.",
    },
}
SAME = {"too_many_points": "too_large", "too_many_segments": "too_long", "too_many_parts": "too_long"}


def language(accept):
    """The first language of an Accept-Language header, as far as we speak it."""
    return "hu" if (accept or "").strip().lower().startswith("hu") else "en"


def said_not(code, lang):
    """Why nothing was added. Every reason without a sentence of its own is a file that could not be read."""
    return SAID[lang].get(SAME.get(code, code)) or SAID[lang][""]


def said_added(n, resort, date, lang):
    if lang == "hu":
        day = date.replace("-", ". ") + "." if date else None
    else:
        day = date
        n = f"{n} descent" + ("" if n == 1 else "s")
    place = ", ".join(p for p in (resort, day) if p)
    return SAID[lang]["added"].format(place=place + ": " if place else "", n=n)
