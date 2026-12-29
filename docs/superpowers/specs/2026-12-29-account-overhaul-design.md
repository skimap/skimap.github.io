# A tidier Account

Approved by the owner on 29 December 2026, with a clickable mockup.

## What and why

Account had grown to one page of about four phone screens for the owner: everything open at once. It becomes a short first page that fits one screen, and a page for each thing.

## Rules

- **Phone, first page:** the name; ski days with the notification switch; your speed, iPhone shortcut, today's limits, sign-in and account; for the owner a group with reports, map and backups, Studio (an editor gets Studio only); Sign out.
- A row opens its page. The arrow, the phone's Back and Escape return to the first page, "Done" closes Account. Ski days and reports go on opening their own sheets.
- **Laptop:** the same sections are the window's left column. Name, notification switch and speed share the first one, "Profile".
- **Warnings show without opening anything:** a limit from 80% orange, a reached one red; a failed map update, a late backup and little room for uploads as a red count. "Fine" only when all three answered. Where the server did not answer, the row has no value.
- The account's id and deleting it are under "Sign-in and account".
- With a server from before a part, its row is not there, as its section was not. A page that could not load says so.
- App only; no new address on the server. Motion between the pages is a later piece of work.

## Parts

- `accountStatus.ts`: what the rows and pages need from the server, loaded once when Account opens.
- `accountSections.tsx`: the list of sections, one for both screens.
- `AccountPages.tsx`: what a section shows.
- `AccountSheet.tsx` (phone), `AccountWindow.tsx` (laptop).
- `BottomSheet` gets pages (a back arrow, a scroll place for each), `Modal`'s tabs get icons, groups and notes.

## Approaches

- **A list and pages: chosen.** One screen, room for more sections later.
- Sections that fold open in place: less to build, but the page still jumps and grows, and two open ones are the old page again.
- The same page with shorter texts: the clutter is the number of sections, not their words.
