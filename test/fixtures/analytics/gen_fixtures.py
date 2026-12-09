"""Reference values for markets/js/analytics (ROADMAP.md M3.1, DECISIONS.md D-021).

Computed independently with pandas and numpy, not by porting the JavaScript:
- resampling uses pandas groupby on calendar periods (weeks Monday-Sunday, months);
- alignment is a pandas inner join;
- changes and returns use pandas diff / pct_change and numpy log.

Run (development only, from a venv with numpy and pandas; the venv is not committed):
    python gen_fixtures.py > analytics-reference.json
The synthetic inputs are deterministic (fixed seed) and include gaps, holidays and
a missing day in one series only, so alignment has something to drop.
"""
import json
import sys

import numpy as np
import pandas as pd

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

out["generator"] = {"numpy": np.__version__, "pandas": pd.__version__}
json.dump(out, sys.stdout, indent=1)
