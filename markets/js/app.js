// Entry point for the markets dashboard. All logic lives in dashboard.js so it can be tested.
import { startDashboard } from './dashboard.js';
import { startLearnSection } from './econometrics/learn.js';
import { setupPortfolioPicks } from './ui/portfolioPicks.js';
import { setupSmoothScroll } from './ui/smoothScroll.js';

setupPortfolioPicks(document);
setupSmoothScroll(document);
startDashboard(document, window.location);

// Econometrics on the Trading Floor, inside the page (DECISIONS.md D-029). Kept apart so a
// failure there can never stop the dashboard.
try {
    startLearnSection(document);
} catch (error) {
    console.error('Unable to start Econometrics on the Trading Floor.', error);
}
