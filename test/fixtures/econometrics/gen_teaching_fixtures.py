"""Reference values for the constructed teaching data of Econometrics on the Trading Floor
(ROADMAP.md M8, DECISIONS.md D-027). Topic 1: the ice-cream kiosk. Topic 2: six constructed
weeks of US 2-year yield changes and USD/JPY returns (labs/fx-regression.js WORKED). Topic 3: eight
constructed weeks whose link reverses halfway (labs/rolling-correlation.js WORKED), with the
full-sample correlation, its Fisher interval and the rolling correlation (pandas).

Computed independently with numpy and statsmodels OLS, not by porting the JavaScript.
The data are constructed for teaching, not observations; they are copied from
markets/js/econometrics/labs/least-squares.js and the test checks the two agree.

Run (development only, from a venv with numpy and statsmodels; the venv is not committed):
    python gen_teaching_fixtures.py > teaching-reference.json
"""
import json

import numpy as np
import pandas as pd
import statsmodels
import statsmodels.api as sm
from scipy import stats

TEMPERATURE = [14, 16, 17, 19, 21, 22, 24, 26, 28, 30]
SALES = [96, 132, 128, 124, 130, 166, 146, 186, 172, 210]
FESTIVAL = {"temperature": 15, "sales": 215}
FX_YIELD_CHANGES = [-10, -6, -2, 2, 6, 10]
FX_RETURNS = [-0.6, -0.1, -0.3, 0.2, 0.5, 0.3]
CORR_X = [4, -2, 6, -4, 3, -5, 1, -3]
CORR_Y = [0.3, -0.2, 0.2, -0.3, -0.3, 0.3, -0.1, 0.1]
CORR_WINDOW = 4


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
        "residualSE": float(np.sqrt(result.ssr / result.df_resid)),
        "seSlope": float(result.bse[1]),
        "tSlope": float(result.tvalues[1]),
        "pSlope": float(result.pvalues[1]),
        "ciSlope": [float(v) for v in result.conf_int(alpha=0.05)[1]],
        "df": int(result.df_resid),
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
reference["fxWorked"] = {
    "yieldChanges": FX_YIELD_CHANGES,
    "returns": FX_RETURNS,
    "fit": fit(FX_YIELD_CHANGES, FX_RETURNS),
    "tCritical": float(stats.t.ppf(0.975, len(FX_RETURNS) - 2)),
}


def fisher(r, n):
    z = float(np.arctanh(r))
    half = float(stats.norm.ppf(0.975)) / np.sqrt(n - 3)
    return [float(np.tanh(z - half)), float(np.tanh(z + half))]


corr_r = float(stats.pearsonr(CORR_X, CORR_Y)[0])
corr_rolling = pd.Series(CORR_X, dtype=float).rolling(CORR_WINDOW).corr(pd.Series(CORR_Y, dtype=float))
corr_rolling = [float(v) for v in corr_rolling.dropna()]
reference["corrWorked"] = {
    "x": CORR_X,
    "y": CORR_Y,
    "window": CORR_WINDOW,
    "r": corr_r,
    "z": float(np.arctanh(corr_r)),
    "interval": fisher(corr_r, len(CORR_X)),
    "rolling": corr_rolling,
    "rollingMean": float(np.mean(corr_rolling)),
    "band": fisher(corr_r, CORR_WINDOW),
    "firstWindow": fit(CORR_X[:CORR_WINDOW], CORR_Y[:CORR_WINDOW]),
}
print(json.dumps(reference, indent=2))
