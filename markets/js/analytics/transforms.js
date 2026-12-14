// Transformations for analysis (ROADMAP.md M3.1; DECISIONS.md D-021). Pure functions.
//
// Rates (yields and spreads) are compared through changes in basis points; prices
// (FX, the dollar index, oil) through percentage or log returns, or rebased to 100.
// Every change is between consecutive aligned observations, so a change series has
// one fewer value than the levels it comes from.

const RATE_UNITS = new Set(['percent', 'basis-points']);

// 'rate' for yields and spreads, 'price' for everything else.
export function seriesKind(unit) {
    return RATE_UNITS.has(unit) ? 'rate' : 'price';
}

// Change in basis points between consecutive values. A percent level moving from
// 4.10 to 4.15 is +5 bp; a basis-point spread moving from 20 to 25 is +5 bp.
export function basisPointChanges(values, unit) {
    const factor = unit === 'percent' ? 100 : 1;
    const changes = [];
    for (let index = 1; index < values.length; index += 1) {
        changes.push((values[index] - values[index - 1]) * factor);
    }
    return changes;
}

// Simple return in per cent: 100 × (p_t / p_{t−1} − 1).
export function percentReturns(values) {
    const returns = [];
    for (let index = 1; index < values.length; index += 1) {
        returns.push(100 * (values[index] / values[index - 1] - 1));
    }
    return returns;
}

// Log return in per cent (log points): 100 × ln(p_t / p_{t−1}).
export function logReturns(values) {
    const returns = [];
    for (let index = 1; index < values.length; index += 1) {
        returns.push(100 * Math.log(values[index] / values[index - 1]));
    }
    return returns;
}

// Rebases a level series so its first value is 100.
export function rebase(values, base = 100) {
    if (!values.length) return [];
    const first = values[0];
    return values.map(function (value) { return (value / first) * base; });
}

// The change appropriate to a series: bp changes for rates, percentage returns for prices.
export function changesFor(values, unit) {
    return seriesKind(unit) === 'rate' ? basisPointChanges(values, unit) : percentReturns(values);
}
