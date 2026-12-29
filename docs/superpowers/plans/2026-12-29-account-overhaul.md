# Account overhaul: plan

Built, nothing left.

**Goal:** the short first page of the design, with a page for each section, on phone and laptop.
**Spec:** [2026-12-29-account-overhaul-design.md](../specs/2026-12-29-account-overhaul-design.md)

**Constraints:** 375 px first, touch targets of 44 px, every text in both languages, no server change, no new animation.

**Review focus:** Back inside a page must not close Account; a slow or missing server must not show "Fine"; a key or speed changed on its page must show on the first page at once; signing in as somebody else must not show the previous person's values; a narrow window (640 px) still has room for the page.

1. **Status** (`accountStatus.ts`, test beside it): `limitState(l: Limits)`, `siteState({build, backup, room, paused, now})`, `useAccountStatus({open, token, owner, reloads, onSite})`. `MySpeed`, `ShortcutKey` and `Limits` take their data from it.
2. **Sections** (`accountSections.tsx`, test beside it): `accountSections(...)` returns id, group, icon, title, value, tone, href.
3. **Phone:** `BottomSheet` gets `onBack` and `page`; `AccountSheet` shows the list or a page of `AccountPages.tsx`. DOM test for Back, Escape, Done and the scroll place.
4. **Laptop:** `Modal`'s tabs get `icon`, `group`, `note`; `AccountWindow` uses the sections.
5. **Texts, docs, browser test,** then all checks and a look at both screens.
