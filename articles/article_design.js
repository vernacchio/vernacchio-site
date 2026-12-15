document.addEventListener('DOMContentLoaded', async function () {
    const root = document.getElementById('article-design-root');
    if (!root) return;

    try {
        const response = await fetch('./article_design.html');
        if (!response.ok) {
            throw new Error('Could not load article design partial.');
        }

        root.innerHTML = await response.text();
        // The navigation arrives after the site script has run, so wire its menu here.
        const toggle = root.querySelector('#mobile-menu');
        const links = root.querySelector('.navbar__menu');
        if (toggle && links && window.wireMobileMenu) {
            window.wireMobileMenu(toggle, links);
        } else if (toggle && links) {
            toggle.addEventListener('click', function () {
                toggle.classList.toggle('is-active');
                links.classList.toggle('active');
                toggle.setAttribute('aria-expanded', links.classList.contains('active') ? 'true' : 'false');
            });
        }
    } catch (error) {
        console.error(error);
    }

    // The site footer, as on the homepage, with the Feedback link.
    if (!document.querySelector('.site-footer')) {
        const footer = document.createElement('footer');
        footer.className = 'site-footer';
        footer.innerHTML = '<a href="/">Vernacch.io</a>'
            + '<span>Independent market research and macro commentary.</span>'
            + '<a href="/contact/">Feedback</a>';
        document.body.appendChild(footer);
    }
});
