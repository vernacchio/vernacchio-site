(function () {
    const data = window.MARKETS_STOCK_PICKS;
    const quotes = window.MARKETS_STOCK_QUOTES || {};
    const select = document.querySelector('[data-featured-pick-select]');
    const emptyMessage = document.querySelector('[data-pick-empty]');
    const historyPanel = document.querySelector('[data-pick-history]');
    const historyList = document.querySelector('[data-history-list]');
    const historyEmpty = document.querySelector('[data-history-empty]');
    const thesisDialog = document.querySelector('[data-thesis-dialog]');

    if (!data || !Array.isArray(data.picks) || !select || !emptyMessage || !historyPanel || !historyList || !historyEmpty || !thesisDialog) {
        console.error('Stock picks dashboard is missing required data or page elements.');
        return;
    }

    const picks = data.picks;
    let featuredPick = picks.find(function (pick) {
        return pick.id === data.featuredPickId;
    }) || picks[0] || null;

    function formatPrice(value, currency) {
        if (!Number.isFinite(value)) return '—';
        return new Intl.NumberFormat('en-GB', {
            style: 'currency',
            currency: currency || 'USD',
            maximumFractionDigits: 2
        }).format(value);
    }

    function formatDate(value) {
        if (!value) return 'Date not set';
        const date = new Date(value + 'T00:00:00');
        if (Number.isNaN(date.getTime())) return 'Date not set';
        return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }

    function getQuote(pick) {
        const quote = quotes[pick.ticker];
        if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) return null;
        return quote;
    }

    function updateText(selector, value) {
        const element = document.querySelector(selector);
        if (element) element.textContent = value;
    }

    function updatePerformance(pick, quote) {
        const entryPrice = Number.isFinite(pick.entryPrice) && pick.entryPrice > 0 ? pick.entryPrice : null;
        const currency = pick.currency || (quote && quote.currency) || 'USD';
        const currentPrice = quote && quote.currency === currency ? quote.price : null;
        const change = entryPrice !== null && currentPrice !== null ? currentPrice - entryPrice : null;
        const percentage = change !== null ? (change / entryPrice) * 100 : null;

        return {
            entry: formatPrice(entryPrice, currency),
            current: formatPrice(currentPrice, currency),
            change: change === null ? '—' : (change > 0 ? '+' : '') + formatPrice(change, currency),
            percentage: percentage === null ? '—' : (percentage > 0 ? '+' : '') + percentage.toFixed(2) + '%',
            positive: percentage !== null && percentage >= 0
        };
    }

    function renderFeaturedPick() {
        const hasPick = Boolean(featuredPick);
        select.disabled = !picks.length;
        emptyMessage.hidden = hasPick;

        if (!hasPick) {
            updateText('[data-pick-name]', 'Your next conviction?');
            updateText('[data-pick-ticker]', 'Choose a pick to get started');
            updateText('[data-pick-current-price]', '—');
            updateText('[data-pick-quote-date]', 'Awaiting a market data feed');
            updateText('[data-pick-entry-price]', '—');
            updateText('[data-pick-entry-date]', 'Entry date not set');
            updateText('[data-pick-return]', '—');
            updateText('[data-pick-return-amount]', 'Price change · excludes dividends');
            return;
        }

        const quote = getQuote(featuredPick);
        const performance = updatePerformance(featuredPick, quote);
        const currencyMatches = quote && quote.currency === (featuredPick.currency || quote.currency);

        updateText('[data-pick-name]', featuredPick.name || featuredPick.ticker);
        updateText('[data-pick-ticker]', featuredPick.ticker || '');
        updateText('[data-pick-current-price]', performance.current);
        updateText('[data-pick-quote-date]', quote && currencyMatches ? 'As of ' + formatDate(quote.asOf) : 'Awaiting a market data feed');
        updateText('[data-pick-entry-price]', performance.entry);
        updateText('[data-pick-entry-date]', featuredPick.pickedAt ? 'Picked ' + formatDate(featuredPick.pickedAt) : 'Entry date not set');
        updateText('[data-pick-return]', performance.percentage);
        updateText('[data-pick-return-amount]', performance.change + ' · price change only');

        const returnCard = document.querySelector('[data-pick-return-card]');
        if (returnCard) {
            returnCard.classList.toggle('is-positive', performance.positive);
            returnCard.classList.toggle('is-negative', !performance.positive && performance.percentage !== '—');
        }

        renderHistory();
    }

    function renderHistory() {
        historyList.replaceChildren();
        const previousPicks = picks.filter(function (pick) {
            return pick.id !== (featuredPick && featuredPick.id);
        });

        historyEmpty.hidden = previousPicks.length > 0;
        previousPicks.forEach(function (pick) {
            const quote = getQuote(pick);
            const performance = updatePerformance(pick, quote);
            const card = document.createElement('article');
            card.className = 'stock-pick__history-card';

            const heading = document.createElement('div');
            heading.className = 'stock-pick__history-card-heading';
            const name = document.createElement('h4');
            name.textContent = pick.name || pick.ticker;
            const ticker = document.createElement('span');
            ticker.textContent = pick.ticker || '';
            heading.append(name, ticker);

            const date = document.createElement('p');
            date.className = 'stock-pick__history-date';
            date.textContent = 'Picked ' + formatDate(pick.pickedAt);

            const stats = document.createElement('div');
            stats.className = 'stock-pick__history-stats';
            [
                ['Entry', performance.entry],
                ['Now', performance.current],
                ['Return', performance.percentage]
            ].forEach(function (item) {
                const stat = document.createElement('p');
                const label = document.createElement('span');
                const value = document.createElement('strong');
                label.textContent = item[0];
                value.textContent = item[1];
                stat.append(label, value);
                stats.appendChild(stat);
            });

            card.append(heading, date, stats);
            historyList.appendChild(card);
        });
    }

    picks.forEach(function (pick) {
        const option = document.createElement('option');
        option.value = pick.id;
        option.textContent = (pick.name || pick.ticker) + (pick.ticker ? ' · ' + pick.ticker : '');
        select.appendChild(option);
    });

    if (featuredPick) {
        select.value = featuredPick.id;
    }

    select.addEventListener('change', function () {
        featuredPick = picks.find(function (pick) {
            return pick.id === select.value;
        }) || null;
        renderFeaturedPick();
    });

    const historyToggle = document.querySelector('[data-history-toggle]');
    if (historyToggle) {
        historyToggle.addEventListener('click', function () {
            const isExpanded = historyToggle.getAttribute('aria-expanded') === 'true';
            historyToggle.setAttribute('aria-expanded', String(!isExpanded));
            historyPanel.hidden = isExpanded;
            historyToggle.textContent = isExpanded ? 'Browse previous picks' : 'Hide previous picks';
        });
    }

    const thesisOpen = document.querySelector('[data-thesis-open]');
    const thesisClose = document.querySelector('[data-thesis-close]');
    if (thesisOpen) {
        thesisOpen.addEventListener('click', function () {
            updateText('[data-thesis-title]', featuredPick ? (featuredPick.name || featuredPick.ticker) : 'No pick selected yet');
            updateText('[data-thesis-meta]', featuredPick
                ? (featuredPick.ticker || '') + (featuredPick.pickedAt ? ' · Picked ' + formatDate(featuredPick.pickedAt) : '')
                : '');
            updateText('[data-thesis-body]', featuredPick && featuredPick.thesis
                ? featuredPick.thesis
                : 'No reasoning has been added yet. Add a thesis to the stock-picks data file to share the thinking behind this idea.');
            thesisDialog.showModal();
        });
    }

    if (thesisClose) {
        thesisClose.addEventListener('click', function () {
            thesisDialog.close();
        });
    }

    renderFeaturedPick();
})();
