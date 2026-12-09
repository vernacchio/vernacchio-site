const menu = document.querySelector('#mobile-menu');
const menuLinks = document.querySelector('.navbar__menu');

if (menu && menuLinks) {
    menu.addEventListener('click', function () {
        menu.classList.toggle('is-active');
        menuLinks.classList.toggle('active');
        menu.setAttribute('aria-expanded', menuLinks.classList.contains('active') ? 'true' : 'false');
    });
}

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
        const FAILURE = 'Sorry, your sign-up could not be completed. Please try again in a moment.';

        function setMessage(text, state) {
            if (!successText) return;
            successText.textContent = text;
            successText.dataset.state = state;
        }

        // The only sign-up handler (ROADMAP.md Part B, W-10). It posts to the Brevo form the
        // same way Brevo's own embed does: multipart fields EMAIL, the empty honeypot
        // email_address_check and locale, to the form URL with ?isAjax=1. Brevo allows
        // the vernacchio.live origin, so its JSON reply ({ success, message }) is read and
        // the visitor is told what actually happened.
        signupForm.addEventListener('submit', async function (event) {
            event.preventDefault();
            const emailInput = document.getElementById('signup-email');
            const email = emailInput ? emailInput.value.trim() : '';
            if (!email || (emailInput.checkValidity && !emailInput.checkValidity())) {
                setMessage('Please enter a valid email address.', 'error');
                return;
            }

            const endpoint = window.BREVO_SIGNUP_URL || signupForm.dataset.signupEndpoint || '';
            if (!endpoint) {
                setMessage('Sign-up is temporarily unavailable. Please try again later.', 'error');
                return;
            }

            const payload = new FormData();
            payload.append('EMAIL', email);
            payload.append('email_address_check', '');
            payload.append('locale', 'en');

            if (submitButton) submitButton.disabled = true;
            setMessage('Signing you up…', 'pending');
            try {
                const url = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'isAjax=1';
                const response = await fetch(url, { method: 'POST', body: payload });
                let result = null;
                try {
                    result = await response.json();
                } catch (error) {
                    result = null;
                }
                if (response.ok && result && result.success === true) {
                    setMessage('Thank you for subscribing. Look out for the next publication in your inbox.', 'success');
                    signupForm.reset();
                } else {
                    setMessage(FAILURE, 'error');
                }
            } catch (error) {
                setMessage(FAILURE, 'error');
            } finally {
                if (submitButton) submitButton.disabled = false;
            }
        });
    }
}
