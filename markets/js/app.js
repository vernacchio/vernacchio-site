// Entry point for the markets dashboard. All logic lives in dashboard.js so it can be tested.
import { startDashboard } from './dashboard.js';
import { setupPortfolioPicks } from './ui/portfolioPicks.js';

setupPortfolioPicks(document);
startDashboard(document, window.location);
