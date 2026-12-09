import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readProjectFile } from './fixtures.js';

// The homepage sign-up form (ROADMAP.md Part B, W-10): one handler in script.js,
// posting to Brevo in the same format as Brevo's own embed.
const PAGE = readProjectFile('index.html');
const SCRIPT = readProjectFile('script.js');
const BREVO = 'https://example.sibforms.com/serve/FORM';

function loadPage(fetchImpl) {
    document.documentElement.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').documentElement.innerHTML;
    window.BREVO_SIGNUP_URL = BREVO;
    globalThis.fetch = fetchImpl;
    // script.js is a classic script; run it against the loaded markup.
    new Function(SCRIPT)();
    return {
        form: document.getElementById('signup-form'),
        email: document.getElementById('signup-email'),
        message: document.querySelector('.signup-modal__success'),
        button: document.querySelector('.signup-modal__submit')
    };
}

async function submit(page, value) {
    page.email.value = value;
    page.form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(page.message.dataset.state).not.toBe('pending'));
}

const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('homepage sign-up', () => {
    beforeEach(() => { delete window.BREVO_SIGNUP_URL; });

    it('has a single submit handler: no inline sign-up script remains', () => {
        const inline = [...new DOMParser().parseFromString(PAGE, 'text/html').querySelectorAll('script:not([src])')]
            .map((script) => script.textContent);
        expect(inline.some((code) => code.includes('signup-form'))).toBe(false);
    });

    it('posts EMAIL, the empty honeypot and locale to the Brevo ajax endpoint', async () => {
        const fetchImpl = vi.fn(() => reply({ success: true }));
        const page = loadPage(fetchImpl);
        await submit(page, 'reader@example.com');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0];
        expect(url).toBe(BREVO + '?isAjax=1');
        expect(init.method).toBe('POST');
        expect(init.body.get('EMAIL')).toBe('reader@example.com');
        expect(init.body.get('email_address_check')).toBe('');
        expect(init.body.get('locale')).toBe('en');
    });

    it('confirms only when Brevo reports success', async () => {
        const page = loadPage(vi.fn(() => reply({ success: true })));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('success');
        expect(page.message.textContent).toMatch(/Thank you for subscribing/);
        expect(page.email.value).toBe('');
        expect(page.button.disabled).toBe(false);
    });

    it('reports a failure when Brevo rejects the sign-up', async () => {
        const page = loadPage(vi.fn(() => reply({ success: false, message: 'error' }, 400)));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('error');
        expect(page.message.textContent).toMatch(/could not be completed/);
        expect(page.email.value).toBe('reader@example.com');
    });

    it('reports a failure when the request cannot be sent', async () => {
        const page = loadPage(vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
        await submit(page, 'reader@example.com');
        expect(page.message.dataset.state).toBe('error');
    });

    it('does not send an invalid address', async () => {
        const fetchImpl = vi.fn();
        const page = loadPage(fetchImpl);
        page.email.value = 'not-an-email';
        page.form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(fetchImpl).not.toHaveBeenCalled();
        expect(page.message.dataset.state).toBe('error');
    });
});
