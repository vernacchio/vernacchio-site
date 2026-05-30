document.addEventListener('DOMContentLoaded', async function () {
    const root = document.getElementById('article-design-root');
    if (!root) return;

    try {
        const response = await fetch('./article_design.html');
        if (!response.ok) {
            throw new Error('Could not load article design partial.');
        }

        root.innerHTML = await response.text();
    } catch (error) {
        console.error(error);
    }
});
