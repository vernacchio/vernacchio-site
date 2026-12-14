import { afterEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from './fixtures.js';

// The homepage newsletter sign-up (ROADMAP.md Part B, W-10; DECISIONS.md D-025): one
// handler in script.js, posting { email, turnstileToken } to the Worker's /api/subscribe.
const PAGE = readProjectFile('index.html');
const SCRIPT = readProjectFile('script.js');
const ENDPOINT = 'https://vernacchio-markets-api.theo-vernacchio.workers.dev/api/subscribe';

function fakeTurnstile(token = 'token-123') {
    return { render: vi.fn(() => 'widget-1'), getResponse: vi.fn(() => token), reset: vi.fn() };
}

function loadPage(fetchImpl, turnstile = fakeTurnstile()) {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    window.turnstile = turnstile;
    globalThis.fetch = fetchImpl;
    // script.js is a classic script; run it against the loaded markup.
    new Function(SCRIPT)();
    const page = {
        turnstile,
        form: document.getElementById('signup-form'),
        email: document.getElementById('signup-email'),
        message: document.querySelector('.signup-modal__success'),
        button: document.querySelector('.signup-modal__submit')
    };
    document.querySelector('[data-signup-trigger]').click();
    return page;
}

async function submit(page, value) {
    await vi.waitFor(() => expect(page.turnstile.render).toHaveBeenCalled());
    page.email.value = value;
    page.form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(page.message.dataset.state).not.toBe('pending'));
}

const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('homepage newsletter sign-up', () => {
    afterEach(() => { delete window.turnstile; });

    it('has a single submit handler and no Brevo form URL in the page', () => {
        const inline = [...new DOMParser().parseFromString(PAGE, 'text/html').querySelectorAll('script:not([src])')]
            .map((script) => script.textContent);
        expect(inline.some((code) => code.includes('signup-form'))).toBe(false);
        expect(PAGE).not.toMatch(/sibforms|BREVO_SIGNUP_URL/);
    });

    it('shows the consent wording and renders Turnstile (test key on localhost, production key in the page)', async () => {
        expect(window.location.hostname).toBe('localhost');
        const page = loadPage(vi.fn());
        expect(document.querySelector('meta[name="turnstile-site-key"]').content).toBe('0x4AAAAAAGoAQv_EDe-xwng3');
        expect(document.querySelector('meta[name="newsletter-endpoint"]').content).toBe(ENDPOINT);
        expect(document.querySelector('.signup-modal__consent').textContent)
            .toBe("You'll receive occasional macro and markets research from Vernacchio Markets. Unsubscribe at any time.");
        await vi.waitFor(() => expect(page.turnstile.render).toHaveBeenCalledWith(
            document.querySelector('[data-signup-turnstile]'),
            expect.objectContaining({ sitekey: '1x00000000000000000000AA' })
        ));
    });

    it('posts the email and Turnstile token as JSON to /api/subscribe', async () => {
        const fetchImpl = vi.fn(() => reply({ ok: true, status: 'subscribed' }));
        const page = loadPage(fetchImpl);
        await submit(page, 'reader@example.com');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0];
        expect(url).toBe(ENDPOINT);
        expect(init.method).toBe('POST');
        expect(init.headers['Content-Type']).toBe('application/json');
        expect(JSON.parse(init.body)).toEqual({ email: 'reader@example.com', turnstileToken: 'token-123' });
        expect(page.turnstile.reset).toHaveBeenCalledWith('widget-1');
    });

    it('confirms only when the Worker reports the contact is on the list', async () => {
        const page = loadPage(vi.fn(() => reply({ ok: true, status: 'subscribed' })));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('success');
        expect(page.message.textContent).toBe('You are subscribed. Thank you.');
        expect(page.email.value).toBe('');
        expect(page.button.disabled).toBe(false);
    });

    it('tells an existing subscriber they are already on the list', async () => {
        const page = loadPage(vi.fn(() => reply({ ok: true, status: 'already-subscribed' })));
        await submit(page, 'reader@example.com');
        expect(page.message.textContent).toBe('You are already subscribed. Thank you.');
    });

    it('shows the Worker\'s error, such as for an address that previously unsubscribed', async () => {
        const error = "This address can't be subscribed automatically. If you previously unsubscribed and would like to rejoin, please get in touch through the feedback page.";
        const page = loadPage(vi.fn(() => reply({ error }, 409)));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('error');
        expect(page.message.textContent).toBe(error);
        expect(page.email.value).toBe('reader@example.com');
    });

    it('reports a failure when the request cannot be sent', async () => {
        const page = loadPage(vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('error');
        expect(page.message.textContent).toMatch(/could not be completed/);
    });

    it('does not send an invalid address or a sign-up without a spam-check token', async () => {
        const fetchImpl = vi.fn();
        const page = loadPage(fetchImpl);
        page.email.value = 'not-an-email';
        page.form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(page.message.dataset.state).toBe('error');

        const noToken = loadPage(fetchImpl, fakeTurnstile(''));
        await submit(noToken, 'reader@example.com');
        expect(noToken.message.textContent).toMatch(/spam check/);
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
