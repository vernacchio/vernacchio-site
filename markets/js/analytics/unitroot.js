// Unit-root testing (ROADMAP.md M8, topic 4): the augmented Dickey–Fuller (ADF) test, computed as
// statsmodels.tsa.stattools.adfuller computes it, with MacKinnon's approximate p-values (1994,
// 2010 tables) and finite-sample critical values (2010). Validated against statsmodels
// (test/fixtures/analytics/unitroot-reference.json). Pure functions, no DOM.
//
// The regression, for a series y_t with m lagged differences:
//   Δy_t = α [+ δ t] + γ y_{t−1} + θ_1 Δy_{t−1} + … + θ_m Δy_{t−m} + ε_t
// H0: γ = 0 (a unit root); H1: γ < 0 (stationary around a constant, or a trend). The statistic is
// the ordinary t-ratio of γ̂, but under H0 it follows the Dickey–Fuller distribution, not a t.

// The standard normal cumulative distribution, to double precision: West (2005), "Better
// approximations to cumulative normal functions", after Hart (1968), algorithm 5666.
export function normalCdf(x) {
    const z = Math.abs(x);
    let tail;
    if (z > 37) {
        tail = 0;
    } else {
        const exponential = Math.exp(-z * z / 2);
        if (z < 7.07106781186547) {
            let numerator = 3.52624965998911e-2 * z + 0.700383064443688;
            numerator = numerator * z + 6.37396220353165;
            numerator = numerator * z + 33.912866078383;
            numerator = numerator * z + 112.079291497871;
            numerator = numerator * z + 221.213596169931;
            numerator = numerator * z + 220.206867912376;
            let denominator = 8.83883476483184e-2 * z + 1.75566716318264;
            denominator = denominator * z + 16.064177579207;
            denominator = denominator * z + 86.7807322029461;
            denominator = denominator * z + 296.564248779674;
            denominator = denominator * z + 637.333633378831;
            denominator = denominator * z + 793.826512519948;
            denominator = denominator * z + 440.413735824752;
            tail = exponential * numerator / denominator;
        } else {
            let fraction = z + 0.65;
            fraction = z + 4 / fraction;
            fraction = z + 3 / fraction;
            fraction = z + 2 / fraction;
            fraction = z + 1 / fraction;
            tail = exponential / fraction / 2.506628274631;
        }
    }
    return x > 0 ? 1 - tail : tail;
}

// Least squares by Householder QR, which stays accurate when columns differ greatly in scale (a
// price level beside a time trend). columns: k arrays of length n. Returns the coefficients, their
// standard errors, the residual sum of squares and n, or null if the columns are linearly dependent.
export function leastSquares(y, columns) {
    const n = y.length;
    const k = columns.length;
    if (n <= k) return null;
    const a = columns.map(function (column) { return Float64Array.from(column); });
    const b = Float64Array.from(y);
    const diagonal = new Float64Array(k);
    for (let j = 0; j < k; j += 1) {
        const column = a[j];
        let scale = 0;
        for (let i = 0; i < n; i += 1) scale = Math.max(scale, Math.abs(column[i]));
        let norm = 0;
        for (let i = j; i < n; i += 1) norm += column[i] * column[i];
        norm = Math.sqrt(norm);
        if (!(norm > 1e-12 * Math.max(scale, 1e-300))) return null;
        const alpha = column[j] > 0 ? -norm : norm;
        column[j] -= alpha;
        let vv = 0;
        for (let i = j; i < n; i += 1) vv += column[i] * column[i];
        const reflect = function (target) {
            let s = 0;
            for (let i = j; i < n; i += 1) s += column[i] * target[i];
            const f = 2 * s / vv;
            for (let i = j; i < n; i += 1) target[i] -= f * column[i];
        };
        for (let c = j + 1; c < k; c += 1) reflect(a[c]);
        reflect(b);
        diagonal[j] = alpha;
    }
    // R is upper triangular: R[j][j] = diagonal[j], R[j][c] = a[c][j] for c > j.
    const r = function (row, col) { return row === col ? diagonal[row] : a[col][row]; };
    const beta = new Float64Array(k);
    for (let j = k - 1; j >= 0; j -= 1) {
        let s = b[j];
        for (let c = j + 1; c < k; c += 1) s -= r(j, c) * beta[c];
        beta[j] = s / r(j, j);
    }
    let rss = 0;
    for (let i = k; i < n; i += 1) rss += b[i] * b[i];
    // (X'X)^{-1} = R^{-1} R^{-T}: the diagonal is the squared row norms of R^{-1}.
    const inverse = [];
    for (let j = 0; j < k; j += 1) inverse.push(new Float64Array(k));
    for (let col = k - 1; col >= 0; col -= 1) {
        inverse[col][col] = 1 / r(col, col);
        for (let row = col - 1; row >= 0; row -= 1) {
            let s = 0;
            for (let m = row + 1; m <= col; m += 1) s += r(row, m) * inverse[m][col];
            inverse[row][col] = -s / r(row, row);
        }
    }
    const sigma2 = rss / (n - k);
    const se = new Float64Array(k);
    for (let j = 0; j < k; j += 1) {
        let s = 0;
        for (let c = j; c < k; c += 1) s += inverse[j][c] * inverse[j][c];
        se[j] = Math.sqrt(sigma2 * s);
    }
    return { beta: Array.from(beta), se: Array.from(se), rss: rss, n: n, k: k };
}

// MacKinnon (1994) response surfaces for the p-value of one series (N = 1), as in statsmodels
// (adfvalues.py): below `star` the small-p polynomial applies, above it the large-p one, and the
// result is Φ(polynomial(τ)). Outside [min, max] the p-value is 0 or 1.
const P_TABLES = Object.freeze({
    c: { max: 2.74, min: -18.83, star: -1.61, small: [2.1659, 1.4412, 0.038269], large: [1.7339, 0.93202, -0.12745, -0.010368] },
    ct: { max: 0.7, min: -16.18, star: -2.89, small: [3.2512, 1.6047, 0.049588], large: [2.5261, 0.61654, -0.37956, -0.060285] }
});

// MacKinnon (2010) finite-sample critical values for N = 1: c0 + c1/T + c2/T² + c3/T³ at the 1%,
// 5% and 10% levels, where T is the number of observations in the test regression.
const CRITICAL_TABLES = Object.freeze({
    c: [[-3.43035, -6.5393, -16.786, -79.433], [-2.86154, -2.8903, -4.234, -40.040], [-2.56677, -1.5384, -2.809, 0]],
    ct: [[-3.95877, -9.0531, -28.428, -134.155], [-3.41049, -4.3904, -9.036, -45.374], [-3.12705, -2.5856, -3.925, -22.380]]
});

export const REGRESSIONS = Object.freeze(['c', 'ct']);

function polynomial(coefficients, x) {
    let value = 0;
    for (let index = coefficients.length - 1; index >= 0; index -= 1) value = value * x + coefficients[index];
    return value;
}

export function mackinnonP(statistic, regression = 'c') {
    const table = P_TABLES[regression];
    if (statistic > table.max) return 1;
    if (statistic < table.min) return 0;
    return normalCdf(polynomial(statistic <= table.star ? table.small : table.large, statistic));
}

// Critical values for T observations (Infinity gives the asymptotic values).
export function mackinnonCritical(regression = 'c', nobs = Infinity) {
    const values = CRITICAL_TABLES[regression].map(function (row) { return polynomial(row, 1 / nobs); });
    return { '1%': values[0], '5%': values[1], '10%': values[2] };
}

// The default maximum lag (Schwert 1989, as in statsmodels): 12 (n/100)^{1/4}, rounded up, and
// at most n/2 − (number of deterministic terms) − 1.
export function defaultMaxLag(n, regression = 'c') {
    const deterministic = regression === 'ct' ? 2 : 1;
    return Math.min(Math.floor(n / 2) - deterministic - 1, Math.ceil(12 * Math.pow(n / 100, 0.25)));
}

// The ADF regression with `lags` lagged differences, on the rows from difference index `start`
// (so that models with different lags can share a sample). Columns: deterministic terms, the
// lagged level, then the lagged differences. Returns the fit and the column index of the level.
function adfRegression(level, diff, lags, start, regression) {
    const rows = diff.length - start;
    const columns = [];
    columns.push(new Array(rows).fill(1));
    if (regression === 'ct') columns.push(Array.from({ length: rows }, function (_, row) { return row + 1; }));
    columns.push(Array.from({ length: rows }, function (_, row) { return level[start + row]; }));
    for (let j = 1; j <= lags; j += 1) {
        columns.push(Array.from({ length: rows }, function (_, row) { return diff[start + row - j]; }));
    }
    const fit = leastSquares(diff.slice(start), columns);
    return fit && { fit: fit, levelColumn: regression === 'ct' ? 2 : 1 };
}

// The information criteria of statsmodels' OLS: −2 log-likelihood + penalty × k.
function criterion(fit, method) {
    const n = fit.n;
    const logLikelihood = -n / 2 * (Math.log(2 * Math.PI) + Math.log(fit.rss / n) + 1);
    return -2 * logLikelihood + (method === 'bic' ? Math.log(n) : 2) * fit.k;
}

// The augmented Dickey–Fuller test of `series` (an array of numbers in time order).
// regression: 'c' (constant) or 'ct' (constant and linear trend).
// maxLag: the largest number of lagged differences considered (default: defaultMaxLag).
// autolag: 'aic', 'bic' or null. With a criterion, every lag from 0 to maxLag is fitted on the
// same sample and the smallest criterion wins (ties: fewer lags); the chosen model is then refitted
// on all the observations it can use. With null, maxLag lags are used.
// Returns null for a constant or too-short series.
export function adf(series, { regression = 'c', maxLag = null, autolag = 'aic' } = {}) {
    const x = Array.from(series);
    const n = x.length;
    if (!REGRESSIONS.includes(regression) || n < 4) return null;
    if (Math.max.apply(null, x) === Math.min.apply(null, x)) return null;
    const limit = Math.floor(n / 2) - (regression === 'ct' ? 2 : 1) - 1;
    const maxlag = maxLag === null ? defaultMaxLag(n, regression) : maxLag;
    if (maxlag < 0 || maxlag > limit) return null;
    const diff = [];
    for (let index = 1; index < n; index += 1) diff.push(x[index] - x[index - 1]);
    // level[t] is y_{t−1} for the difference diff[t] = y_t − y_{t−1}.
    const level = x.slice(0, n - 1);
    let usedLag = maxlag;
    let icBest = null;
    const criteria = [];
    if (autolag) {
        let best = null;
        for (let lags = 0; lags <= maxlag; lags += 1) {
            const model = adfRegression(level, diff, lags, maxlag, regression);
            if (!model) continue;
            const value = criterion(model.fit, autolag);
            criteria.push({ lags: lags, value: value });
            if (!best || value < best.value) best = { lags: lags, value: value };
        }
        if (!best) return null;
        usedLag = best.lags;
        icBest = best.value;
    }
    const model = adfRegression(level, diff, usedLag, usedLag, regression);
    if (!model) return null;
    const gamma = model.fit.beta[model.levelColumn];
    const se = model.fit.se[model.levelColumn];
    const statistic = gamma / se;
    const nobs = model.fit.n;
    return {
        statistic: statistic,
        pValue: mackinnonP(statistic, regression),
        usedLag: usedLag,
        maxLag: maxlag,
        nobs: nobs,
        criticalValues: mackinnonCritical(regression, nobs),
        icBest: icBest,
        criteria: criteria,
        regression: regression,
        gamma: gamma,
        seGamma: se,
        coefficients: model.fit.beta,
        rss: model.fit.rss
    };
}
