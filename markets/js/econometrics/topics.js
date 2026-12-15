// Econometrics on the Trading Floor: the published topics, in reading order (ROADMAP.md M8;
// DECISIONS.md D-027). This list drives the journey bar on every topic page and is checked
// against the hub page by the tests. Only finished topics are listed: the plan for later
// topics lives in ROADMAP.md, not on the site.

export const SECTION = Object.freeze({
    title: 'Econometrics on the Trading Floor',
    path: '/markets/econometrics/'
});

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
