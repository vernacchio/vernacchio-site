// Why a pair of series might be regressed on each other (ROADMAP.md M3.3: worked examples
// explain why the variables were chosen). Only pairs with a recognised Markets-desk
// rationale get one; mechanical links (one series built from the other) are flagged;
// anything else gets an honest generic note rather than an invented story.

const TREASURIES = ['us2y', 'us5y', 'us10y', 'us30y'];
const DOLLAR_FX = ['eurusd', 'gbpusd', 'usdjpy'];
const OIL = ['wti', 'brent'];
// Curve spreads and the yields they are built from (registry: longId minus shortId).
const SPREADS = Object.freeze({
    us2s10s: { name: '2s10s', long: 'us10y', short: 'us2y', longName: '10-year', shortName: '2-year' },
    us5s30s: { name: '5s30s', long: 'us30y', short: 'us5y', longName: '30-year', shortName: '5-year' }
});
const INFLATION_TRIAD = ['us10y', 'us10yreal', 'us10ybe'];

function both(a, b, group) {
    return group.indexOf(a) >= 0 && group.indexOf(b) >= 0;
}

function oneEach(a, b, groupA, groupB) {
    return (groupA.indexOf(a) >= 0 && groupB.indexOf(b) >= 0) || (groupA.indexOf(b) >= 0 && groupB.indexOf(a) >= 0);
}

// { text, mechanical } for the pair, whichever is y and which is x.
export function pairRationale(a, b) {
    if (both(a, b, TREASURIES)) {
        return { mechanical: false, text: 'Two points on the US Treasury curve. Rates desks estimate how many basis points one maturity has moved per basis point in another '
            + '(a “curve beta”) to see whether moves have come mainly from the front end, which tracks expected Federal Reserve policy, or from the long end, '
            + 'which also reflects growth, inflation and the term premium, and to size curve trades and hedges.' };
    }
    const spreadId = SPREADS[a] ? a : SPREADS[b] ? b : null;
    if (spreadId) {
        const spread = SPREADS[spreadId];
        const other = spreadId === a ? b : a;
        if (other === spread.long || other === spread.short) {
            return { mechanical: true, text: 'Partly mechanical: ' + spread.name + ' is the ' + spread.longName + ' yield minus the ' + spread.shortName
                + ' yield, so its change equals the change in the ' + spread.longName + ' minus the change in the ' + spread.shortName
                + '. Part of any relationship is arithmetic. Rates desks still study it, to see whether the curve has tended to steepen or flatten when yields rise, '
                + 'but read it as a description of how the curve moves, not as one series driving the other.' };
        }
        if (SPREADS[other] || TREASURIES.indexOf(other) >= 0) {
            return { mechanical: false, text: 'The slope of the Treasury curve against another rates series. Rates desks study how the curve’s slope moves with the level of yields '
                + 'and with other parts of the curve; both respond to the same news about policy, growth, inflation and the term premium.' };
        }
    }
    if (both(a, b, INFLATION_TRIAD)) {
        return { mechanical: true, text: 'Partly mechanical: the 10-year breakeven is the 10-year nominal yield minus the 10-year TIPS (real) yield, so the three are tied by arithmetic. '
            + 'Desks use the split to ask whether a move in nominal yields came from real yields, often linked to growth and policy, or from inflation compensation.' };
    }
    if (oneEach(a, b, DOLLAR_FX.concat(['usdbroad']), TREASURIES.concat(['us10yreal']))) {
        return { mechanical: false, text: 'Rates and FX desks watch how the dollar responds to US yields, especially the 2-year, which tracks expected Federal Reserve policy: '
            + 'higher US yields relative to those abroad tend to make dollar assets more attractive. This model uses the US yield alone, not a rate differential, '
            + 'so it leaves out the other country’s yields and central bank, and also growth expectations, risk premia, capital flows, positioning, liquidity and central-bank communication.' };
    }
    if (oneEach(a, b, DOLLAR_FX, ['usdbroad'])) {
        return { mechanical: true, text: 'Partly mechanical: the broad dollar index is a trade-weighted average of the dollar against many currencies, including the euro, '
            + 'the pound and the yen, so it contains part of the other series by construction. A close fit is expected and says little about cause.' };
    }
    if (both(a, b, DOLLAR_FX)) {
        return { mechanical: false, text: 'Both are exchange rates against the US dollar, so they share the dollar leg: much of their co-movement can reflect broad dollar moves '
            + 'rather than anything specific to either currency. Check the quotations before reading the sign.' };
    }
    if (both(a, b, OIL)) {
        return { mechanical: false, text: 'Two crude-oil benchmarks driven largely by the same global supply and demand; commodity desks trade the spread between them. '
            + 'A close relationship is expected from the common driver.' };
    }
    if (oneEach(a, b, OIL, ['us10ybe'])) {
        return { mechanical: false, text: 'Inflation desks watch how breakeven inflation moves with oil, because energy prices feed directly into headline inflation '
            + 'and can shift inflation expectations.' };
    }
    if (oneEach(a, b, OIL, ['usdbroad'])) {
        return { mechanical: false, text: 'Oil is priced in dollars, and cross-asset desks watch how the dollar and commodity prices move together. '
            + 'The relationship should not be assumed to be stable; compare the years in the table below.' };
    }
    return { mechanical: false, generic: true, text: 'No standard desk rationale is offered here for this pair. The tool will still fit a line, but a relationship found '
        + 'without a prior reason to expect one deserves extra scepticism: with many pairs and periods to try, some will look significant by chance.' };
}

// Worked examples, each a complete Analysis-page query (ROADMAP.md M3.3).
export const WORKED_EXAMPLES = Object.freeze([
    { query: '?s=us2y,usdjpy&p=5y&f=w&t=levels', label: 'USD/JPY on the US 2-year yield (weekly, 5 years): rates and FX' },
    { query: '?s=us2y,us10y&p=5y&f=w&t=levels', label: 'US 10-year on US 2-year yields (weekly, 5 years): a curve beta' },
    { query: '?s=us10y,usdbroad&p=10y&f=d&t=levels', label: 'Broad dollar on the US 10-year yield (daily, 10 years): significant but small' }
]);
