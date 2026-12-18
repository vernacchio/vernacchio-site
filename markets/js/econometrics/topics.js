// Econometrics on the Trading Floor: the published topics, in reading order (ROADMAP.md M8;
// DECISIONS.md D-027, D-029). This list drives the topic strip in the Markets page, the journey
// bar on stand-alone topic pages, and is checked against the Markets page's topic list by the tests. Only finished topics are listed: the plan for later
// topics lives in ROADMAP.md, not on the site.

// path: the URL prefix of the stand-alone topic pages (the single source of each topic's content).
// home: where the section lives, inside the Markets page.
export const SECTION = Object.freeze({
    title: 'Econometrics on the Trading Floor',
    path: '/markets/econometrics/',
    home: '/markets/#econometrics'
});

// The query parameter that names the open topic on the Markets page: /markets/?topic=regression.
// The URL hash belongs to the dashboard's tabs (#rates), so topic state lives in the query string.
export const TOPIC_PARAM = 'topic';

// A link that opens a topic (or, with null, the section's introduction) inside the Markets page.
export function topicHref(id) {
    return '/markets/' + (id ? '?' + TOPIC_PARAM + '=' + encodeURIComponent(id) : '') + '#econometrics';
}

export const PHASES = Object.freeze({
    1: 'Core econometrics'
});

export const TOPICS = Object.freeze([
    Object.freeze({
        id: 'regression',
        number: 1,
        phase: 1,
        title: 'Introduction to regression',
        question: 'When one thing changes, how much does another tend to change with it?',
        path: '/markets/econometrics/regression/'
    }),
    Object.freeze({
        id: 'fx-regression',
        number: 2,
        phase: 1,
        title: 'Regression on market data: rate differentials and USD/JPY',
        question: 'When the gap between US and Japanese two-year yields widens, how far has USD/JPY tended to move?',
        path: '/markets/econometrics/fx-regression/'
    }),
    Object.freeze({
        id: 'rolling-correlation',
        number: 3,
        phase: 1,
        title: 'Correlation and rolling correlation',
        question: 'Is the link between two markets stable, or does one correlation number hide very different periods?',
        path: '/markets/econometrics/rolling-correlation/'
    }),
    Object.freeze({
        id: 'stationarity',
        number: 4,
        phase: 1,
        title: 'Stationarity, random walks and the Dickey–Fuller test',
        question: 'Does a market series tend to return to an average, or can it wander without limit?',
        path: '/markets/econometrics/stationarity/'
    })
]);

export function topicById(id) {
    return TOPICS.find(function (topic) { return topic.id === id; }) || null;
}

// The topics before and after one topic in reading order (null at either end).
export function neighbours(id) {
    const index = TOPICS.findIndex(function (topic) { return topic.id === id; });
    if (index < 0) return { previous: null, next: null };
    return { previous: TOPICS[index - 1] || null, next: TOPICS[index + 1] || null };
}
