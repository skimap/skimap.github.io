# The map inside other sites

A ski site or a resort shows our map of its ski area in its own page, by pasting one line of code.

## What it does

- **The code** is on the ski area's card, "Embed on a website": language, height, the code with a copy button, and a preview. It is one `<iframe>` without a script, because site builders often strip scripts.
- **The page in it** is `/embed/?terep=<address of the area>&lang=<hu|en>`. It opens on the area with the slopes in their steepness colours, the lifts and the names. Above it: the area's name, which opens it on siterkep.hu, and zoom buttons. Below: the colour key and the credits. A tapped slope opens a small card with its numbers.
- **It belongs to the page around it.** One finger or the wheel scrolls that page; two fingers, or Ctrl and the wheel, move the map. It does not touch the back button.

## Rules

- Anybody may embed it, free. The link to siterkep.hu is part of the page, so it cannot be left out.
- It never says that a slope is steeper than its sign. That comparison is on siterkep.hu only.
- An area that nobody recorded says that it is an estimate. An address that names no area shows the Alps, not an error: the other site then still has a map.
- **No sun view.** The free forecast of Open-Meteo is for non-commercial use only, and a resort's site is commercial.
- No sign-in, no position, no service worker, and nothing kept on the visitor's device.
- Runs that people took off the map since the last build are hidden here too.
- Addresses once given out must go on working: other sites hold them.
- Only this page may be shown inside another site (`docs/setup-r2.md`, "Headers").

## Parts

| Part | Where |
|---|---|
| The page, a third one beside the app and the studio | `frontend/embed/index.html`, `frontend/src/embed/` |
| The map itself, the app's own with the prop `embed` | `frontend/src/components/MapView.tsx` |
| The code and the preview | `frontend/src/components/EmbedSheet.tsx` |
| The browser test, on a page of another site | `frontend/e2e/smoke.mjs --only embed` |

## Approaches

- **A page of its own (chosen).** Its program is about a fifth smaller than the app's, holds nothing that a stranger's page could misuse, and one rule at Cloudflare can allow it alone.
- **The app with a switch in its address.** Less to build, but sign-in, groups and storage would come along, and the whole site would have to allow being shown inside others.
- **A script that draws the map in the other page.** The best fit into their design, but it would run in their page, clash with their styles, and break for everybody at once with a mistake of ours.
