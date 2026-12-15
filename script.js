// Mobile menu: the toggle opens and closes it; choosing a link or pressing Escape closes it.
// Article pages insert their header later, so they call window.wireMobileMenu themselves.
function wireMobileMenu(toggle, links) {
    if (!toggle || !links || toggle.dataset.menuWired) return;
    toggle.dataset.menuWired = 'true';
    const setOpen = function (open) {
        toggle.classList.toggle('is-active', open);
        links.classList.toggle('active', open);
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    toggle.addEventListener('click', function () { setOpen(!links.classList.contains('active')); });
    links.addEventListener('click', function (event) {
        if (event.target.closest('a')) setOpen(false);
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && links.classList.contains('active')) {
            setOpen(false);
            toggle.focus();
        }
    });
}

window.wireMobileMenu = wireMobileMenu;
wireMobileMenu(document.querySelector('#mobile-menu'), document.querySelector('.navbar__menu'));

// Duplicate the logo track only when the rotating logos block exists.
const rotatingTrack = document.querySelector('.rotating-logos__track');
const rotatingContainer = document.querySelector('.rotating-logos');

if (rotatingTrack && rotatingContainer) {
    const logos = rotatingTrack.cloneNode(true);
    rotatingContainer.appendChild(logos);
}

const modal = document.getElementById('signup-modal');
const openSignupButtons = document.querySelectorAll('[data-signup-trigger]');

if (modal && openSignupButtons.length) {
    const closeButtons = modal.querySelectorAll('[data-close-signup]');
    const signupForm = document.getElementById('signup-form');
    const successText = document.querySelector('.signup-modal__success');

    function openSignupModal() {
        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        const emailInput = document.getElementById('signup-email');
        if (emailInput) {
            setTimeout(() => emailInput.focus(), 100);
        }
    }

    function closeSignupModal() {
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
        if (signupForm) {
            signupForm.reset();
        }
        if (successText) {
            successText.textContent = '';
        }
    }

    openSignupButtons.forEach((button) => {
        button.addEventListener('click', function (event) {
            event.preventDefault();
            openSignupModal();
        });
    });

    closeButtons.forEach((button) => {
        button.addEventListener('click', closeSignupModal);
    });

    // Links from other pages (for example the article navigation) open the modal via /#signup.
    if (window.location.hash === '#signup') {
        openSignupModal();
    }

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && modal.classList.contains('is-open')) {
            closeSignupModal();
        }
    });

    if (signupForm) {
        const submitButton = signupForm.querySelector('[type="submit"]');
        const FAILURE = 'Sorry, your subscription could not be completed. Please try again in a moment.';
        const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
        // Cloudflare's published always-pass test key, used on localhost only:
        // the real widget accepts only its registered hostnames.
        const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';
        const isLocal = LOCAL_HOSTS.indexOf(window.location.hostname) !== -1;
        let widgetId = null;
        let turnstileLoading = null;

        function metaContent(name) {
            const meta = document.querySelector('meta[name="' + name + '"]');
            return meta ? meta.content.trim() : '';
        }

        // The Worker's /api/subscribe. On localhost only, ?api= (the local Worker's
        // market-data URL, as on the dashboard) points sign-ups at the same Worker.
        function newsletterEndpoint() {
            if (isLocal) {
                const override = new URLSearchParams(window.location.search).get('api');
                if (override && /^https?:\/\//.test(override)) return new URL('/api/subscribe', override).href;
            }
            return metaContent('newsletter-endpoint');
        }

        function setMessage(text, state) {
            if (!successText) return;
            successText.textContent = text;
            successText.dataset.state = state;
        }

        // Turnstile loads only when the sign-up box is first opened.
        function loadTurnstile() {
            if (window.turnstile) return Promise.resolve(window.turnstile);
            if (!turnstileLoading) {
                turnstileLoading = new Promise(function (resolve, reject) {
                    const script = document.createElement('script');
                    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
                    script.async = true;
                    script.onload = function () { resolve(window.turnstile); };
                    script.onerror = function () { turnstileLoading = null; reject(new Error('Turnstile did not load')); };
                    document.head.appendChild(script);
                });
            }
            return turnstileLoading;
        }

        function renderTurnstile() {
            const host = signupForm.querySelector('[data-signup-turnstile]');
            const siteKey = isLocal ? TURNSTILE_TEST_SITE_KEY : metaContent('turnstile-site-key');
            if (!host || !siteKey || widgetId !== null) return;
            loadTurnstile().then(function (api) {
                if (api && widgetId === null) widgetId = api.render(host, { sitekey: siteKey, theme: 'light', size: 'flexible' });
            }).catch(function () {
                setMessage('The spam check could not load. Please refresh the page and try again.', 'error');
            });
        }

        openSignupButtons.forEach(function (button) { button.addEventListener('click', renderTurnstile); });
        if (modal.classList.contains('is-open')) renderTurnstile();

        // The only sign-up handler (ROADMAP.md Part B, W-10; DECISIONS.md D-025). It posts
        // { email, turnstileToken } to the Worker, which adds the address to the Brevo
        // newsletter list (single opt-in). Success is shown only when the Worker confirms
        // that Brevo has the contact on the list.
        signupForm.addEventListener('submit', async function (event) {
            event.preventDefault();
            const emailInput = document.getElementById('signup-email');
            const email = emailInput ? emailInput.value.trim() : '';
            if (!email || (emailInput.checkValidity && !emailInput.checkValidity())) {
                setMessage('Please enter a valid email address.', 'error');
                return;
            }
            const endpoint = newsletterEndpoint();
            if (!endpoint) {
                setMessage('Sign-up is temporarily unavailable. Please try again later.', 'error');
                return;
            }
            const api = window.turnstile;
            const token = api && widgetId !== null ? api.getResponse(widgetId) : '';
            if (!token) {
                setMessage('Please wait for the spam check to finish, then try again.', 'error');
                return;
            }

            if (submitButton) submitButton.disabled = true;
            setMessage('Subscribing…', 'pending');
            try {
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({ email: email, turnstileToken: token })
                });
                let result = null;
                try {
                    result = await response.json();
                } catch (error) {
                    result = null;
                }
                if (response.ok && result && result.ok === true) {
                    setMessage(result.status === 'already-subscribed'
                        ? 'You are already subscribed. Thank you.'
                        : 'You are subscribed. Thank you.', 'success');
                    signupForm.reset();
                } else {
                    setMessage(result && typeof result.error === 'string' ? result.error : FAILURE, 'error');
                }
            } catch (error) {
                setMessage(FAILURE, 'error');
            } finally {
                if (submitButton) submitButton.disabled = false;
                // A Turnstile token is single-use.
                if (api && widgetId !== null) api.reset(widgetId);
            }
        });
    }
}
