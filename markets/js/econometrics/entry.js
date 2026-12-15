// Direct entry to Econometrics on the Trading Floor (DECISIONS.md D-029). Loaded, as a classic
// script in the <head>, by the stand-alone topic pages and by /markets/econometrics/. It forwards
// to the section inside the Markets page, before the page renders:
//
//     /markets/econometrics/                         → /markets/#econometrics
//     /markets/econometrics/regression/              → /markets/?topic=regression#econometrics
//     /markets/econometrics/regression/#mathematics  → /markets/?topic=regression#mathematics
//
// location.replace keeps the back button working. Without JavaScript the page stays a complete
// page. ?view=page shows the stand-alone page instead: the Markets page links to it if a topic
// cannot be loaded there, so a failure can never loop.
(function () {
    var script = document.currentScript;
    var topic = script ? script.getAttribute('data-topic') : '';
    if (new URLSearchParams(location.search).get('view') === 'page') return;
    var hash = location.hash && location.hash !== '#' ? location.hash : '#econometrics';
    location.replace('/markets/' + (topic ? '?topic=' + encodeURIComponent(topic) : '') + hash);
})();
