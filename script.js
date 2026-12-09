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
        signupForm.addEventListener('submit', async function (event) {
            event.preventDefault();
            const emailInput = document.getElementById('signup-email');
            if (!emailInput || !emailInput.value.trim()) {
                return;
            }

            const endpoint = window.BREVO_SIGNUP_URL || signupForm.dataset.signupEndpoint || '';

            if (!endpoint) {
                if (successText) {
                    successText.textContent = 'Add your Brevo signup form URL to enable email capture.';
                }
                return;
            }

            try {
                const payload = new URLSearchParams({ email: emailInput.value.trim() }).toString();
                await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
                    },
                    body: payload
                });

                if (successText) {
                    successText.textContent = 'Thanks! Looking forward to sharing publication updates with you';
                }
                signupForm.reset();
            } catch (error) {
                if (successText) {
                    successText.textContent = 'Your sign-up is ready to connect; add the Brevo form URL to activate it.';
                }
            }
        });
    }
}
