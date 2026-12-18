# Quality: tests, accessibility, performance, installable app

Owner: quality stream. Measured 18 December 2026 on the dev container (production build, `next start`,
3,000 invented accounts, headless Chromium 158, localhost, no network throttling). Numbers move by
about ±30 ms between runs; read them as orders of magnitude, not to the millisecond.

## How to run

| Command | What |
| --- | --- |
| `pnpm e2e` | Production build, then the Playwright suite (desktop 1440 and phone 390) |
| `pnpm e2e:run` | The suite without rebuilding (CI uses this after `pnpm build`) |
| `pnpm perf` | Performance probe against a running server (`node e2e/perf/measure.mjs [baseUrl]`, default port 3203) |
| `node scripts/make-icons.mjs` | Re-render the PWA PNG icons from `src/app/icon.svg` |

The suite starts its own server on port 3203 with a fresh invented database in `.data/e2e`
(`e2e/prepare-db.ts`: the normal seed with 40 accounts, then most due items closed so new follow-ups are
visible on Today). The sign-in gate is off and AI / Microsoft 365 are stubbed, so it runs offline.
Trace is off; screenshots are kept for failures only (`test-results/`, git-ignored).

CI (`.github/workflows/ci.yml`): typecheck, unit tests, build, then the Playwright suite, with the pnpm
store and Playwright browsers cached. Failure screenshots are uploaded as an artefact.

## E2E coverage (48 tests, about 90 s)

`e2e/smoke.spec.ts`, both projects:
Today loads; Cmd+K (phone: search button) to an account and its dossier; account dossier; draft compose
then regenerate (phone: Rewrite) then mark as sent with +3 days, and the follow-up appears in Today's
Due back; Today done with toast and Undo (desktop); import wizard with `samples/accounts.csv`; briefs
print view (chrome and actions hidden under print media); `/r/[token]` submit, then the request is on
Team; Settings.

`e2e/a11y.spec.ts`: axe-core (WCAG 2.0/2.1 A and AA rules) on every screen, the dossier, the letter,
a brief, the public request form and the open command palette; skip link and 2px focus ring;
reduced motion leaves no slide animations.

`e2e/pwa.spec.ts`: manifest and icons served, iOS meta present, service worker installs, Today is
served read-only offline, other screens get the offline page, nothing under `/api`, `/signin` or
`/r/` is ever cached.

## Accessibility (WCAG 2.1 AA)

Before: axe reported violations on 11 of 13 scanned views on desktop and 3 of 13 on the phone. After: 0 on all.

| Issue | Where | Fix |
| --- | --- | --- |
| Accessible name did not contain visible text ("Search ⌘K" named "Search") | Desktop top bar, every page | Name comes from the text; the shortcut glyph is `aria-hidden`, and `aria-keyshortcuts` carries it |
| Same, palette close button ("Esc" named "Close") | Command palette | Named "Esc, close search" |
| Same, country filter chip | Accounts filters | Named "Country DE, remove filter" |
| `aria-pressed` on links (not allowed) | Mandate strip | `aria-current="true"` on the selected country |
| `<dt>` wrapped in a tooltip span, invalid `<dl>` | Account dossier facts | Tooltip moved inside the `<dt>` |
| Hidden dialogs still in the tab order (`aria-hidden` with focusable buttons) | Mark-as-sent dialog, phone tools sheet | `inert` while closed: no focus can land behind the page |
| No way to skip the navigation | App shell | "Skip to content" link, first tab stop, visible on focus, jumps to `#content` |
| Slides ignored reduced motion outside page entrances | Menus, sheets, dialogs, tab underline, toasts | Under `prefers-reduced-motion: reduce` every transform/translate/scale transition is removed (fades stay); skeleton breathing stops |

Checked and already fine: colour contrast (axe `color-contrast`, all text 4.5:1 or better, including the
red label on ink), focus rings (global 2px ink outline with 2px offset), landmarks (`main`, two labelled
`nav`s, `header`), form labels, the palette's focus trap (Tab cycles, Esc returns focus), 44px touch
targets on the phone bar and primary actions.

## Performance

### Cold load (median of 3, new browser context each, ms; KB = transferred, gzip)

| Route | TTFB before / after | FCP before / after | LCP before / after | CLS before / after | JS KB before / after |
| --- | --- | --- | --- | --- | --- |
| / (Today) | 42 / 44 | 188 / 180 | 188 / 180 | 0.001 / 0 | 156.4 / 158.4 |
| /accounts | 62 / 63 | 212 / 192 | 212 / 192 | 0 / 0 | 160.0 / 161.8 |
| /drafts | 49 / 38 | 172 / 140 | 172 / 140 | 0 / 0 | 153.5 / 155.3 |
| /team | 48 / 32 | 240 / 152 | 340 / 152 | 0 / 0 | 155.4 / 157.2 |
| /pipeline | 67 / 50 | 232 / 180 | 232 / 180 | 0 / 0 | 153.5 / 155.3 |
| /briefs | 46 / 36 | 248 / 140 | 248 / 140 | 0 / 0 | 153.5 / 155.3 |
| /import | 54 / 27 | 236 / 116 | 236 / 116 | 0 / 0 | 159.6 / 161.4 |
| /settings | 48 / 35 | 188 / 168 | 188 / 168 | 0 / 0 | 157.6 / 159.4 |
| / at 390 px | 46 / 28 | 208 / 116 | 208 / 116 | 0.037 / 0 | 156.4 / 158.4 |
| / at 390 px, 4x CPU throttle | 45 / 31 | 384 / 216 | 384 / 216 | 0.037 / 0 | 156.4 / 158.4 |
| /accounts at 390 px, 4x CPU | 77 / 46 | 348 / 236 | 348 / 236 | 0 / 0 | 160.0 / 161.8 |

LCP target (< 1.5 s locally): met everywhere, worst case 236 ms on a throttled phone.
JS per route is about 155 to 162 KB gzip, almost all shared (React, Next runtime, the shell and the
palette); route-specific code is 1 to 6 KB. Next 16 no longer prints per-route sizes in `next build`,
so these come from the probe. The +2 KB is the toast, skeletons and service-worker registration.

### Interaction

| Measure | Before | After | Target |
| --- | --- | --- | --- |
| Tab switch, desktop: click to first visible change | 39 to 115 ms (nothing moved until the new screen arrived) | 7 to 14 ms | < 100 ms |
| Tab switch, desktop: click to the real screen | 39 to 115 ms | 40 to 67 ms | |
| Tab switch, phone 4x CPU: first visible change | 111 to 372 ms | 34 to 58 ms | < 100 ms |
| Tab switch, phone 4x CPU: real screen | 111 to 372 ms | 90 to 227 ms | |
| Page slide, desktop (frames over 34 ms / worst frame) | 0 / 33 ms | 0 / 17 ms | 60 fps |
| Page slide, phone 4x CPU | 0 / 33 ms | 0 / 24 ms | 60 fps |
| Cmd+K: key to palette painted | 10 to 25 ms | 10 to 18 ms | |
| Cmd+K: typing to results | 304 to 364 ms | 192 to 245 ms | |

### What changed

1. **Instant feedback on navigation.** The shell watches in-app link clicks (capture phase, plain left
   clicks only, app screens only) and, in the same frame, moves the tab underline and swaps in a
   skeleton of the destination (`components/shell/route-skeleton.tsx`). The skeleton takes the slide;
   the real screen then fades in over it. The old screen stays mounted (hidden), so a cancelled
   navigation loses no state; a 10 s timeout clears a navigation that never lands.
   *Tried first and reverted:* `loading.tsx` per route. It gave the same instant feedback but React's
   300 ms Suspense reveal throttle pushed hard-load LCP on Today from 172 to 468 ms (844 ms on a
   throttled phone). The client-side skeleton keeps hard loads unchanged.
2. **Fonts without layout shift.** The Latin subsets of Inter and Inter Tight now go through
   `next/font/local` (`src/styles/fonts.ts`): preloaded via a `Link` header and paired with a
   metric-matched Arial fallback, so the swap no longer reflows Today's hero (phone CLS 0.037 to 0).
   Latin Extended glyphs still come from the @fontsource faces next in the stack, on demand.
3. **Palette debounce** 180 to 120 ms (the search API answers in about 30 ms).

Not changed, on purpose: the command palette stays in the main bundle (opening it must not wait for
a chunk), the accounts ledger already pages 60 rows with `content-visibility`, and there are no raster
images in the app to resize.

## Installable phone app (PWA)

- `src/app/manifest.ts`: standalone, portrait, white theme, start URL `/`, PNG icons 192/512 plus
  maskable 192/512 (content inside the 80% safe zone), shortcuts to Today, New draft, Accounts.
- `public/apple-touch-icon.png` (180, opaque) linked from the root layout; `apple-mobile-web-app-*`
  meta from `appleWebApp`. Icons are rendered from `src/app/icon.svg` with the real Inter Tight
  (`scripts/make-icons.mjs`).
- `public/sw.js`, registered in production builds only (`components/shell/service-worker.tsx`):
  - handles same-origin GET only; never touches POST/PATCH/DELETE, `/api/*`, `/signin`, `/r/*`;
  - `/_next/static/*` cache first (hashed, immutable, capped at 200 entries);
  - navigations network first; the last good Today (a real 200, never a redirect) is kept as a
    read-only offline copy; any other page offline gets `public/offline.html`;
  - signing out deletes the Today copy; bumping `VERSION` drops everything.
- Offline bar: "You're offline. Today as of Fri 09:12, read only." While offline, buttons and fields
  in the page are disabled by CSS (`html[data-offline]`); links still work and land on the offline page.
- `/sw.js` and `/offline.html` are public in the access gate (they hold no data); `/sw.js` is served
  `Cache-Control: no-cache` so fixes reach installed apps.

## Microinteractions

- **Toasts** (`components/ui/toast.tsx`, provided by the shell): one at a time, ink, polite live region,
  stays while hovered or focused. Bottom centre on desktop; bottom left above the tab bar on phones,
  clear of the floating buttons.
- **Undo** for Today's done and snooze: the server actions return what Undo needs (`undoDue` reopens
  the task or key date and restores a snoozed key date's original date). Mark as sent keeps its
  confirmation panel without Undo: it writes the timeline, account memory, repetition fingerprints and
  last-touch dates, which need a dedicated reversal endpoint (left for the drafting owner).
- **Skeletons, no spinners**: Today, accounts ledger, dossier, drafts studio, the letter, and a generic
  frame for Team, Pipeline, Briefs, Settings, Import. Same frame, gutters, rules and row heights as the
  real screens; a slow opacity breathe that stops under reduced motion.
- **Pressed states**: phone tab bar dims on press, Today row actions and the saved-view delete scale to
  90 to 95%, matching `Button`'s `active:scale-[0.98]`.
- **Hover hints on icon-only buttons**: added to the avatar menu ("Settings and sign out"), the phone
  search button ("Search everything") and the saved-view delete ("Delete this view"); the others already
  had one.
