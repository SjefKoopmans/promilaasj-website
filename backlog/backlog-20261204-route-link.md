# backlog-20261204-route-link — "Route" link on every tour card

**Status:** built (on branch `route-link`, not yet merged) · **Requested:** 2026-12-04 · **Built:** 2026-12-04

**What:** Each gig card on the tour list gets a small "Route" link next to "Meer info" that opens navigation to the venue: Apple Maps (Kaarten) on Apple devices (iPhone, iPad, iPod, Mac; iPadOS reports itself as Macintosh), Google Maps everywhere else. The link opens in a new tab (`target="_blank"`, `rel="noopener"`) on every screen size and has the label "Route naar <venue or city>".

**Rules:**
- Private gigs ("Besloten feest", or any gig without venue and city) get no link.
- Destination: with an address "address, postal city" (postal left out if empty); without an address "venue, city" (or whichever of the two exists).
- Apple: `https://maps.apple.com/?daddr=<query>`; otherwise `https://www.google.com/maps/dir/?api=1&destination=<query>`. Built with DOM APIs, no `innerHTML`.

**Sync change (`scripts/sync-gigs.mjs`):** two new fields, `address` and `postal`, are passed through from Artwin's `venue` for public gigs only (trimmed, double spaces collapsed, entities decoded). Private gigs still come through with no venue, city, url, address or postal. Phone numbers and coordinates (`geo`) are still never written. New optional env var `GIGS_OUT_FILE` writes the output somewhere else (used by the test; default behaviour unchanged).

**Important:** `assets/js/gigs.js` was deliberately not touched on this branch (the automated sync commits to it twice a day). Addresses appear in `gigs.js` after the first sync following the merge; until then the links fall back to venue + city.

**Tests (`tests/smoke.mjs`):** route link present with the right Google URL, Apple URL on a Macintosh user agent, fallback without address, no link for "Besloten feest" (also when venue/address are present), no horizontal scroll on a phone. The sync mapping is tested against an Artwin-shaped fixture served from a local http server (address with double/trailing spaces, empty address, private gig with full address, encoded names, phone filled in).

**Design:** design A (solid red button with pin icon and "ROUTE", 12px radius, min-height 44px, darker on hover) was chosen from 5 variants. Styles live in `assets/css/style.css` (`.gig .route-link`); the pin is an inline SVG built with `createElementNS` in `assets/js/main.js`.
