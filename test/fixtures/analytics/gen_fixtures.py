"""Reference values for markets/js/analytics (ROADMAP.md M3.1 to M3.3, DECISIONS.md D-021).

Computed independently with pandas and numpy, not by porting the JavaScript:
- resampling uses pandas groupby on calendar periods (weeks Monday-Sunday, months);
- alignment is a pandas inner join;
- changes and returns use pandas diff / pct_change and numpy log;
- correlation uses scipy.stats.pearsonr (r and its Fisher-z 95% interval), pandas
  rolling().corr() and a pandas groupby by calendar year;
- simple regression uses statsmodels OLS (conventional, non-robust standard errors),
  statsmodels acf for the lag-1 autocorrelation of the residuals, and scipy.stats.t
  for the Student t distribution.

Run (development only, from a venv with numpy, pandas, scipy and statsmodels; the venv is not committed):
    python gen_fixtures.py > analytics-reference.json
The synthetic inputs are deterministic (fixed seed) and include gaps, holidays and
a missing day in one series only, so alignment has something to drop.
"""
import json
import sys

import numpy as np
import pandas as pd
import statsmodels
import statsmodels.api as sm
from scipy import stats
from statsmodels.tsa.stattools import acf

rng = np.random.default_rng(20261209)
days = pd.bdate_range("2025-01-02", "2025-12-31")

# A yield in per cent and an FX rate; each misses some days, independently.
rate = pd.Series(4.0 + np.cumsum(rng.normal(0, 0.03, len(days))), index=days).round(2)
price = pd.Series(1.08 * np.exp(np.cumsum(rng.normal(0, 0.004, len(days)))), index=days).round(4)
rate = rate.drop(rate.sample(n=14, random_state=1).index)
price = price.drop(price.sample(n=9, random_state=2).index)
# A whole week missing from the price series, so a weekly period is dropped in alignment.
price = price.drop(price.loc["2025-06-09":"2025-06-13"].index)


def as_points(series):
    return [{"date": d.strftime("%Y-%m-%d"), "value": float(v)} for d, v in series.items()]


def resample(series, frequency):
    frame = series.to_frame("value")
    frame["date"] = frame.index
    if frequency == "daily":
        keys = frame.index
    elif frequency == "weekly":
        # Monday-to-Sunday weeks, labelled by their Friday.
        keys = frame.index.to_period("W-SUN").end_time.normalize() - pd.Timedelta(days=2)
    else:
        keys = frame.index.to_period("M").end_time.normalize()
    last = frame.groupby(keys).last()
    return last


def changes(values, unit):
    factor = 100.0 if unit == "percent" else 1.0
    return (values.diff().iloc[1:] * factor).tolist()


out = {"inputs": {"rate": as_points(rate), "price": as_points(price)}, "frequencies": {}}
for frequency in ("daily", "weekly", "monthly"):
    a = resample(rate, frequency)
    b = resample(price, frequency)
    joined = pd.merge(a, b, left_index=True, right_index=True, how="inner", suffixes=("_rate", "_price"))
    out["frequencies"][frequency] = {
        "resampledCounts": [len(a), len(b)],
        "keys": [k.strftime("%Y-%m-%d") for k in joined.index],
        "rateDates": [d.strftime("%Y-%m-%d") for d in joined["date_rate"]],
        "priceDates": [d.strftime("%Y-%m-%d") for d in joined["date_price"]],
        "rate": joined["value_rate"].tolist(),
        "price": joined["value_price"].tolist(),
        "dropped": [len(a) - len(joined), len(b) - len(joined)],
        "rateChangesBp": changes(joined["value_rate"], "percent"),
        "pricePercentReturns": (joined["value_price"].pct_change().iloc[1:] * 100).tolist(),
        "priceLogReturns": (np.log(joined["value_price"]).diff().iloc[1:] * 100).tolist(),
        "priceRebased": (joined["value_price"] / joined["value_price"].iloc[0] * 100).tolist(),
    }

# M3.2 correlation.
def pearson_with_interval(x, y):
    result = stats.pearsonr(x, y)
    interval = result.confidence_interval(confidence_level=0.95)  # Fisher z by default
    return {"r": float(result.statistic), "lower": float(interval.low), "upper": float(interval.high), "n": len(x)}


# A correlated pair of weekly changes across three calendar years (true rho = 0.6),
# with the relationship weakening in the final year, so sub-periods differ.
weeks = pd.date_range("2023-01-06", "2025-12-26", freq="W-FRI")
z1 = rng.normal(size=len(weeks))
z2 = rng.normal(size=len(weeks))
rho = np.where(weeks.year < 2025, 0.6, 0.1)
cx = pd.Series(z1 * 5.0, index=weeks)  # e.g. bp changes
cy = pd.Series((rho * z1 + np.sqrt(1 - rho ** 2) * z2) * 0.8, index=weeks)  # e.g. % returns
window = 26
rolling = cx.rolling(window).corr(cy).dropna()
by_year = []
for year, group in pd.DataFrame({"x": cx, "y": cy}).groupby(cx.index.year):
    by_year.append({"year": str(year), **pearson_with_interval(group["x"].to_numpy(), group["y"].to_numpy())})

weekly = out["frequencies"]["weekly"]
out["correlation"] = {
    "keys": [k.strftime("%Y-%m-%d") for k in weeks],
    "x": cx.tolist(),
    "y": cy.tolist(),
    "full": pearson_with_interval(cx.to_numpy(), cy.to_numpy()),
    "window": window,
    "rolling": {"keys": [k.strftime("%Y-%m-%d") for k in rolling.index], "r": rolling.tolist()},
    "byYear": by_year,
    # The pipeline pair: weekly bp changes in the rate against % returns of the price.
    "pipelineWeekly": pearson_with_interval(np.array(weekly["rateChangesBp"]), np.array(weekly["pricePercentReturns"])),
    "pipelineWeeklyLevels": float(np.corrcoef(weekly["rate"], weekly["price"])[0, 1]),
}


# Correlation horizons (DECISIONS.md D-036): the latest 13-, 26- and 52-week readings are the
# correlation of the last w changes, which equals the last value of pandas rolling(w).corr().
# Windows shorter than 10 changes or longer than the sample get no coefficient.
first_key = (weeks[0] - pd.Timedelta(days=7)).strftime("%Y-%m-%d")  # the period the first change starts from
horizons = []
for w in (13, 26, 52, 156, 200, 8):
    entry = {"window": w}
    if w >= 10 and w <= len(cx):
        tail_x = cx.iloc[-w:].to_numpy()
        tail_y = cy.iloc[-w:].to_numpy()
        entry.update(pearson_with_interval(tail_x, tail_y))
        entry["rollingLast"] = float(cx.rolling(w).corr(cy).iloc[-1])
        entry["fromKey"] = first_key if w == len(cx) else weeks[len(cx) - w - 1].strftime("%Y-%m-%d")
        entry["toKey"] = weeks[-1].strftime("%Y-%m-%d")
    horizons.append(entry)

# Leave-one-out: r without each week in turn, by brute force with scipy.
loo = [float(stats.pearsonr(np.delete(cx.to_numpy(), i), np.delete(cy.to_numpy(), i)).statistic) for i in range(len(cx))]
full_r = float(stats.pearsonr(cx.to_numpy(), cy.to_numpy()).statistic)
most = int(np.argmax(np.abs(np.array(loo) - full_r)))

# The teaching example: two windows of three constructed observations whose own correlations
# are +1 and -1 (average 0), while the six together correlate strongly, because the full sample
# measures deviations from the overall averages and each window from its own.
wx = np.array([1, 2, 3, 4, 5, 6], dtype=float)
wy = np.array([1, 2, 3, 10, 9, 8], dtype=float)
out["horizons"] = {
    "firstKey": first_key,
    "readings": horizons,
    "rollingMean26": float(cx.rolling(26).corr(cy).dropna().mean()),
    "full": full_r,
    "mostInfluential": {"index": most, "key": weeks[most].strftime("%Y-%m-%d"), "r": loo[most]},
    "worked": {
        "x": wx.tolist(), "y": wy.tolist(),
        "first": float(stats.pearsonr(wx[:3], wy[:3]).statistic),
        "second": float(stats.pearsonr(wx[3:], wy[3:]).statistic),
        "full": float(stats.pearsonr(wx, wy).statistic),
    },
}


# M3.3 simple linear regression: y = alpha + beta * x + error, by OLS.
def ols_reference(x, y):
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    fit = sm.OLS(y, sm.add_constant(x)).fit()
    ci = fit.conf_int(alpha=0.05)
    return {
        "x": x.tolist(),
        "y": y.tolist(),
        "n": int(fit.nobs),
        "df": float(fit.df_resid),
        "intercept": float(fit.params[0]),
        "slope": float(fit.params[1]),
        "seIntercept": float(fit.bse[0]),
        "seSlope": float(fit.bse[1]),
        "tIntercept": float(fit.tvalues[0]),
        "tSlope": float(fit.tvalues[1]),
        "pIntercept": float(fit.pvalues[0]),
        "pSlope": float(fit.pvalues[1]),
        "ciIntercept": [float(ci[0][0]), float(ci[0][1])],
        "ciSlope": [float(ci[1][0]), float(ci[1][1])],
        "r2": float(fit.rsquared),
        "rss": float(fit.ssr),
        "tss": float(fit.centered_tss),
        "residualSE": float(np.sqrt(fit.scale)),
        "fitted": fit.fittedvalues.tolist(),
        "residuals": fit.resid.tolist(),
        "residualAutocorrelation": float(acf(fit.resid, nlags=1, fft=False)[1]),
        "explanatoryAutocorrelation": float(acf(x, nlags=1, fft=False)[1]),
        "tCritical": float(stats.t.ppf(0.975, fit.df_resid)),
        # Sample standard deviations (n - 1), for the "typical move" comparison.
        "sdX": float(np.std(x, ddof=1)),
        "sdY": float(np.std(y, ddof=1)),
    }


# A synthetic weekly sample with a true slope of 0.03 and mildly autocorrelated errors
# (AR(1), phi = 0.3), so the residual diagnostic has something to find.
nr = 156
rx = rng.normal(0, 6.0, nr)  # e.g. bp changes in a yield
errors = np.zeros(nr)
shocks = rng.normal(0, 0.5, nr)
for t in range(nr):
    errors[t] = (0.3 * errors[t - 1] if t else 0.0) + shocks[t]
ry = 0.02 + 0.03 * rx + errors  # e.g. % returns of a currency

out["regression"] = {
    # The five-point example used in the page's teaching notes (also the correlation example).
    "worked": ols_reference([4, -2, 6, 0, -3], [0.3, -0.1, 0.2, 0.1, -0.4]),
    "synthetic": ols_reference(rx, ry),
    # The pipeline pair: weekly % returns of the price regressed on weekly bp changes in the rate.
    "pipelineWeekly": ols_reference(weekly["rateChangesBp"], weekly["pricePercentReturns"]),
    # Spurious regression: the same two independent random walks, regressed in levels and in changes.
    "pipelineWeeklyLevels": ols_reference(weekly["rate"], weekly["price"]),
}

# Regression within each calendar year (by the period a change ends in), on the correlated
# weekly pair whose relationship weakens in 2025; years with fewer than 20 changes get no line.
by_year_reg = []
frame = pd.DataFrame({"x": cx, "y": cy})
for year, group in frame.groupby(cx.index.year):
    entry = {"year": str(year), "n": len(group),
             "firstKey": group.index[0].strftime("%Y-%m-%d"), "lastKey": group.index[-1].strftime("%Y-%m-%d")}
    if len(group) >= 20:
        fit = sm.OLS(group["y"].to_numpy(), sm.add_constant(group["x"].to_numpy())).fit()
        ci = fit.conf_int(alpha=0.05)
        entry.update({"slope": float(fit.params[1]), "seSlope": float(fit.bse[1]),
                      "ciSlope": [float(ci[1][0]), float(ci[1][1])], "pSlope": float(fit.pvalues[1]),
                      "r2": float(fit.rsquared)})
    by_year_reg.append(entry)
out["regression"]["byYear"] = {
    "keys": [k.strftime("%Y-%m-%d") for k in cx.index],
    "x": cx.tolist(),
    "y": cy.tolist(),
    "minN": 20,
    "years": by_year_reg,
    "full": ols_reference(cx.to_numpy(), cy.to_numpy()),
}

# Student t distribution: two-sided p-values, the CDF and the 97.5% quantile.
t_cases = []
for df in (1, 2, 3, 5, 10, 30, 100, 258, 1000, 5000):
    for t in (0.0, 0.5, -1.2, 1.96, 2.5, 4.0, 10.0, 40.0):
        t_cases.append({
            "t": t,
            "df": df,
            "cdf": float(stats.t.cdf(t, df)),
            "twoSided": float(2 * stats.t.sf(abs(t), df)),
        })
out["tDistribution"] = {
    "cases": t_cases,
    "quantiles": [{"p": p, "df": df, "q": float(stats.t.ppf(p, df))}
                  for df in (1, 2, 3, 5, 10, 30, 100, 258, 1000, 5000) for p in (0.975, 0.995, 0.9)],
}

out["generator"] = {"numpy": np.__version__, "pandas": pd.__version__, "scipy": __import__("scipy").__version__,
                    "statsmodels": statsmodels.__version__}
json.dump(out, sys.stdout, indent=1)
