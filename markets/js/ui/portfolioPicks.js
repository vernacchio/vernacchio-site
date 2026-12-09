// Theo's Portfolio Picks placeholder (ROADMAP.md Part B, W-08). Until picks are
// published (M5) the sidebar opens a dialog explaining that the portfolio is still
// being selected. It shows no tickers, prices or performance.
export function setupPortfolioPicks(root = document) {
    const trigger = root.querySelector('[data-portfolio-open]');
    const dialog = root.querySelector('[data-portfolio-dialog]');
    if (!trigger || !dialog) return null;

    const close = dialog.querySelector('[data-portfolio-close]');

    function open() {
        if (typeof dialog.showModal === 'function') {
            dialog.showModal();
        } else {
            dialog.setAttribute('open', '');
        }
        if (close) close.focus();
    }

    function shut() {
        if (typeof dialog.close === 'function') {
            dialog.close();
        } else {
            dialog.removeAttribute('open');
        }
    }

    trigger.addEventListener('click', open);
    if (close) close.addEventListener('click', shut);
    // A click on the backdrop lands on the dialog element itself.
    dialog.addEventListener('click', function (event) {
        if (event.target === dialog) shut();
    });
    // Escape closes a modal dialog natively; either way, focus returns to the trigger.
    dialog.addEventListener('close', function () { trigger.focus(); });

    return { open: open, close: shut };
}
