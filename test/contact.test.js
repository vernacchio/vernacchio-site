import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveFeedbackEndpoint, resolveSiteKey, startFeedbackForm, TURNSTILE_TEST_SITE_KEY } from '../contact/contact.js';
import { jsonResponse, readProjectFile } from './fixtures.js';

// Feedback page (ROADMAP.md Part B, W-09). Turnstile and the Worker are faked.
const PAGE = readProjectFile('contact/index.html');
const ENDPOINT = 'https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/feedback';
const production = { hostname: 'vernacchio.live', href: 'https://vernacchio.live/contact/' };

function fakeTurnstile(token = 'token-123') {
    return { render: vi.fn(() => 'widget-1'), getResponse: vi.fn(() => token), reset: vi.fn() };
}

function load(fetchImpl, turnstile = fakeTurnstile()) {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    startFeedbackForm(document, production, { fetchImpl, turnstile });
    const form = document.querySelector('[data-feedback-form]');
    return {
        form,
        turnstile,
        status: form.querySelector('[data-feedback-status]'),
        fill(values) {
            Object.entries(values).forEach(([key, value]) => { form.elements[key].value = value; });
        },
        async submit() {
            form.dispatchEvent(new Event('submit', { cancelable: true }));
            await vi.waitFor(() => expect(form.querySelector('[data-feedback-status]').dataset.state).not.toBe('pending'));
        }
    };
}

describe('feedback endpoint', () => {
    it('uses the configured production endpoint, and ?api= only on localhost', () => {
        document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
        expect(resolveFeedbackEndpoint(document, production)).toBe(ENDPOINT);
        expect(resolveFeedbackEndpoint(document, { hostname: 'vernacchio.live', href: 'https://vernacchio.live/contact/?api=https://evil.example/x' })).toBe(ENDPOINT);
        expect(resolveFeedbackEndpoint(document, { hostname: 'localhost', href: 'http://localhost:5500/contact/?api=http://localhost:8787/api/feedback' }))
            .toBe('http://localhost:8787/api/feedback');
    });
});

describe('feedback form', () => {
    beforeEach(() => vi.restoreAllMocks());

    it('renders the Turnstile widget with the production site key', () => {
        const page = load(vi.fn());
        expect(page.turnstile.render).toHaveBeenCalledWith(document.querySelector('[data-turnstile]'), expect.objectContaining({ sitekey: '0x4AAAAAAGoAQv_EDe-xwng3' }));
    });

    it('uses the Turnstile test key only on localhost', () => {
        load(vi.fn());
        expect(resolveSiteKey(document, { hostname: 'localhost' })).toBe(TURNSTILE_TEST_SITE_KEY);
        expect(resolveSiteKey(document, { hostname: 'vernacchio.live' })).toBe('0x4AAAAAAGoAQv_EDe-xwng3');
    });

    it('posts the message as JSON with the Turnstile token and confirms only on success', async () => {
        const fetchImpl = vi.fn(async () => jsonResponse({ ok: true }));
        const page = load(fetchImpl);
        page.fill({ name: 'Ada', email: 'ada@example.com', message: 'The 2s10s label looks right.' });
        await page.submit();
        const [url, init] = fetchImpl.mock.calls[0];
        expect(url).toBe(ENDPOINT);
        expect(init.method).toBe('POST');
        expect(init.headers['Content-Type']).toBe('application/json');
        expect(JSON.parse(init.body)).toEqual({ name: 'Ada', email: 'ada@example.com', message: 'The 2s10s label looks right.', turnstileToken: 'token-123' });
        expect(page.status.dataset.state).toBe('success');
        expect(page.status.textContent).toBe('Thank you. Your message has been sent.');
        expect(page.form.elements.message.value).toBe('');
        expect(page.turnstile.reset).toHaveBeenCalledWith('widget-1');
    });

    it('shows the server error and keeps the message when sending fails', async () => {
        const page = load(vi.fn(async () => jsonResponse({ error: 'Too many messages in a short time. Please wait a minute and try again.' }, 429)));
        page.fill({ message: 'Hello there' });
        await page.submit();
        expect(page.status.dataset.state).toBe('error');
        expect(page.status.textContent).toMatch(/Too many messages/);
        expect(page.form.elements.message.value).toBe('Hello there');
    });

    it('reports a network failure honestly', async () => {
        const page = load(vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        page.fill({ message: 'Hello there' });
        await page.submit();
        expect(page.status.textContent).toMatch(/could not be sent/);
    });

    it('does not send without a message, with a bad email, or before the spam check', async () => {
        const fetchImpl = vi.fn();
        let page = load(fetchImpl);
        page.fill({ message: ' ' });
        page.form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(page.status.textContent).toBe('Please write a message.');
        page.fill({ message: 'Hello', email: 'nope' });
        page.form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(page.status.textContent).toMatch(/check the email/);
        page = load(fetchImpl, fakeTurnstile(''));
        page.fill({ message: 'Hello' });
        page.form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(page.status.textContent).toMatch(/complete the spam check/);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('states that messages are emailed and not stored', () => {
        expect(PAGE).toMatch(/emailed to Theo and is not stored on this site/);
    });
});

describe('feedback links', () => {
    it.each(['index.html', 'markets/index.html'])('%s links to the feedback page', (file) => {
        const page = new DOMParser().parseFromString(readProjectFile(file), 'text/html');
        expect(page.querySelector('footer a[href="/contact/"]')?.textContent).toBe('Feedback');
    });
});
