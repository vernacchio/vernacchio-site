// Simple linear regression by ordinary least squares (ROADMAP.md M3.3; DECISIONS.md D-021).
// Pure functions, no DOM. Validated against statsmodels OLS and scipy.stats.t
// (test/fixtures/analytics).
//
// Model: y = α + β·x + ε. OLS chooses α and β to minimise the sum of squared
// residuals. The standard errors are the conventional (non-robust) ones: they assume
// a linear relationship, x unrelated to the errors, and errors with constant variance
// that are uncorrelated with each other. Robust (heteroskedasticity- and
// autocorrelation-consistent) standard errors belong to M3.4.

// ---- Student t distribution ------------------------------------------------------

// ln Γ(z) for z > 0 (Lanczos approximation, g = 7, n = 9; relative error ~1e-15).
const LANCZOS = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6, 1.5056327351493116e-7
];
function logGamma(z) {
    if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
    const shifted = z - 1;
    let sum = LANCZOS[0];
    for (let index = 1; index < 9; index += 1) sum += LANCZOS[index] / (shifted + index);
    const t = shifted + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(sum);
}

// Continued fraction for the incomplete beta function (modified Lentz's method).
function betaContinuedFraction(x, a, b) {
    const TINY = 1e-300;
    let c = 1;
    let d = 1 - ((a + b) * x) / (a + 1);
    if (Math.abs(d) < TINY) d = TINY;
    d = 1 / d;
    let result = d;
    for (let m = 1; m <= 10000; m += 1) {
        const m2 = 2 * m;
        let step = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
        d = 1 + step * d;
        if (Math.abs(d) < TINY) d = TINY;
        c = 1 + step / c;
        if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d;
        result *= d * c;
        step = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
        d = 1 + step * d;
        if (Math.abs(d) < TINY) d = TINY;
        c = 1 + step / c;
        if (Math.abs(c) < TINY) c = TINY;
        d = 1 / d;
        const delta = d * c;
        result *= delta;
        if (Math.abs(delta - 1) < 1e-16) break;
    }
    return result;
}

// Regularised incomplete beta function I_x(a, b).
function incompleteBeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
    // The continued fraction converges quickly for x < (a + 1) / (a + b + 2); otherwise use the symmetry.
    if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(x, a, b)) / a;
    return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

// P(|T| ≥ |t|) for T ~ Student t with df degrees of freedom: the two-sided p-value.
export function studentTTwoSided(t, df) {
    if (!Number.isFinite(t)) return Number.isNaN(t) ? NaN : 0;
    return incompleteBeta(df / (df + t * t), df / 2, 0.5);
}

// P(T ≤ t).
export function studentTCdf(t, df) {
    const tail = studentTTwoSided(t, df) / 2;
    return t >= 0 ? 1 - tail : tail;
}

// The p-quantile of the t distribution (0 < p < 1), by bisection on the CDF.
export function studentTQuantile(p, df) {
    if (p === 0.5) return 0;
    if (p < 0.5) return -studentTQuantile(1 - p, df);
    // Two-sided tail probability that leaves 1 − p in the upper tail.
    const target = 2 * (1 - p);
    let low = 0;
    let high = 1;
    while (studentTTwoSided(high, df) > target) high *= 2;
    for (let step = 0; step < 200 && high - low > 1e-15 * high; step += 1) {
        const middle = (low + high) / 2;
        if (studentTTwoSided(middle, df) > target) low = middle; else high = middle;
    }
    return (low + high) / 2;
}

// ---- OLS -------------------------------------------------------------------------

function mean(values) {
    let sum = 0;
    for (let index = 0; index < values.length; index += 1) sum += values[index];
    return sum / values.length;
}

// Lag-1 autocorrelation of a series (as statsmodels acf): Σ (eₜ − ē)(eₜ₋₁ − ē) / Σ (eₜ − ē)².
export function lagOneAutocorrelation(values) {
    if (values.length < 3) return null;
    const average = mean(values);
    let numerator = 0;
    let denominator = 0;
    for (let index = 0; index < values.length; index += 1) {
        const deviation = values[index] - average;
        denominator += deviation * deviation;
        if (index) numerator += deviation * (values[index - 1] - average);
    }
    return denominator === 0 ? null : numerator / denominator;
}

function interval(estimate, standardError, critical) {
    return { lower: estimate - critical * standardError, upper: estimate + critical * standardError };
}

// Regression of y on x. Returns null with fewer than 3 pairs or when x does not vary.
// Every intermediate sum is returned so the page can show the calculation step by step.
export function ols(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 3) return null;
    const meanX = mean(x.slice(0, n));
    const meanY = mean(y.slice(0, n));
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (let index = 0; index < n; index += 1) {
        const dx = x[index] - meanX;
        const dy = y[index] - meanY;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }
    if (sxx === 0) return null;

    // The OLS estimates: β = Sxy / Sxx, and the line passes through (x̄, ȳ).
    const slope = sxy / sxx;
    const intercept = meanY - slope * meanX;
    const fitted = [];
    const residuals = [];
    let rss = 0;
    for (let index = 0; index < n; index += 1) {
        const value = intercept + slope * x[index];
        fitted.push(value);
        residuals.push(y[index] - value);
        rss += (y[index] - value) * (y[index] - value);
    }
    const df = n - 2;
    const tss = syy;
    // s² = RSS / (n − 2): the estimated variance of the errors.
    const residualSE = Math.sqrt(rss / df);
    const seSlope = residualSE / Math.sqrt(sxx);
    const seIntercept = residualSE * Math.sqrt(1 / n + (meanX * meanX) / sxx);
    const tCritical = studentTQuantile(0.975, df);
    const inference = function (estimate, standardError) {
        if (standardError === 0) return { t: null, p: null, ci: { lower: estimate, upper: estimate } };
        const t = estimate / standardError;
        return { t: t, p: studentTTwoSided(t, df), ci: interval(estimate, standardError, tCritical) };
    };
    const slopeInference = inference(slope, seSlope);
    const interceptInference = inference(intercept, seIntercept);
    return {
        n: n,
        df: df,
        meanX: meanX,
        meanY: meanY,
        sxx: sxx,
        sxy: sxy,
        syy: syy,
        slope: slope,
        intercept: intercept,
        fitted: fitted,
        residuals: residuals,
        rss: rss,
        tss: tss,
        r2: tss === 0 ? null : 1 - rss / tss,
        residualSE: residualSE,
        seSlope: seSlope,
        seIntercept: seIntercept,
        tSlope: slopeInference.t,
        tIntercept: interceptInference.t,
        pSlope: slopeInference.p,
        pIntercept: interceptInference.p,
        ciSlope: slopeInference.ci,
        ciIntercept: interceptInference.ci,
        tCritical: tCritical,
        // Sample standard deviations (n − 1): the "typical move" in each series.
        sdX: Math.sqrt(sxx / (n - 1)),
        sdY: Math.sqrt(syy / (n - 1)),
        residualAutocorrelation: lagOneAutocorrelation(residuals),
        explanatoryAutocorrelation: lagOneAutocorrelation(x.slice(0, n))
    };
}

// The same regression within each calendar year of the sample (by the period each change
// ends in). Years with fewer than minN changes get no line rather than an unreliable one.
// Returns [{ year, n, firstKey, lastKey, model }], model null when too few.
export function regressionByYear(keys, x, y, minN = 20) {
    const years = new Map();
    keys.forEach(function (key, index) {
        const year = key.slice(0, 4);
        if (!years.has(year)) years.set(year, { keys: [], x: [], y: [] });
        const entry = years.get(year);
        entry.keys.push(key);
        entry.x.push(x[index]);
        entry.y.push(y[index]);
    });
    return Array.from(years.entries()).map(function (pair) {
        const entry = pair[1];
        return {
            year: pair[0],
            n: entry.x.length,
            firstKey: entry.keys[0],
            lastKey: entry.keys[entry.keys.length - 1],
            model: entry.x.length >= minN ? ols(entry.x, entry.y) : null
        };
    });
}
