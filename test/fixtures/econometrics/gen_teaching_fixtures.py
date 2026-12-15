"""Reference values for the constructed teaching data of Econometrics on the Trading Floor
(ROADMAP.md M8, DECISIONS.md D-027). Topic 1: the ice-cream kiosk.

Computed independently with numpy and statsmodels OLS, not by porting the JavaScript.
The data are constructed for teaching, not observations; they are copied from
markets/js/econometrics/labs/least-squares.js and the test checks the two agree.

Run (development only, from a venv with numpy and statsmodels; the venv is not committed):
    python gen_teaching_fixtures.py > teaching-reference.json
"""
import json

import numpy as np
import statsmodels
import statsmodels.api as sm

TEMPERATURE = [14, 16, 17, 19, 21, 22, 24, 26, 28, 30]
SALES = [96, 132, 128, 124, 130, 166, 146, 186, 172, 210]
FESTIVAL = {"temperature": 15, "sales": 215}


def fit(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    result = sm.OLS(y, sm.add_constant(x)).fit()
    dx = x - x.mean()
    dy = y - y.mean()
    return {
        "n": int(len(x)),
        "meanX": float(x.mean()),
        "meanY": float(y.mean()),
        "sxx": float(dx @ dx),
        "sxy": float(dx @ dy),
        "syy": float(dy @ dy),
        "intercept": float(result.params[0]),
        "slope": float(result.params[1]),
        "rss": float(result.ssr),
        "tss": float(result.centered_tss),
        "r2": float(result.rsquared),
        "r": float(np.corrcoef(x, y)[0, 1]),
        "fitted": [float(v) for v in result.fittedvalues],
        "residuals": [float(v) for v in result.resid],
    }


def ssr(x, y, a, b):
    e = np.asarray(y, dtype=float) - a - b * np.asarray(x, dtype=float)
    return float(e @ e)


base = fit(TEMPERATURE, SALES)
with_festival = fit(TEMPERATURE + [FESTIVAL["temperature"]], SALES + [FESTIVAL["sales"]])

reference = {
    "generator": "gen_teaching_fixtures.py with statsmodels " + statsmodels.__version__ + ", numpy " + np.__version__,
    "iceCream": {
        "temperature": TEMPERATURE,
        "sales": SALES,
        "festival": FESTIVAL,
        "fit": base,
        "fitWithFestival": with_festival,
        # Sums of squared residuals of other lines, to check the brute-force sum and the decomposition.
        "lines": [
            {"intercept": a, "slope": b, "ssr": ssr(TEMPERATURE, SALES, a, b)}
            for a, b in [(70, 3), (0, 7), (149, 0), (21.5, 5.9), (40, 5)]
        ],
    },
}
print(json.dumps(reference, indent=2))
