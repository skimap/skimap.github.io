# Adding a ski day from a phone: design

Approved by the owner on 26 December 2026. Two pull requests: the app alone first, then the iPhone shortcut with a server update.

**Why.** The map grows from recordings. Adding one meant saving a GPX file, opening the map and finding the file again, and people with a Garmin watch or Slopes did not know where the file comes from.

**What a person sees**
- *Android, the map installed:* Share or Export in the ski app, then siterkep. The usual preview opens; nothing is sent before Add. Several files at once open as the usual list.
- *Everybody:* FIT files and ZIP files with recordings in them can be picked too, and the help names Slopes and Garmin Connect.
- *iPhone:* the same from a shortcut that is installed once. The day goes straight in, and a message says what was added.

**Approaches**
- *Android:* the web app's own share target (chosen). The alternative, a small Android app, would be one more thing to publish.
- *FIT:* turned into GPX on the phone (chosen). The server's reader, its limits and the twin cleaning stay as they are, and nothing about the watch or its owner leaves the phone. Reading FIT on the server would open a second format to files from strangers.
- *iPhone:* web apps cannot be in the Share menu (WebKit bug 194593). A shortcut that only opens the map gains nothing: it cannot hand a file to a web page. So the shortcut sends the file itself, with a key in place of the sign-in, which the installed app does not share with Safari or Shortcuts. A native app was left out for the same reason as on Android.

**The key: what it must stand up to**

| If somebody else gets the key | |
|---|---|
| Sees, changes or deletes days, or signs in | Cannot: the key is not a session. It is known to one address, which takes a recording and answers one sentence |
| Fills the map with false days | At most the person's 100 a day, within the limit for each address. An owner's key has the same limit, though an owner has none when signed in. Anybody can open an account and add days without a key, so a stolen key gives no new way to harm the map |
| Uses up the person's own daily limit | Can, until the key is switched off or the next day: the owner wanted one limit for both ways |
| Sends a harmful file | The same reader as for every upload: 5 MB, no DOCTYPE, bounded memory, GPX only |
| Tries keys until one works | 256 random bits, and wrong keys are limited for each address |
| Copies the database | It holds a hash of the key, not the key |
| Finds it in a log or an address | It goes in a header, never in an address; the server writes no access log |
| Goes on for years | It ends a year after its last use, when it is switched off, when a new one is made, with "sign out my other devices", when a passkey is removed, and with the account |

What stays: until it is switched off, somebody with the key can add up to 100 false days a day in the person's name. Account shows when the key was last used, and the days are in the person's own list, where they can be deleted.

**Not in it.** FIT and ZIP through the shortcut, a preview on the iPhone, the Garmin and Strava services themselves.
