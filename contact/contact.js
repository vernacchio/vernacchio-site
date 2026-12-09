// Feedback form (ROADMAP.md Part B, W-09; DECISIONS.md D-024).
// Posts JSON to the Worker's POST /api/feedback with a Cloudflare Turnstile token.
// The Worker verifies the token, rate-limits and emails the owner; nothing is stored.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
const MAX_MESSAGE = 4000;

// Cloudflare's published always-pass test key. The real widget only accepts
// its registered hostnames, so localhost pairs this key with the test secret
// in the local Worker's .dev.vars.
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

export function resolveSiteKey(root, location) {
    if (location && LOCAL_HOSTS.has(location.hostname)) return TURNSTILE_TEST_SITE_KEY;
    return (root.querySelector('meta[name="turnstile-site-key"]') || {}).content || '';
}

// The configured endpoint, or on localhost only, a ?api= override pointing at a local Worker.
export function resolveFeedbackEndpoint(root, location) {
    const meta = root.querySelector('meta[name="feedback-endpoint"]');
    const configured = meta ? meta.content.trim() : '';
    if (location && LOCAL_HOSTS.has(location.hostname)) {
        const override = new URL(location.href).searchParams.get('api');
        if (override && /^https?:\/\//.test(override)) return override;
    }
    return configured;
}

const count = new Intl.NumberFormat('en-GB');

export function startFeedbackForm(root = document, location = globalThis.location, { fetchImpl, turnstile } = {}) {
    const form = root.querySelector('[data-feedback-form]');
    if (!form) return null;
    const status = form.querySelector('[data-feedback-status]');
    const submit = form.querySelector('[data-feedback-submit]');
    const counter = form.querySelector('[data-feedback-count]');
    const message = form.elements.message;
    const email = form.elements.email;
    const endpoint = resolveFeedbackEndpoint(root, location);
    const request = fetchImpl || globalThis.fetch.bind(globalThis);
    const siteKey = resolveSiteKey(root, location);
    let widgetId = null;

    function getTurnstile() {
        return turnstile || globalThis.turnstile || null;
    }

    function setStatus(text, state) {
        status.textContent = text;
        status.dataset.state = state;
    }

    // Turnstile loads asynchronously; render the widget once its script is ready.
    function renderWidget() {
        const api = getTurnstile();
        const host = form.querySelector('[data-turnstile]');
        if (!api || !host || widgetId !== null || !siteKey) return Boolean(api);
        widgetId = api.render(host, { sitekey: siteKey, theme: 'light', size: 'flexible' });
        return true;
    }
    if (!renderWidget()) {
        const timer = setInterval(function () { if (renderWidget()) clearInterval(timer); }, 250);
        setTimeout(function () { clearInterval(timer); }, 15000);
    }

    message.addEventListener('input', function () {
        counter.textContent = count.format(message.value.length) + ' / ' + count.format(MAX_MESSAGE) + ' characters';
    });

    form.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (message.value.trim().length < 3) {
            setStatus('Please write a message.', 'error');
            message.focus();
            return;
        }
        if (email.value.trim() && !email.checkValidity()) {
            setStatus('Please check the email address, or leave it blank.', 'error');
            email.focus();
            return;
        }
        const api = getTurnstile();
        const token = api && widgetId !== null ? api.getResponse(widgetId) : '';
        if (!token) {
            setStatus('Please complete the spam check above the button, then send again.', 'error');
            return;
        }
        if (!endpoint) {
            setStatus('Feedback is not available at the moment. Please try again later.', 'error');
            return;
        }

        submit.disabled = true;
        setStatus('Sending…', 'pending');
        try {
            const response = await request(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    name: form.elements.name.value,
                    email: email.value,
                    message: message.value,
                    turnstileToken: token
                })
            });
            let body = null;
            try {
                body = await response.json();
            } catch (error) {
                body = null;
            }
            if (response.ok && body && body.ok === true) {
                form.reset();
                counter.textContent = '0 / ' + count.format(MAX_MESSAGE) + ' characters';
                setStatus('Thank you. Your message has been sent.', 'success');
            } else {
                setStatus(body && typeof body.error === 'string'
                    ? body.error
                    : 'Your message could not be sent. Please try again later.', 'error');
            }
        } catch (error) {
            setStatus('Your message could not be sent. Please check your connection and try again.', 'error');
        } finally {
            submit.disabled = false;
            // A Turnstile token is single-use: issue a fresh challenge for any further message.
            if (api && widgetId !== null) api.reset(widgetId);
        }
    });

    return { endpoint: endpoint };
}

