
# Website — Frontend Development Instructions

## 1. Project Overview

This repository contains the frontend for the website served at https://vernacchio.live (branded "Vernacch.io"), including the personal Markets Dashboard.

The site is hosted using GitHub Pages from the `main` branch, with the custom domain set in `CNAME` (`vernacchio.live`). "Vernacch.io" is the brand name used in the logo, titles and visual identity. It is not a served domain, so absolute URLs (Open Graph tags, canonical links) must use `https://vernacchio.live`.

Shared project records live in the parent folder, outside this repository: `../CLAUDE.md`, `../PROJECT_STATUS.md`, `../ROADMAP.md` and `../DECISIONS.md`.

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
- `markets/js/app.js`: Dashboard application orchestration.
- `markets/js/indicators.js`: Indicator definitions.
- `markets/js/data/marketDataClient.js`: Backend data client.
- `markets/js/calculations/marketCalculations.js`: Financial calculations.
- `markets/js/ui/renderOverview.js`: Dashboard rendering.
- `markets/stock-picks.js` and `markets/stock-picks-data.js`: Stock-pick functionality.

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
- US Dollar Index (DXY)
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

Routine commits, pushes to `main` and the resulting deployments are authorised as part of completing a task; see the permissions section of `../CLAUDE.md`. Use a feature branch for larger or multi-step work, and merge to `main` once it is complete and tested.
