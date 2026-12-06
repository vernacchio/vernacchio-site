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

    function ensureFavicon(size) {
        const href = '../images/favicon-' + size + '.png';
        let link = head.querySelector('link[rel="icon"][sizes="' + size + 'x' + size + '"]');

        if (!link) {
            link = document.createElement('link');
            link.setAttribute('rel', 'icon');
            link.setAttribute('type', 'image/png');
            link.setAttribute('sizes', size + 'x' + size);
            head.appendChild(link);
        }

        link.setAttribute('href', href);
    }

    ['16', '32', '48', '96', '144', '192', '512'].forEach(ensureFavicon);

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
