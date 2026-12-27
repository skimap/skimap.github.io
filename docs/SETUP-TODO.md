# What only the owner can do

One line each; how to do it is behind the link. Write the date into the last column when it is done.

| What | Where | How | Done on |
|---|---|---|---|
| Both servers run the newest version | VM | [operations.md](operations.md), "Update both servers" | 2026-12-26 |
| Our own weather server runs and is switched on | VM | [setup-weather.md](setup-weather.md) | 2026-12-27 |
| The free weather service is switched off, before the site earns any money | VM and GitHub | [setup-weather.md](setup-weather.md), "Before the site earns any money" | |
| The unit files are the new ones | VM | the update script prints the command when they differ | |
| Port 80 writes no access log | VM | [setup-live.md](setup-live.md), "One line by hand after certbot" | |
| `/etc/skimap-day.env` and `vapid.pem` are in the password manager | VM | [setup-backups.md](setup-backups.md), "What the backup does not hold" | 2026-12-27 |
| Last night's backup is on the homeserver | homeserver | `ls -l /srv/skimap-backups/latest` | 2026-12-26 |
| A restore was tried | homeserver | [operations.md](operations.md), "Try it once without risk" | |
| A missing backup sends an email | homeserver | [setup-backups.md](setup-backups.md), "Be told when a night has no good copy" | |
| The Backup row in Account shows last night's copy | VM and homeserver | [setup-backups.md](setup-backups.md), step 4 | 2026-12-26 |
| An outside service watches both servers | any free monitor | [operations.md](operations.md), "Who tells you when something stops" | 2026-12-27 |
| The stored days are cleaned with the newest rules | VM | [setup-day.md](setup-day.md), "Re-cleaning the stored days", after each change of `day/clean.py` | 2026-12-27 |
| `main` takes a change only after the checks | GitHub, Settings, Branches | a rule for `main`: pull request required; required checks *App*, *Servers and tools*, *Renderer* | |
| "Back to the previous map" was tried once | GitHub, Actions | [setup-r2.md](setup-r2.md) | |
| The site sends security headers | Cloudflare, Rules | [setup-r2.md](setup-r2.md), "Headers" | 2026-12-27 |
| The iPhone shortcut is made and its link is in `SHORTCUT_URL` | an iPhone or a Mac, then GitHub | [setup-day.md](setup-day.md), step 12 | 2026-12-26 |
| The archive is imported into the day server | VM | [setup-day.md](setup-day.md), step 11 | 2026-12-26 |
| Terms of use, and the consent of the people in `tracks/` | a lawyer | the notice and `docs/privacy/` are the start | |
