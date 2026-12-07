# Live group dots: design

Project 5 of the agreed order. The user was unavailable and asked me to carry on, so every choice below is **my call**; they are collected under "Calls to check" at the end.

## Intent

Friends skiing together want to see each other on the map without phoning. That use was named in the 2026-12-06 notes: meeting up, communicating better. Project 4 shares pins and arrival times as chat links, with no server (option A). This project is option B: live positions of a small group, served from the user's free Oracle Cloud VM.

Success means this: one person taps **Group → Start a group** and shares the invite link in the chat. Friends open it and tap **Join**. Everyone then sees everyone else's dot with a name and "2 min ago", updated about every 15 seconds while the app is open.

## Goals, non-goals, anti-goals

- **Goals:**
  - Live dots for groups of up to 30 people.
  - A group is joined through a link sent in the existing chat.
  - It works on any phone browser, with no account.
  - The server is small enough to run unattended on the free VM.
- **Non-goals:**
  - Chat and messaging.
  - History and trails.
  - Accounts.
  - Native apps.
  - Background tracking with the screen off.
- **Anti-goals:**
  - Keeping positions after people stop sharing.
  - Exposing where someone is to anyone outside the group.
  - Silently sharing without a visible indicator.
  - Breaking the map when the server is down.
  - The feature appearing before the server exists.

## Constraints

- Web app only. A browser pauses scripts when the screen locks, so **sharing pauses when the screen is off or the app is in the background**. The UI says so plainly.
- The site is HTTPS (GitHub Pages), so the API must be HTTPS. It is served from a subdomain such as `live.siterkep.hu`, pointed at the VM.
- The free VM is small (1 GB AMD micro or an Ampere shape). It needs no database, few dependencies and a low memory footprint.
- I cannot reach the VM from here. I build and test the server locally and write install steps for the user.
- The feature appears only when the build knows the server URL (`VITE_LIVE_URL`). Until the user deploys the server and sets that variable, nothing changes for visitors.

## Approaches considered

1. **WebSocket server (Node or Python with a websocket library).** Instant updates. But it needs a dependency, long-lived connections through flaky mountain mobile data, and reconnect logic.
2. **Plain HTTPS polling against a stdlib Python server (chosen).** Each client POSTs its position and gets the group back in the same response, every 15 s. This works over any network, survives drops with no reconnect state, and needs nothing beyond the Python standard library. Fifteen-second freshness is plenty for skiers.
3. **A hosted realtime service (Firebase, Supabase).** No VM work, but it means a third-party account, keys and its terms. The user offered their own VM, and that rules this out.

## The server (`live/server.py`)

- **Runtime:** Python 3 standard library only. `http.server.ThreadingHTTPServer` listens on `127.0.0.1:8787`, behind Caddy, which terminates TLS with automatic Let's Encrypt.
- **State:** in memory only. A process restart forgets every group. For one group lifetime (12 h) after the server starts, a post to an unknown but well-formed group id recreates that group and carries on, so clients re-posting within 15 s restore it. The recreation counts against the posting IP's creation limit and the 5 000-group cap.
- **Group:**
  - Its id is 16 random bytes, base64url (22 characters), created by the server.
  - It holds `{members: {member_id: {name, lat, lon, acc, t}}, created, touched}`.
- **Member:**
  - Its id is 16 random bytes, base64url, made by the client and kept in `localStorage`.
  - Name: 1–24 characters, plain text, trimmed.
- **Endpoints** (JSON, CORS allowed for the configured origins):
  - `POST /g` → `{"group": id}`: creates a group.
  - `POST /g/<id>` with `{member, name, lat, lon, acc}` → `{"members": [{id, name, lat, lon, acc, age}], "now": t}`. `lat`, `lon` and `acc` may be null for "joined but no position yet". The caller's own entry is included. `age` is in seconds.
  - `DELETE /g/<id>/<member>`: leave; the position is forgotten at once.
  - `GET /health` → `ok`.
- **Expiry:**
  - A member's position is dropped 10 min after its last post.
  - A group is dropped 12 h after its last post.
  - A sweep runs every 60 s.
- **Limits:**
  - Bodies up to 1 KB.
  - 30 members per group.
  - 5 000 groups.
  - Group creation: 10 per IP per hour.
  - Posts: 1 per member per 5 s; faster ones get 429 with `Retry-After`.
  - Coordinates are validated as finite numbers in range.
  - An unknown group gives 404, so a client can say "This group has ended". The one exception is the first 12 h after the server starts, when it is recreated (see State), because it may be a group from before a restart.
- **Privacy:**
  - Nothing is written to disk.
  - Access logs are off; Caddy is configured with no access log.
  - The group id is the only key, and is unguessable.
- **Config** (environment variables): `LIVE_ORIGINS`, comma-separated (default `https://siterkep.hu,https://www.siterkep.hu`); `LIVE_PORT` (default 8787).
- **Tests:** unittest/pytest against the handler, run in-process on an ephemeral port.

## Deployment files (`live/deploy/`)

- **`skimap-live.service`:** a systemd unit. It runs the server as user `skimap`, restarts always, and uses `ProtectSystem=strict`, `NoNewPrivileges` and `MemoryMax=128M`.
- **`Caddyfile`:** `live.siterkep.hu { reverse_proxy 127.0.0.1:8787 }`, with logging off.
- **`docs/setup-live.md`**, step by step for the user:
  1. Add a DNS A record.
  2. Open ports 80 and 443 in the Oracle security list and in the VM's iptables. Oracle's Ubuntu images block them by default.
  3. Install Caddy.
  4. Copy the server.
  5. Enable the service.
  6. Check `/health`.
  7. Set the GitHub repository variable `LIVE_URL`.
  8. Redeploy.
- **`deploy.yml`:** passes `VITE_LIVE_URL: ${{ vars.LIVE_URL }}` to the frontend build. The variable is empty until the user sets it, and an empty value hides the feature.

## The frontend

- **`live/client.ts`:**
  - Functions: `createGroup()`, `post(group, me)`, `leave(group, member)`.
  - All use `fetch` with an 8 s timeout and map errors to `'offline' | 'ended' | 'busy'`.
  - The `LIVE_URL` constant is read from `import.meta.env.VITE_LIVE_URL`, with trailing slashes trimmed; an empty value means disabled.
- **`live/session.ts`:**
  - A small state machine: idle → sharing (group, name) → idle. It persists to `localStorage` (`skimap-live`), so a reload resumes sharing in the same group.
  - While sharing and the page is visible, `navigator.geolocation.watchPosition` feeds the latest fix. A post goes out every 15 s, or at once on the first fix and when the page becomes visible.
  - It pauses while hidden, with no posts.
  - On "ended" (404), it stops and says so.
- **Invite link:**
  - `?group=<id>` before the view hash, parsed with the project 4 share links.
  - Opening it shows a **Join** card with a name field, remembered from last time. Nothing is shared until the person taps Join.
  - The query is cleared afterwards, as for pins.
- **Group button and sheet:**
  - The button sits in the top bar's button row and appears only when `LIVE_URL` is set.
  - Not sharing, the sheet offers "Start a group" (name field) and an explanation.
  - Sharing, it shows:
    - "Invite friends", using the existing `shareLink`;
    - the member list, with name, "2 min ago" and distance from me, where tapping a member flies to them;
    - "Stop sharing".
  - It always explains that sharing pauses when the screen is off.
- **Indicator:** while sharing, a small chip ("Sharing with 4") sits next to the offline chip. Tapping it opens the sheet.
- **Map:**
  - Each member is a dot in a colour derived from their id, with their name label.
  - The dot fades past 2 min and gets a "?" past 5 min.
  - Your own dot is not drawn; the existing location dot shows you.
- **Offline or server down:** the chip shows "Group offline" and posting keeps retrying every 15 s. The map is unaffected.

## Testing

- **Server:** unit tests for create, post and members, the round trip, validation (bad coordinates, oversized body, long name), limits (30 members, rate limit gives 429), expiry (with an injected clock), leave, 404 for an unknown group, CORS headers for an allowed origin and none for others.
- **Client:** unit tests for `client.ts` with a stubbed `fetch` (error mapping), the session state machine (a fake clock, visibility, persistence), the invite-link parse, and sheet rendering (pure body, HTML-escaped names).
- **End-to-end:** the e2e script starts the real server locally and builds the frontend with `VITE_LIVE_URL` pointing at it. Two browser contexts at phone size, with geolocation set to two Kaprun points, create a group, join by link, and each sees the other's dot and name.

## Calls to check (mine, made while the user was away)

1. Polling every 15 s instead of WebSockets.
2. Python stdlib server behind Caddy on `live.siterkep.hu`.
3. In-memory only: positions vanish after 10 min, groups after 12 h, and everything on restart.
4. The group link is the only key: anyone with the link can join and see the group. There are no accounts or admins.
5. Sharing only while the app is open and visible, said plainly in the UI.
6. The feature stays hidden until the repository variable `LIVE_URL` is set.
7. A maximum of 30 people per group.
