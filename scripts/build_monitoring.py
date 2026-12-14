"""Monitoring: how each article performed after a real price change (studio data/monitor.json).

Events: lasting price changes in the stores (chain_weekly Price_Step: a week-on-week move of the regular price > 3% that holds,
no markdown) in the last 26 weeks of sales, for the articles in the studio. Implausible steps (> +-60%) are left out.

Per event
  before  = weeks -4..-1 (the 4 weeks before the change week)
  after   = weeks +2..+5 (the change week and the week after are the label / shelf transition and are skipped);
            at least 2 weeks needed, so changes in the last weeks of the data are 'too recent'
  actual  = units per week after / before - 1
  market  = the same ratio for the rest of the article's SubGroup (articles without a price change in the window): the
            season / market move the article would have had anyway
  expected= (1 + change) ^ price sensitivity (rise or cut, 3-year model) x market - 1
  supply  = stores selling the article change by more than 30% between the windows -> 'Supply change' (a stock-out or a
            listing change, not the price): left out of the verdicts and totals
  verdict = actual vs expected: within the noise band on track, above better, below worse. Noise band = the median absolute
            before / after move (vs the market) of the same articles in windows WITHOUT a price change
  GP      = gross profit after IVA per week, before vs after (US$ at 1,050 Kz)
Graph per event: weekly units and price from 8 weeks before to 8 weeks after, with the expected units after the change.

Run after build_studio_data.py:  python scripts/build_monitoring.py
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CL, OUT = ROOT / "clean" / "allsku", ROOT / "dashboard" / "studio" / "data"
import os
FX, MAX_STEP, BAND = 1050.0, 60.0, 10.0
WIN = int(os.environ.get('MON_WIN', 4))     # weeks before and after the change

codes = {str(r[0]) for r in json.loads((OUT / "skus.json").read_text(encoding="utf-8"))["rows"]}
cw = pd.read_parquet(CL / "chain_weekly.parquet", columns=["Code", "Week", "Units", "Price_KZ", "Regular_Price_KZ", "GP_Net_KZ", "Price_Step", "Price_Step_Pct", "Stores_Selling"])
cw["Code"] = cw.Code.astype(str)
sc = pd.read_parquet(CL / "scope.parquet", columns=["Code", "Name", "SubGroup", "MainGroup"]).assign(Code=lambda x: x.Code.astype(str)).set_index("Code")
el = pd.read_parquet(CL / "elasticity.parquet", columns=["Code", "Rise", "Cut", "Confidence"]).assign(Code=lambda x: x.Code.astype(str)).set_index("Code")
cw = cw[cw.Code.isin(sc.index)]
cw["SubGroup"] = cw.Code.map(sc.SubGroup)
last = cw.Week.max()
weeks = pd.date_range(cw.Week.min(), last, freq="7D")
wi = {w: i for i, w in enumerate(weeks)}
cw["wi"] = cw.Week.map(wi)

ev = cw[cw.Price_Step.fillna(False).astype(bool) & (cw.Week >= last - pd.Timedelta(weeks=26)) & cw.Code.isin(codes)
        & (cw.Price_Step_Pct.abs() <= MAX_STEP)].copy()
step_wi = cw[cw.Price_Step.fillna(False).astype(bool)].groupby("Code").wi.apply(set).to_dict()
U = cw.pivot_table(index="Code", columns="wi", values="Units", aggfunc="sum")
P = cw.pivot_table(index="Code", columns="wi", values="Price_KZ", aggfunc="mean")
R = cw.pivot_table(index="Code", columns="wi", values="Regular_Price_KZ", aggfunc="mean")
G = cw.pivot_table(index="Code", columns="wi", values="GP_Net_KZ", aggfunc="sum")
ST = cw.pivot_table(index="Code", columns="wi", values="Stores_Selling", aggfunc="sum")
subs = sc.SubGroup.reindex(U.index)

# noise band: the same before / after comparison (vs the SubGroup market) in windows WITHOUT a price change, for these articles
rng_ = np.random.default_rng(2026)
plc = []
ev_codes = ev.Code.unique()
for c in rng_.choice(ev_codes, size=min(len(ev_codes), 600), replace=False):
    st = step_wi.get(c, set())
    sg = sc.SubGroup.get(c)
    peers_all = [p for p in U.index[(subs == sg).to_numpy()] if p != c]
    for k in rng_.choice(np.arange(WIN + 4, len(weeks) - WIN - 2), size=4, replace=False):
        if any(k - WIN <= s_ <= k + 1 + WIN for s_ in st):
            continue
        ub_, ua_ = U.loc[c].reindex(range(k - WIN, k)).dropna(), U.loc[c].reindex(range(k + 2, k + 2 + WIN)).dropna()
        if len(ub_) < 2 or len(ua_) < 2 or ub_.mean() <= 0 or not peers_all:
            continue
        sb0, sa0 = ST.loc[c].reindex(ub_.index).mean(), ST.loc[c].reindex(ua_.index).mean()
        if not (sb0 > 0 and 0.7 <= sa0 / sb0 <= 1 / 0.7):                 # same supply rule as the events
            continue
        pb, pa = U.loc[peers_all].reindex(columns=ub_.index).sum().sum(), U.loc[peers_all].reindex(columns=ua_.index).sum().sum()
        mk_ = (pa / len(ua_)) / (pb / len(ub_)) if pb > 0 else 1.0
        plc.append((ua_.mean() / ub_.mean()) / (mk_ if 0.2 < mk_ < 5 else 1.0) - 1)
plc = np.array(plc) * 100
BAND = float(np.round(np.percentile(np.abs(plc), 50), 1)) if len(plc) > 50 else BAND   # half of no-change windows move less than this
print(f"noise band from {len(plc)} windows without a price change: +-{BAND} points (median absolute move)")
rows, series = [], {}
for _, e in ev.iterrows():
    c, k, pct = e.Code, int(e.wi), float(e.Price_Step_Pct)
    b_idx = [i for i in range(k - WIN, k) if i >= 0]
    a_idx = [i for i in range(k + 2, k + 2 + WIN) if i < len(weeks)]
    u = U.loc[c]
    ub = u.reindex(b_idx).dropna()
    ua = u.reindex(a_idx).dropna()
    other = [s for s in step_wi.get(c, ()) if s != k and k - WIN <= s <= k + 1 + WIN]
    rec = {"code": c, "name": sc.Name.get(c, c), "group": sc.MainGroup.get(c), "sub": sc.SubGroup.get(c), "date": weeks[k].strftime("%Y-%m-%d"),
           "chg": round(pct, 1), "p_before": None, "p_after": None, "u_before": None, "u_after": None, "actual": None, "expected": None,
           "market": None, "gap": None, "gp_before": None, "gp_after": None, "gp_chg": None, "weeks_after": int(len(ua)),
           "elast": None, "conf": el.Confidence.get(c), "note": "another price change within the window" if other else ""}
    pb_, pa_ = R.loc[c].get(k - 1, np.nan), R.loc[c].get(k, np.nan)        # regular price the week before and the change week
    rec["p_before"] = None if pb_ != pb_ else round(float(pb_), 2)
    rec["p_after"] = None if pa_ != pa_ else round(float(pa_), 2)
    if len(ub) >= max(2, WIN // 2) and len(ua) >= 2 and ub.mean() > 0:
        # market: the rest of the SubGroup, articles without a price step in the window
        peers = [p for p in U.index[(subs == sc.SubGroup.get(c)).to_numpy()] if p != c and not any(k - WIN <= s <= k + 1 + WIN for s in step_wi.get(p, ()))]
        mk = np.nan
        if peers:
            pb, pa = U.loc[peers].reindex(columns=ub.index).sum().sum(), U.loc[peers].reindex(columns=ua.index).sum().sum()
            mk = (pa / len(ua)) / (pb / len(ub)) if pb > 0 else np.nan
        mk = mk if mk == mk and 0.2 < mk < 5 else 1.0
        e_ = el.Rise.get(c) if pct > 0 else el.Cut.get(c)
        e_ = float(e_) if e_ == e_ and e_ is not None else np.nan
        act = ua.mean() / ub.mean() - 1
        exp = ((1 + pct / 100) ** e_) * mk - 1 if e_ == e_ else np.nan
        gb, ga = G.loc[c].reindex(ub.index).mean(), G.loc[c].reindex(ua.index).mean()
        rec.update(u_before=round(float(ub.mean()), 1), u_after=round(float(ua.mean()), 1), actual=round(act * 100, 1),
                   expected=None if exp != exp else round(exp * 100, 1), market=round((mk - 1) * 100, 1),
                   gap=None if exp != exp else round((act - exp) * 100, 1), elast=None if e_ != e_ else round(e_, 2),
                   gp_before=round(float(gb) / FX, 0), gp_after=round(float(ga) / FX, 0),
                   gp_chg=round((float(ga) - float(gb)) / FX, 0))
        sb_, sa_ = ST.loc[c].reindex(ub.index).mean(), ST.loc[c].reindex(ua.index).mean()
        rec["stores_before"], rec["stores_after"] = (None if sb_ != sb_ else round(float(sb_), 0)), (None if sa_ != sa_ else round(float(sa_), 0))
        supply = sb_ == sb_ and sa_ == sa_ and sb_ > 0 and not (0.7 <= sa_ / sb_ <= 1 / 0.7)
        rec["status"] = ("Supply change" if supply else "No price sensitivity" if exp != exp else "On track" if abs(rec["gap"]) <= BAND
                         else "Better than expected" if rec["gap"] > 0 else "Worse than expected")
        if supply:
            rec["note"] = (rec["note"] + "; " if rec["note"] else "") + f"stores selling {sb_:.0f} -> {sa_:.0f} a week: a supply change, not the price"
        exp_ratio = None if exp != exp else 1 + exp
    else:
        rec["status"] = "Too recent" if len(ua) < 2 else "Not enough sales before"
        exp_ratio = None
    rng = list(range(max(0, k - 8), min(len(weeks), k + 9)))
    ub_m = float(ub.mean()) if len(ub) else None
    series[f"{c}|{rec['date']}"] = {"weeks": [weeks[i].strftime("%Y-%m-%d") for i in rng], "units": [None if v != v else round(float(v), 1) for v in U.loc[c].reindex(rng)],
                                    "price": [None if v != v else round(float(v), 2) for v in P.loc[c].reindex(rng)],
                                    "regular": [None if v != v else round(float(v), 2) for v in R.loc[c].reindex(rng)],
                                    "expected": [round(ub_m * exp_ratio, 1) if (exp_ratio is not None and ub_m and i >= k + 2) else (round(ub_m, 1) if ub_m and k - WIN <= i < k else None) for i in rng],
                                    "step": weeks[k].strftime("%Y-%m-%d")}
    rows.append(rec)

df = pd.DataFrame(rows).sort_values("date", ascending=False)
ok = df[df.status.isin(["On track", "Better than expected", "Worse than expected"])]
def agg(d):   # volume-weighted: noise averages out over many changes
    d = d[d.expected.notna() & (d.u_before > 0)]
    if not len(d):
        return None
    ub_, ua_, ue_ = d.u_before.sum(), d.u_after.sum(), (d.u_before * (1 + d.expected / 100)).sum()
    return {"n": int(len(d)), "actual": round((ua_ / ub_ - 1) * 100, 1), "expected": round((ue_ / ub_ - 1) * 100, 1),
            "gp_before": round(float(d.gp_before.sum()), 0), "gp_after": round(float(d.gp_after.sum()), 0), "avg_chg": round(float(d.chg.mean()), 1)}


summary = {"rises_agg": agg(ok[ok.chg > 0]), "cuts_agg": agg(ok[ok.chg < 0]), "events": int(len(df)), "supply": int((df.status == "Supply change").sum()), "articles": int(df.code.nunique()), "measured": int(len(ok)),
           "on_track": int((ok.status == "On track").sum()), "better": int((ok.status == "Better than expected").sum()),
           "worse": int((ok.status == "Worse than expected").sum()), "too_recent": int((df.status == "Too recent").sum()),
           "gp_chg_week": float(ok.gp_chg.sum()), "rises": int((df.chg > 0).sum()), "cuts": int((df.chg < 0).sum()),
           "from": df.date.min(), "to": df.date.max(), "sales_to": last.strftime("%Y-%m-%d"), "band": BAND, "placebo_windows": int(len(plc))}
(OUT / "monitor.json").write_text(json.dumps({"summary": summary, "rows": json.loads(df.to_json(orient="records")), "series": series},
                                             separators=(",", ":"), default=str), encoding="utf-8")
print(json.dumps(summary, indent=1))
