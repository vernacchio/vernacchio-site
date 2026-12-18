
# Website — Frontend Development Instructions

## 1. Project Overview

This repository contains the frontend for the website served at https://vernacchio.live (branded "Vernacch.io"), including the personal Markets Dashboard.

The site is hosted using GitHub Pages from the `main` branch, with the custom domain set in `CNAME` (`vernacchio.live`). "Vernacch.io" is the brand name used in the logo, titles and visual identity. It is not a served domain, so absolute URLs (Open Graph tags, canonical links) must use `https://vernacchio.live`.

Shared project records live in the parent folder, outside this repository: `../PLAN.md` (the canonical working plan and session handover; read it first), `../CLAUDE.md`, `../PROJECT_STATUS.md`, `../ROADMAP.md` and `../DECISIONS.md`.

The Markets Dashboard is a central development priority. It should evolve into a professional macroeconomic and financial markets research platform.

## 2. Technology Stack

- HTML
- CSS
- Vanilla JavaScript
- JavaScript ES modules where appropriate
- GitHub Pages for hosting

Avoid introducing React, Vue, large frameworks or build systems unless there is a clear technical justification and approval.

## 3. Existing Project Structure

Important locations:

- `index.html`: Main website homepage.
- `script.js`: Main website JavaScript.
- `css/`: Website stylesheets.
- `articles/`: Research articles.
- `markets/index.html`: Markets Dashboard page.
- `markets/markets.css`: Markets Dashboard styling.
- `markets/js/app.js`: Dashboard entry point (calls `startDashboard`).
- `markets/js/dashboard.js`: Orchestration: endpoint resolution (including the localhost-only `?api=` override), loading/success/failure flow, asset-class tabs and hash routing (`#rates`, `#rates/us10y`).
- `markets/js/indicators.js`: Indicator display labels and fallbacks, and the asset classes (tab contents, overview snapshot, default chart, yield-curve tenors, TradingView display widgets). Units, decimals and freshness rules come from the API record when present.
- `markets/js/data/marketDataClient.js`: `/api/market-data` client and per-indicator normalisation (tolerates partial failure; DECISIONS.md D-015).
- `markets/js/data/seriesClient.js`: `/api/series` client (history, cached in memory per range) and date helpers.
- `markets/js/data/freshness.js`: Observation-date parsing and the staleness rule (D-014).
- `markets/js/ui/format.js`: Formatting of values by unit, dates (date-only: no invented time) and moves (`describeMove`: bp for yields and spreads, unit and per cent for prices).
- `markets/js/ui/renderOverview.js`: Overview quote groups, shared `renderQuote`, and the data-feed status.
- `markets/js/ui/detailPanel.js`: One asset-class panel: latest-value table, history chart with ranges, yield curve, third-party widgets.
- `markets/js/ui/charts.js`: Hand-rolled SVG charts (time series, yield curve, sparkline) with hover and keyboard crosshairs.
- `markets/js/ui/tradingview.js`: TradingView display-only widgets: the Symbol Info quote (price, change, market status, time) and the 12-month chart (D-010, D-018, D-031: never read or used in calculations). Equities are quoted through ETFs (SPY, QQQ, DIA, IWM), gold as OANDA spot XAU/USD; index levels are not available in TradingView widgets. The cards set `color-scheme: light`, because the frames otherwise follow a dark system preference.
- `markets/js/ui/math.js`: Mathematical typesetting (`renderMath`, `\( \)` and `\[ \]`): the site-wide notation standard is in `../CLAUDE.md` §6B (DECISIONS.md D-026).
- `lib/katex/`: Self-hosted KaTeX (pinned, MIT). Not `vendor/`, which `_config.yml` excludes from publication. Pages with maths load its CSS and its `defer` script before their modules.
- `markets/econometrics/`: Econometrics on the Trading Floor (DECISIONS.md D-027, D-029). The section lives inside `markets/index.html` (`#econometrics`). Each topic's content has one source, its stand-alone page (`<slug>/index.html`), which the Markets page fetches and embeds; old URLs forward into the Markets page (`?topic=<slug>`), and `?view=page` shows the stand-alone page. `index.html` is only a forwarding page. Styles: `econometrics.css`.
- `markets/js/econometrics/`: `learn.js` (the section in the Markets page: topic strip, arrows, full-width horizontal slides between panels, idle preparation of the next topic, `?topic=` URL state, history, swipe, on-demand loading and embedding), `entry.js` (direct-entry forwarding), `topics.js` (the registry of published topics; only finished topics are listed), `page.js` (journey bar, previous/next links, maths, lab loading by `data-lab`), `plot.js` (small SVG plots) and `labs/` (one module per experiment). Calculations reuse `markets/js/analytics/`. Constructed teaching data are checked against `test/fixtures/econometrics/` (statsmodels).
- `markets/js/homeSnapshot.js`, `markets/js/home.js`: Live market snapshot on the homepage; its headline figures count up once when first on screen (`markets/js/ui/countUp.js`).
- `markets/js/ui/smoothScroll.js`: the smooth glide for in-page links marked `data-smooth-scroll` (the Markets page's Econometrics button; D-033). Reduced motion and modified clicks keep the native jump. No CSS `scroll-behavior`, which would also slow the page's deliberate instant jumps.
- `markets/greek-trim.svg`: the Greek-letter field in the Markets page margins (D-033): ten seeded columns of KaTeX glyph outlines, drawn by `.markets::before`/`::after` at 1320 px and wider only, whole columns only.
- `script.js`: site-wide behaviour, including `wireMobileMenu` (the header's mobile menu, D-034; the article pages call it after inserting their header). The header styles are in `css/styles.css` and follow D-028 (no selected state, menu centred in its own column).
- `markets/js/analysis/relationships.js`: the economic knowledge behind every selectable pair (DECISIONS.md D-036): series profiles (quotation, what a rise means) and relationship families with mechanisms labelled by how firm they are. Used by the correlation section and by the regression's "Why this pair" note (`pairs.js`). A new series needs a profile and a family check for all its pairs (`test/analysis-horizons.test.js` covers all of them).
- `markets/js/analysis/horizons.js`: the 13-, 26- and 52-week correlation horizons (equivalent spans at daily and monthly frequency) and the written reading of a pair, generated only from computed statistics; no event attribution.
- `images/favicon.svg`: the favicon master (DECISIONS.md D-035). Every page links the same set: `/favicon.ico`, the SVG, `images/apple-touch-icon.png` and `site.webmanifest` (article pages through `articles/article_head.js`). After editing the SVG, regenerate the rasters with `node ../tools/icon-render.mjs build images/favicon.svg images`; never edit the PNGs or the ICO by hand.
- `markets/js/ui/reveal.js`: progressive reveal of a page's main sections (`revealOnScroll`), used by every learning topic; styles `[data-reveal]` in `econometrics.css`. Content is hidden only once armed (observer present, motion allowed).
- `markets/stock-picks.js` and `markets/stock-picks-data.js`: Stock-pick functionality.
- `_config.yml`: GitHub Pages (Jekyll) exclusions. Any new development-only file must be listed here.
- `package.json`, `vitest.config.js`, `test/`: development-only tests (Vitest + jsdom). Never published.

Inspect the actual code before assuming these files or responsibilities have not changed.

## 4. Design and Visual Identity

Preserve the existing website's visual identity.

Key design characteristics:
- Warm beige background: `#f3dfc1`
- Charcoal: `#494747`
- Off-white supporting surfaces
- Editorial, research-publication aesthetic
- Serif-led typography
- Clean spacing and restrained visual elements

The Markets Dashboard should feel like a natural extension of the existing website, not a disconnected financial application.

Prioritise:
- Clear information hierarchy
- Excellent readability
- Restrained use of colour
- Consistent spacing and typography
- Responsive desktop and mobile layouts
- Professional financial-data presentation

Do not redesign existing pages or introduce a new visual identity without approval.

## 5. Markets Dashboard Requirements

The dashboard should progressively support:

### Market overview
- US Treasury yields
- Major FX pairs
- The US dollar (FRED DTWEXBGS, the Nominal Broad U.S. Dollar Index; never labelled DXY)
- Gold
- Major equity indices

### Macro analysis
- Yield curves and spreads
- Historical market movements
- Cross-asset relationships
- Economic indicators
- Monetary policy developments

### Research functionality
- Macro commentary
- Personal investment theses
- Trading ideas and research journal
- Stock-pick research

Do not populate the interface with fabricated market data or fictional investment performance.

## 6. Frontend and API Integration

The frontend communicates with the Cloudflare Worker backend.

Production API endpoint:

`https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/market-data`

Important:
- Keep the API endpoint configurable.
- Never put API keys in frontend JavaScript or HTML.
- Preserve the established API response contract.
- Handle loading, success, stale, missing and error states.
- Display data sources and observation dates.
- Avoid unnecessary API requests.
- Handle failed requests gracefully.

Coordinate with the backend repository before changing shared API contracts.

## 7. Testing and Validation

Automated tests (development-only; run in this folder):

- `npm.cmd test -- --run`: the full Vitest suite, once.
- Rendering tests load the real `markets/index.html` and `index.html` into jsdom, so markup changes must keep the `[role="tab"][data-tab]`, `data-overview`, `data-panels`, `data-feed-status` and homepage `.home-quote[data-indicator]` hooks working.
- After changing package files, run `npm.cmd install`. `node_modules/` is git-ignored.

Local browser testing:

- Serve the site with Live Server (workspace settings serve `Website/` on port 5500) or `python -m http.server 5500 --directory Website`.
- Run the API locally with `npm.cmd run dev` in `vernacchio-markets-api/` (port 8787).
- Open `http://localhost:5500/markets/?api=http://localhost:8787/api/market-data`. The override only works on localhost, so the production meta tag never needs editing.
- Headless checks: use `node ../tools/cdp-shot.mjs <url> <out.png> <width> <height> <mobile 0|1> [waitMs]` for true mobile emulation; it also reports console errors and horizontal overflow.

After frontend changes:

- Check browser console errors.
- Check network requests and API responses.
- Verify calculations and displayed units.
- Check desktop and mobile responsiveness.
- Verify missing and error states.
- Confirm existing website pages still function.
- Test the dashboard using both local and production environments where appropriate.

Do not claim a feature is working until it has actually been tested.

## 8. GitHub Pages Deployment

The website is deployed through GitHub Pages. Pushing to `main` publishes the live site at https://vernacchio.live, usually within a few minutes, so every push to `main` is a production deployment.

Before pushing to `main`:
- Test the change locally (browser console, network requests, desktop and mobile layouts).
- Review the Git diff and staged files.
- Check for unintended files.
- Check that no secrets are included.
- Confirm the frontend API configuration (`markets/index.html`, `market-data-endpoint` meta tag) points to the production Worker.
- If the change depends on a new backend version, deploy and verify the backend first.

After pushing, verify that the live site serves the new version and that the changed pages work.

Local commits are routine, but pushing to any branch, and so publishing to the live site, requires the owner's explicit approval; see the permissions section of `../CLAUDE.md`. Use a feature branch for larger or multi-step work, and merge to `main` once it is complete and tested.
