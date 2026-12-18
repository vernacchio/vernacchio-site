(function () {
    const head = document.head;

    function ensureMeta(name, content, useProperty) {
        const selector = useProperty
            ? 'meta[property="' + name + '"]'
            : 'meta[name="' + name + '"]';
        let meta = head.querySelector(selector);

        if (!meta) {
            meta = document.createElement('meta');
            if (useProperty) {
                meta.setAttribute('property', name);
            } else {
                meta.setAttribute('name', name);
            }
            head.appendChild(meta);
        }

        meta.setAttribute('content', content);
    }

    // The same icon set as every other page (DECISIONS.md D-035): the SVG master, the ICO
    // fallback, the Apple touch icon and the manifest that lists the Android icons.
    function ensureLink(rel, href, attributes) {
        const selector = 'link[rel="' + rel + '"][href="' + href + '"]';
        if (head.querySelector(selector)) return;
        const link = document.createElement('link');
        link.setAttribute('rel', rel);
        link.setAttribute('href', href);
        Object.keys(attributes || {}).forEach(function (name) { link.setAttribute(name, attributes[name]); });
        head.appendChild(link);
    }

    ensureLink('icon', '/favicon.ico', { sizes: '32x32' });
    ensureLink('icon', '/images/favicon.svg', { type: 'image/svg+xml' });
    ensureLink('apple-touch-icon', '/images/apple-touch-icon.png');
    ensureLink('manifest', '/site.webmanifest');

    ensureMeta('og:title', document.title || 'Vernacch.io', true);
    ensureMeta(
        'og:description',
        'A Student-Led Equity Research Publication: Breaking down events on a Macro and Micro level',
        true
    );
    ensureMeta('og:image', 'https://vernacchio.live/images/vernacchio-preview.png', true);
    ensureMeta('og:image:width', '512', true);
    ensureMeta('og:image:height', '512', true);
    ensureMeta('og:url', 'https://vernacchio.live', true);
    ensureMeta('og:type', 'website', true);
    ensureMeta('twitter:card', 'summary', false);
})();
