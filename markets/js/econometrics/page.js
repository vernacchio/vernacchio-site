// The shell shared by every page of Econometrics on the Trading Floor (DECISIONS.md D-027):
// typesets the mathematics and draws the journey bar and the previous/next links from the
// topic registry. Each topic's own module mounts its interactive labs after this runs.
import { h } from '../ui/dom.js';
import { renderMath } from '../ui/math.js';
import { neighbours, SECTION, topicById, TOPICS } from './topics.js';
import { revealOnScroll } from '../ui/reveal.js';

// "Topic 1 of 5" and the ordered list of topics, with the current one marked.
export function renderJourney(container, currentId) {
    if (!container) return;
    const current = topicById(currentId);
    const children = [
        h('p', { className: 'journey__title' }, [
            h('a', { href: SECTION.home, text: SECTION.title }),
            current ? h('span', { className: 'journey__position', text: ' · Topic ' + current.number + ' of ' + TOPICS.length }) : null
        ]),
        h('ol', { className: 'journey__list' }, TOPICS.map(function (topic) {
            const isCurrent = topic.id === currentId;
            return h('li', { className: isCurrent ? 'journey__item journey__item--current' : 'journey__item' }, [
                h('a', { href: topic.path, 'aria-current': isCurrent ? 'page' : null }, [
                    h('span', { className: 'journey__number', text: String(topic.number) }),
                    h('span', { className: 'journey__name', text: topic.title })
                ])
            ]);
        }))
    ];
    container.replaceChildren.apply(container, children);
}

// Previous and next topic at the foot of a topic page; the hub when there is no neighbour.
export function renderPager(container, currentId) {
    if (!container) return;
    const near = neighbours(currentId);
    const link = function (topic, direction) {
        if (!topic) return null;
        return h('a', { className: 'pager__link pager__link--' + direction, href: topic.path, rel: direction === 'next' ? 'next' : 'prev' }, [
            h('span', { className: 'pager__label', text: direction === 'next' ? 'Next topic' : 'Previous topic' }),
            h('span', { className: 'pager__title', text: topic.number + '. ' + topic.title })
        ]);
    };
    container.replaceChildren.apply(container, [
        link(near.previous, 'previous'),
        link(near.next, 'next'),
        h('a', { className: 'pager__link pager__link--hub', href: SECTION.home }, [
            h('span', { className: 'pager__label', text: 'All topics' }),
            h('span', { className: 'pager__title', text: SECTION.title })
        ])
    ].filter(Boolean));
}

// root: the document. Returns the topic id of the page, or null on the hub.
export function startLearningPage(root = document) {
    const main = root.querySelector('main');
    const topicId = main ? main.dataset.topic || null : null;
    renderJourney(root.querySelector('[data-journey]'), topicId);
    renderPager(root.querySelector('[data-pager]'), topicId);
    renderMath(main);
    if (main) revealOnScroll(main.querySelectorAll('.lesson__section'));
    return topicId;
}

// Interactive labs, loaded only on the pages that use them: <div data-lab="least-squares">.
const LABS = Object.freeze({
    'least-squares': function () { return import('./labs/least-squares.js').then(function (module) { return module.mountLeastSquaresLab; }); },
    'fx-regression': function () { return import('./labs/fx-regression.js').then(function (module) { return module.mountFxRegressionLab; }); },
    'rolling-correlation': function () { return import('./labs/rolling-correlation.js').then(function (module) { return module.mountRollingCorrelationLab; }); },
    'random-walk': function () { return import('./labs/unit-root.js').then(function (module) { return module.mountRandomWalkLab; }); },
    'unit-root': function () { return import('./labs/unit-root.js').then(function (module) { return module.mountUnitRootLab; }); }
});

export function mountLabs(root = document) {
    return Promise.all(Array.from(root.querySelectorAll('[data-lab]')).map(function (element) {
        const load = LABS[element.dataset.lab];
        return load ? load().then(function (mount) { return mount(element); }) : null;
    }));
}
