function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

export function absoluteChange(current, baseline) {
    if (!isFiniteNumber(current) || !isFiniteNumber(baseline)) return null;
    return current - baseline;
}

export function percentageChange(current, baseline) {
    if (!isFiniteNumber(current) || !isFiniteNumber(baseline) || baseline === 0) return null;
    return ((current - baseline) / baseline) * 100;
}

// Inputs are expressed in percentage points; the result is in basis points.
export function basisPointChange(currentPercent, baselinePercent) {
    if (!isFiniteNumber(currentPercent) || !isFiniteNumber(baselinePercent)) return null;
    return Number(((currentPercent - baselinePercent) * 100).toFixed(8));
}

// Inputs are percentage-point yields; the result is the long-minus-short spread in basis points.
export function yieldSpread(longYieldPercent, shortYieldPercent) {
    return basisPointChange(longYieldPercent, shortYieldPercent);
}
