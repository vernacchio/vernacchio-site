"""Reference values for markets/js/analytics/unitroot.js (ROADMAP.md M8, topic 4).

Computed with statsmodels.tsa.stattools.adfuller, statsmodels.tsa.adfvalues (MacKinnon p-values
and critical values) and scipy.stats.norm, not by porting the JavaScript. The series are
simulated with numpy (fixed seed) and stored here, so the JavaScript tests run the same data:
random walks, stationary AR(1) and AR(2) processes, a trend-stationary series, a unit root with
autocorrelated differences, a price-like level far from zero and a short series.

Also the topic's worked example: a Dickey-Fuller regression without lagged differences on eight
constructed observations (labs/unit-root.js WORKED).

Run (development only, from a venv with numpy, scipy and statsmodels; the venv is not committed):
    python gen_unitroot_fixtures.py > unitroot-reference.json
"""
import json
import warnings

import numpy as np
import statsmodels
import statsmodels.api as sm
from scipy import stats
from statsmodels.tsa.adfvalues import mackinnoncrit, mackinnonp
from statsmodels.tsa.stattools import adfuller

warnings.simplefilter("ignore", FutureWarning)

rng = np.random.default_rng(20261218)


def ar(phis, n, burn=100):
    e = rng.standard_normal(n + burn)
    y = np.zeros(n + burn)
    for t in range(n + burn):
        y[t] = e[t] + sum(phi * y[t - 1 - j] for j, phi in enumerate(phis) if t - 1 - j >= 0)
    return y[burn:]


def rounded(values):
    # Six decimals, so the JSON is compact; the tests use exactly these numbers.
    return [round(float(v), 6) for v in values]


trend = np.arange(250)
series = {
    "randomWalk": rounded(np.cumsum(rng.standard_normal(250))),
    "ar05": rounded(ar([0.5], 250)),
    "ar095": rounded(ar([0.95], 250)),
    "ar2": rounded(ar([1.2, -0.3], 250)),
    "trendStationary": rounded(0.05 * trend + ar([0.5], 250)),
    "unitRootAr1Differences": rounded(np.cumsum(ar([0.5], 250))),
    "priceLevel": rounded(150 + 0.5 * np.cumsum(rng.standard_normal(520))),
    "short": rounded(np.cumsum(rng.standard_normal(30))),
}

CASES = [
    {"regression": "c", "autolag": "AIC", "maxlag": None},
    {"regression": "ct", "autolag": "AIC", "maxlag": None},
    {"regression": "c", "autolag": "BIC", "maxlag": None},
    {"regression": "c", "autolag": None, "maxlag": 0},
    {"regression": "c", "autolag": None, "maxlag": 3},
    {"regression": "ct", "autolag": None, "maxlag": 2},
]


def run(x, case):
    result = adfuller(np.asarray(x), maxlag=case["maxlag"], regression=case["regression"],
                      autolag=case["autolag"], result_object=True)
    return {
        "regression": case["regression"],
        "autolag": case["autolag"].lower() if case["autolag"] else None,
        "maxlag": case["maxlag"],
        "statistic": float(result.statistic),
        "pvalue": float(result.pvalue),
        "usedlag": int(result.lags),
        "nobs": int(result.nobs),
        "critical": {k: float(v) for k, v in result.critical_values.items()},
        "icbest": None if result.icbest is None else float(result.icbest),
    }


# The worked example: eight observations, Dickey-Fuller regression with a constant, no lags.
WORKED = [10.0, 8.0, 11.0, 10.0, 12.0, 13.0, 13.0, 10.0]
y = np.asarray(WORKED)
dy = np.diff(y)
lagged = y[:-1]
fit = sm.OLS(dy, sm.add_constant(lagged)).fit()
worked = {
    "y": WORKED,
    "dy": [float(v) for v in dy],
    "lagged": [float(v) for v in lagged],
    "alpha": float(fit.params[0]),
    "gamma": float(fit.params[1]),
    "seGamma": float(fit.bse[1]),
    "statistic": float(fit.tvalues[1]),
    "rss": float(fit.ssr),
    "sxx": float(((lagged - lagged.mean()) ** 2).sum()),
    "sxy": float(((lagged - lagged.mean()) * (dy - dy.mean())).sum()),
    "pvalue": float(mackinnonp(fit.tvalues[1], regression="c", N=1)),
    "critical": [float(v) for v in mackinnoncrit(N=1, regression="c", nobs=len(dy))],
    "adfuller": run(WORKED, {"regression": "c", "autolag": None, "maxlag": 0}),
}

grid = [-20.0, -18.83, -6.0, -4.5, -3.43, -2.89, -2.5, -1.61, -1.0, 0.0, 0.7, 1.5, 2.74, 3.0]
reference = {
    "generator": "gen_unitroot_fixtures.py with statsmodels " + statsmodels.__version__ + ", numpy " + np.__version__,
    "series": series,
    "results": {name: [run(x, case) for case in CASES if not (name == "short" and case["maxlag"] == 3 and case["regression"] == "ct")]
                for name, x in series.items()},
    "normalCdf": [{"x": x, "p": float(stats.norm.cdf(x))} for x in [-40, -8, -7.5, -6, -3, -1.96, -0.5, 0, 0.3, 1.0, 2.5, 7.0, 9.0]],
    "mackinnonp": {reg: [{"stat": s, "p": float(mackinnonp(s, regression=reg, N=1))} for s in grid] for reg in ["c", "ct"]},
    "mackinnoncrit": {reg: [{"nobs": n, "values": [float(v) for v in mackinnoncrit(N=1, regression=reg, nobs=n)]}
                            for n in [7, 50, 250, 520]] for reg in ["c", "ct"]},
    "worked": worked,
}
print(json.dumps(reference, indent=1))
