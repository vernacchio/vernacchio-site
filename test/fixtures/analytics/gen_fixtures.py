"""Reference values for markets/js/analytics (ROADMAP.md M3.1 and M3.2, DECISIONS.md D-021).

Computed independently with pandas and numpy, not by porting the JavaScript:
- resampling uses pandas groupby on calendar periods (weeks Monday-Sunday, months);
- alignment is a pandas inner join;
- changes and returns use pandas diff / pct_change and numpy log;
- correlation uses scipy.stats.pearsonr (r and its Fisher-z 95% interval), pandas
  rolling().corr() and a pandas groupby by calendar year.

Run (development only, from a venv with numpy, pandas and scipy; the venv is not committed):
    python gen_fixtures.py > analytics-reference.json
The synthetic inputs are deterministic (fixed seed) and include gaps, holidays and
a missing day in one series only, so alignment has something to drop.
"""
import json
import sys

import numpy as np
import pandas as pd
from scipy import stats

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

out["generator"] = {"numpy": np.__version__, "pandas": pd.__version__, "scipy": __import__("scipy").__version__}
json.dump(out, sys.stdout, indent=1)
