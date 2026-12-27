# Daily limits in Account

Approved by the owner on 27 December 2026.

## What and why

People met a daily limit only when it stopped them. Account now shows today's limits as bars, with how much is used and when they start again.

## Rules

- Two groups: the account's own limits (ski days added, reports, name suggestions) and those of the network, which everybody on the same internet connection shares (ski days added, name suggestions). The network group shows a total, never who.
- A bar is blue, orange from 80 % and red at the limit.
- The numbers and the limits both come from the server, from the counts that refuse. The app holds no limit of its own.
- Days added in the app, from the Share menu and with the iPhone shortcut are one count. A file that fails counts too.
- Owners and editors see "No limit" for ski days and name suggestions, and a bar for the iPhone shortcut, which has the person's limit for them as well.
- The limits go on starting again at midnight in UTC (the owner's decision); the app shows that in the phone's own time.
- With a server from before this, the section is not there.

## Parts

- `limits_of` in `day/store.py`, `GET /day/limits`.
- `frontend/src/components/Limits.tsx`, in the phone's Account sheet and the laptop's Account window.

## Approaches

- **An address of its own: chosen.** Like the speeds and the shortcut's key, the section loads by itself and is left out when the server does not know it.
- In `/day/me`: one request fewer, but every reader of the account would get it, the studio too.
- Limits written in the app, only the counts from the server: the two could come to disagree.

## Not in it

The limit on reports that take a track off the map at once (a later report still reaches the owner, so nobody is stopped), and the limits against floods of requests.
