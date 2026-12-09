# Group meet-up: design (Project 2, part B)

Project 2 of the "groups and solo" work. Part A, the UI polish, has its own short spec. The owner asked me to carry on with all remaining projects without waiting, so every choice here is **my call**. They are collected under "Calls to check".

## Intent

Friends already see each other's dots (the live group) and a solo skier can follow a route (project 1). What is still missing is getting back together. Someone has to say "meet at the Gipfelbahn top", everyone has to find their own way there, and the one who set it wants to know when everyone will arrive. Today that happens over the phone, with gloves off, in the cold.

Success: in the group, one person drops a pin and taps **Meet here**. Everyone's map shows the meeting point. Each person sees "Route me there", which plans from their own dot and starts following. The member list shows each person's time to the meeting point ("Anna · 6 min", "Bence · there ✓"), so the group knows who it is waiting for.

## Goals, non-goals, anti-goals

- **Goals:**
  - One shared meeting point per group. Anyone in the group can set it, move it or clear it.
  - Each member gets "Route me there" from their own position, using the existing router and follow bar.
  - Each member's estimated time to the meeting point, worked out on their own phone and shared with the group.
  - Sending a planned route to the group. That means its destination becomes the meeting point, with the planner's mode (fastest, blue, red) and no-lifts setting suggested to everyone.
- **Non-goals:**
  - Chat.
  - Several meeting points at once.
  - Push notifications with the app closed.
  - Routing on the server.
  - Sending someone the exact same route from your start. Routes differ by start point, so the destination and the mode are what get shared.
- **Anti-goals:**
  - A meeting point that silently moves under someone who is already following a route to it, with no sign.
  - ETAs that are wildly wrong, such as a person on another mountain shown as "3 min".
  - Any extra battery or data cost for a group that has no meeting point.
  - Breaking the group, or the map, when the server is an older version.

## Constraints

- **Server.** The live server is a Python stdlib program on the owner's VM (docs/setup-live.md). It keeps everything in memory, behind Caddy. The owner must copy the new `server.py` to the VM and restart the service. Until then the app must behave exactly as today. That is why the feature appears only when a response carries the `meet` key.
- **Polling.** It stays at 15 s. A meeting point reaches others within one poll.
- **Routing.** The router runs on the phone (frontend/src/route, about 12 ms per route). Each member works out their own ETA, at most once per post.
- **Phones first.** 375–390 px, gloves and glare.

## Approaches

1. **Meeting point as group state on the server, ETAs worked out by each client** *(chosen)*. This adds a small group field and one number per member. It keeps the router and the network data on the phones, where they already are.
2. **The server works out ETAs.** That would mean shipping the routes data and a router to the VM. It is heavy, and the VM has no network data. Rejected.
3. **Share the meeting point only as a chat link** (project 4's pin links). It needs no server change, but there are no live ETAs and no single shared point: people would open different links. Rejected as the main path. The pin link still works for people outside the group.

## Design

### Server (`live/server.py`)

- A group gains `meet`. It is either null or holds:
  - `lat`, `lon`;
  - `label`: 0–40 characters, plain text, trimmed;
  - `mode`: `"fastest"`, `"blue"` or `"red"` (the router's `Mode`); the default is `"fastest"`;
  - `noLifts`: a boolean, default false;
  - `by`: the setter's member id;
  - `set`: the server time it was set.
- `POST /g/<id>` accepts an optional `eta` (an integer number of seconds from 0 to 86 400, or null) and stores it on the member. Each member in the response gains `eta`. A member whose position is dropped (10 min TTL) also loses `eta`. The response gains `"meet": {...} | null`, with the meet's `age` in seconds instead of `set`.
- `PUT /g/<id>/meet` takes `{member, lat, lon, label, mode, noLifts}`.
  - The member must already be in the group, otherwise 403.
  - It shares the 1-per-5 s rate limit with posts.
  - It returns the same body as a post.
- `DELETE /g/<id>/meet?member=<id>` clears the meeting point. Only a member of the group may do it; it returns 204.
- **Expiry.** A meeting point expires 3 h after it was set, or when the group expires.
- **Validation and limits.** Bodies stay up to 1 KB. Coordinates are checked as before.
- **Old clients.** They ignore the new keys.

### Client data (`live/client.ts`, `live/session.ts`)

- `Member` gains `eta: number | null`. A new type `Meet` is `{lat, lon, label, mode, noLifts, by, age}`. The post result carries `meet: Meet | null | undefined`, where undefined means the server is too old and the feature stays hidden.
- New calls: `setMeet(group, member, meet)` and `clearMeet(group, member)`.
- Each post sends `eta` as the latest ETA. It is null when there is no meeting point, or no route from here.
- The session holds `meet` and exposes it to the UI, along with `supportsMeet` (the last response carried the `meet` key).

### ETA

- **When.** Only while a meeting point exists and the member is sharing with a fix no older than 60 s. It is worked out before each post, so at most every 15 s.
- **How.** The existing router plans from the latest fix to the meeting point, with the meet's `mode` and `noLifts`. ETA = the route time in seconds. If there is no route from here, or the start snaps more than 300 m from the fix, the ETA is null and others see the straight-line distance instead.
- **Arrival.** A member within 50 m (straight line) of the meeting point posts `eta = 0`. Others see "there ✓".
- **A member who is following a route to the meeting point.** The ETA is the follow bar's time left, so the two numbers agree.

### UI

- **Setting the point.**
  - A pin card shows **Meet here** while sharing with a server that supports it. It opens a small confirmation with a label field (prefilled with the pin's name, or empty) and Set.
  - The route sheet, with a route planned and sharing on, shows **Send to group**. It sets the meeting point to the route's destination with the planner's mode.
  - Setting replaces any earlier point.
- **On the map.** A distinct flag marker shows the meeting point, with its label, drawn above group dots. Tapping it opens the group sheet's meet card.
- **Group sheet.**
  - A meet card at the top shows:
    - the label, the setter's name and "5 min ago";
    - **Route me there**: route sheet with From = My location, To = the meeting point and mode = the meet's mode, then Go;
    - **Clear**.
  - The member list adds each person's ETA ("6 min", "there ✓", or "1.2 km away" when there is no route) and sorts by ETA, latest first. The card header reads "Everyone there in ~9 min", the largest known ETA, while anyone is still on the way.
- **Chip.** While a meeting point exists, the group chip reads "Meet · 9 min" instead of "Sharing with 4".
- **When someone else sets or moves the point.** A one-line banner under the top bar reads "‹Name› set a meeting point: ‹label›", with **Route me there** and ✕. It shows once per change. If you are following a route to the old point, the banner says "Meeting point moved", and Route me there replans. Following is never silently re-aimed.
- **Clearing.** The marker and card go. A follow in progress continues to the old point until stopped.

### Copy (hu / en)

| key | hu | en |
|---|---|---|
| `meet.here` | Találkozó itt | Meet here |
| `meet.send` | Küldés a csoportnak | Send to group |
| `meet.label` | Hol? (pl. Gipfelbahn teteje) | Where? (e.g. Gipfelbahn top) |
| `meet.set` | Beállítás | Set |
| `meet.routeMe` | Útvonal oda | Route me there |
| `meet.clear` | Törlés | Clear |
| `meet.setBy` | {name} állította be · {ago} | Set by {name} · {ago} |
| `meet.banner` | {name} találkozót jelölt ki: {label} | {name} set a meeting point: {label} |
| `meet.moved` | A találkozó helye változott | Meeting point moved |
| `meet.everyone` | Mindenki ott lesz kb. {min} perc múlva | Everyone there in ~{min} min |
| `meet.there` | ott van ✓ | there ✓ |
| `meet.away` | {km} km-re | {km} km away |
| `meet.chip` | Találkozó · {min} perc | Meet · {min} min |
| `meet.untitled` | Találkozó | Meeting point |

### Docs

docs/setup-live.md gains an "Updating the server" section: copy `server.py`, then `sudo systemctl restart skimap-live`, then check `/health`.

## Testing

- **Server.** Unit tests for:
  - set, replace and clear of the meeting point;
  - 403 for a non-member;
  - label length and mode validation;
  - `eta` validation and its round trip;
  - `eta` dropped with the position;
  - meet expiry at 3 h (injected clock);
  - the shared rate limit;
  - an old-style post without `eta` still working.
- **Client.** Tests for:
  - setMeet and clearMeet error mapping;
  - session handling of `meet`, `supportsMeet` and ETA posting;
  - the ETA function as a pure unit: route, null, the 50 m arrival, using the follow time;
  - the banner logic, shown once per change, and the "moved" case while following;
  - member sorting and the "everyone" header.
- **End-to-end.** The existing two-phone group smoke is extended:
  - A sets a meeting point from a pin.
  - B sees the marker and the banner, taps Route me there, and the follow bar appears.
  - A's member list shows B's ETA in minutes.
  - Moving B to the point shows "there ✓".

## Calls to check (mine)

1. One meeting point per group; anyone can set, move or clear it.
2. "Send a route" shares the destination and mode, not the exact path.
3. ETAs are worked out on each phone and shared through the server. There is no server routing.
4. The meeting point expires after 3 h.
5. Hungarian and English copy as in the table.
6. The feature hides itself until the VM runs the new server, so the owner has to update the server once.
7. Following is never re-aimed automatically when the point moves; the banner offers it.
