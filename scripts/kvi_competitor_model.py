"""KVI competitor price model: train demand on Fresmart sales + competitor prices, then find the best price per KVI.

Scope: the ACTIVE KVIs in the weekly KVI shopping reports (from Jun 2026; new weeks come in through the studio upload).
Steps
 1. competitor market price per KVI-week (same article only: no promo, no other brand, no outlier)
 2. put it in Fresmart's till unit: per-article scale = median(till price / report FM price); unstable scale -> dropped
 3. gap = ln(Fresmart till price / competitor median)
 4. model: ln units = article + week + own elasticity (known, 3-year model) x ln price
                     + g1 x gap + g2 x max(gap, 0) + ln stores selling + stock-out share
    g1, g2 by MainGroup, shrunk to the overall value (empirical Bayes); SE clustered by article
 5. holdout test: train first weeks, test last 4; with vs without competitor terms (WAPE)
 6. optimiser: price grid per KVI, max 52-week GP; limits: shelf price <= competitor median x (1 + X), rise <= 3%,
    never below cost / Sakidila floor, total KVI units fall <= 3% (Lagrange multiplier on units, found by bisection)
 7. studio data: dashboard/studio/data/kvi.json (history per KVI and chain, best prices, model numbers)
Run: python scripts/kvi_competitor_model.py [X_pct]   (default X = 0); the studio server runs it after each upload
"""
import os
import sys
import numpy as np
import pandas as pd
import math

os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # run from the project folder
FX = 1050.0
X_CAP = float(sys.argv[1]) / 100 if len(sys.argv) > 1 else 0.0
MAX_RISE, LOW_RISE, MAX_CUT = 0.03, 0.03, 0.10   # KVI limits agreed: at most +3% per KVI
UNIT_LOSS_MAX = 0.03                               # total KVI units may fall at most 3%
SCALE_SPREAD = 0.15          # (q75-q25)/median of the till/report ratio above this = units don't line up
TEST_WEEKS = 4
OUT_X = "analysis/competitors/kvi_price_model.xlsx"
import json as _json
SCARCITY = set(_json.loads(open("analysis/pilot/optimisation_config_sweetspot.json", encoding="utf-8").read())["scarcity_skus"])

# ---------- 1. competitor prices per KVI-week ----------
k = pd.read_parquet("clean/competitors/kvi_prices.parquet")
k = k[k.Active_status == "ACTIVE"].copy()
k["Code"] = k.Code.astype(str)
k["Week"] = (k.Survey_Date - pd.to_timedelta(k.Survey_Date.dt.weekday, unit="D")).dt.normalize()
comp = (k.dropna(subset=["Price_Clean_Kz"]).groupby(["Code", "Week"])
        .agg(Comp_Median=("Price_Clean_Kz", "median"), Comp_Min=("Price_Clean_Kz", "min"),
             Comp_Stores=("Store", "nunique")).reset_index())
fm = k.groupby(["Code", "Week"]).Fresmart_Price_Kz.first().rename("FM_Report").reset_index()
comp = comp.merge(fm, on=["Code", "Week"], how="left")
meta = k.groupby("Code")[["Article", "MainGroup", "SubGroup"]].first()

# ---------- 2. Fresmart weekly sales ----------
cw = pd.read_parquet("clean/allsku/chain_weekly.parquet")
cw["Code"] = cw.Code.astype(str)
weeks = sorted(comp.Week.unique())
all_weeks = pd.date_range(weeks[0], cw.Week.max(), freq="7D")
s = cw[cw.Code.isin(meta.index) & cw.Week.isin(all_weeks)][
    ["Code", "Week", "Units", "Price_KZ", "Stores_Selling", "OOS_Share", "Payday_Week", "Holidays_In_Week"]].copy()

# full KVI x week grid; competitor prices carried one week where a survey is missing (13 Oct)
g = s.merge(comp, on=["Code", "Week"], how="left").sort_values(["Code", "Week"])
for c in ["Comp_Median", "Comp_Min", "FM_Report", "Comp_Stores"]:
    g[c] = g.groupby("Code")[c].ffill(limit=1)
g["Comp_Carried"] = ~g.Week.isin(weeks)

# unit scale per article
g["Ratio"] = g.Price_KZ / g.FM_Report
sc = g.dropna(subset=["Ratio"]).groupby("Code").Ratio.agg(
    Scale="median", q25=lambda x: x.quantile(.25), q75=lambda x: x.quantile(.75), N="size")
sc["Spread"] = (sc.q75 - sc.q25) / sc.Scale
sc["Unit_OK"] = (sc.Spread <= SCALE_SPREAD) & (sc.N >= 4)
g = g.merge(sc[["Scale", "Spread", "Unit_OK"]], left_on="Code", right_index=True, how="left")
g["Comp_Unit"] = g.Comp_Median * g.Scale
g["Comp_Min_Unit"] = g.Comp_Min * g.Scale
g["Gap"] = np.log(g.Price_KZ / g.Comp_Unit)

# ---------- 3. known own elasticity (3-year model) ----------
o = pd.read_parquet("clean/allsku/optimal_prices.parquet")
o["Code"] = o.Code.astype(str)
o = o.set_index("Code")
if "KVI_Gap" in o:          # the main plan adds this model's gap effect to KVIs' price sensitivity: take it out again
    kg = o.KVI_Gap.fillna(0)
    for c_ in ["Elasticity", "Rise", "Cut", "Cautious"]:
        o[c_] = o[c_] - kg
g = g.merge(o[["Elasticity", "Rise", "Cut", "Confidence"]], left_on="Code", right_index=True, how="left")
g = g.merge(meta[["MainGroup", "SubGroup"]], left_on="Code", right_index=True, how="left")

ok = (g.Unit_OK.fillna(False).astype(bool) & (g.Units > 0) & (g.Price_KZ > 0) & g.Gap.notna() & g.Elasticity.notna()
      & (g.Stores_Selling > 0))
dropped = (g.assign(Reason=np.select(
    [c.to_numpy(bool) for c in (~g.Unit_OK.fillna(False).astype(bool), g.Elasticity.isna(), g.Units.fillna(0) <= 0, g.Gap.isna())],
    ["report vs till unit does not line up", "no own elasticity", "no sales", "no competitor price"], ""))
    .loc[~ok].groupby(["Code", "Reason"]).size().rename("Weeks").reset_index())
d = g[ok].copy()
d["y"] = np.log(d.Units) - d.Elasticity * np.log(d.Price_KZ)      # own-price effect taken from the 3-year model
d["GapPos"] = d.Gap.clip(lower=0)
d["lnStores"] = np.log(d.Stores_Selling)
d["Wk"] = d.Week.dt.strftime("%Y-%m-%d")
print(f"panel: {d.Code.nunique()} KVIs, {d.Week.nunique()} weeks, {len(d)} rows; "
      f"dropped {len(set(g.Code) - set(d.Code))} KVIs")

# ---------- 4. fit (two-way fixed effects, clustered by article) ----------
class Fit:
    """OLS with fixed effects as dummies, SE clustered by article (numpy only: scipy DLLs are blocked here)"""
    def __init__(self, df, y, xs, fe=("Code", "Wk"), cluster=True):
        self.xs, self.fe = list(xs), list(fe)
        X = self.design(df)
        self.cols = X.columns
        Xv, yv = X.to_numpy(float), df[y].to_numpy(float)
        b, *_ = np.linalg.lstsq(Xv, yv, rcond=None)
        u = yv - Xv @ b
        XtXi = np.linalg.pinv(Xv.T @ Xv)
        n, kk = Xv.shape
        if cluster:
            ids = pd.factorize(df.Code)[0]
            meat = np.zeros((kk, kk))
            for gi in np.unique(ids):
                sg = Xv[ids == gi].T @ u[ids == gi]
                meat += np.outer(sg, sg)
            G_ = len(np.unique(ids))
            V = XtXi @ meat @ XtXi * G_ / (G_ - 1) * (n - 1) / (n - kk)
        else:
            V = XtXi * (u @ u) / (n - kk)
        self.params = pd.Series(b, self.cols)
        self.bse = pd.Series(np.sqrt(np.clip(np.diag(V), 0, None)), self.cols)
        self.pvalues = pd.Series([math.erfc(abs(t) / math.sqrt(2)) if se > 0 else np.nan
                                  for t, se in zip(b / np.where(self.bse > 0, self.bse, np.nan), self.bse)], self.cols)
        self.resid = pd.Series(u, df.index)

    def design(self, df):
        parts = [pd.Series(1.0, df.index, name="Intercept"), df[self.xs].astype(float)]
        for f in self.fe:
            parts.append(pd.get_dummies(df[f], prefix=f, drop_first=False, dtype=float))
        X = pd.concat(parts, axis=1)
        return X.reindex(columns=self.cols, fill_value=0.0) if hasattr(self, "cols") else X

    def predict(self, df):
        return pd.Series(self.design(df).to_numpy(float) @ self.params.to_numpy(), df.index)


X_FULL = ["Gap", "GapPos", "lnStores", "OOS_Share"]
m = Fit(d, "y", X_FULL)
coef = pd.DataFrame({"Coef": m.params, "SE": m.bse, "p": m.pvalues}).loc[["Gap", "GapPos", "lnStores", "OOS_Share"]]
# free check: own price and competitor price both estimated from the 20 weeks only
m_free = Fit(d.assign(lnP=np.log(d.Price_KZ), lnComp=np.log(d.Comp_Unit), lnU=np.log(d.Units)),
             "lnU", ["lnP", "lnComp", "lnStores", "OOS_Share"])
free = pd.DataFrame({"Coef": m_free.params, "SE": m_free.bse, "p": m_free.pvalues}).loc[["lnP", "lnComp"]]
print(coef.round(3)); print(free.round(3))

# by MainGroup, shrunk to the overall value
G1, G2 = m.params.Gap, m.params.GapPos
rows = []
for mg, dd in d.groupby("MainGroup"):
    if dd.Code.nunique() >= 3 and dd.Gap.std() > 0.01:
        try:
            mm = Fit(dd, "y", X_FULL)
            rows.append({"MainGroup": mg, "KVIs": dd.Code.nunique(), "g1_raw": mm.params.Gap, "g1_se": mm.bse.Gap})
            continue
        except Exception:
            pass
    rows.append({"MainGroup": mg, "KVIs": dd.Code.nunique(), "g1_raw": np.nan, "g1_se": np.nan})
grp = pd.DataFrame(rows)
v = grp.dropna()
tau2 = max(0.0, v.g1_raw.var() - (v.g1_se ** 2).mean()) if len(v) > 1 else 0.0
grp["Weight"] = np.where(grp.g1_raw.notna(), tau2 / (tau2 + grp.g1_se ** 2), 0.0)
grp["g1"] = grp.Weight * grp.g1_raw.fillna(0) + (1 - grp.Weight) * G1
grp["g2"] = G2
print(grp.round(3))

# ---------- 5. holdout test (last 4 weeks unseen) ----------
lag = g[["Code", "Week", "Units", "Price_KZ"]].assign(Week=g.Week + pd.Timedelta(days=7)).rename(
    columns={"Units": "Units_lag", "Price_KZ": "Price_lag"})
d = d.merge(lag, on=["Code", "Week"], how="left")
d["lnLag"] = np.log(d.Units_lag.where(d.Units_lag > 0))
d["yLag"] = d.lnLag - d.Elasticity * np.log(d.Price_lag)          # last week's demand level, own price taken out
wk = sorted(d.Week.unique())
X_CAL = ["lnStores", "OOS_Share", "Payday_Week", "Holidays_In_Week"]   # no week effects: they can't be forecast
res = []
for lagged in (False, True):                       # weekly level only / plus last week's sales (one week ahead)
    dd_ = d.dropna(subset=["yLag"]) if lagged else d
    tr, te = dd_[dd_.Week < wk[-TEST_WEEKS]], dd_[dd_.Week >= wk[-TEST_WEEKS]]
    base = X_CAL + (["yLag"] if lagged else [])
    for name, xs in [("Without competitor prices", base), ("With competitor prices", base + ["Gap", "GapPos"])]:
        mt = Fit(tr, "y", xs, fe=("Code",), cluster=False)
        smear = np.mean(np.exp(mt.resid))
        pred = np.exp(mt.predict(te) + te.Elasticity * np.log(te.Price_KZ)) * smear
        err = (pred - te.Units).abs()
        res.append({"Forecast": "one week ahead (with last week's sales)" if lagged else "4 weeks ahead (no recent sales)",
                    "Model": name, "WAPE_%": err.sum() / te.Units.sum() * 100,
                    "Median_APE_%": (err / te.Units).median() * 100, "Bias_%": (pred.sum() / te.Units.sum() - 1) * 100,
                    "Test_rows": len(te)})
test = pd.DataFrame(res)
print(test.round(2))
T1 = test[test.Forecast.str.startswith("one")].set_index("Model")["WAPE_%"]
T4 = test[test.Forecast.str.startswith("4")].set_index("Model")["WAPE_%"]

# ---------- 6. best price per KVI ----------
# latest competitor price per KVI from the newest survey (not only weeks with Fresmart sales), in Fresmart's till unit
cl = comp.merge(sc[["Scale", "Unit_OK"]], left_on="Code", right_index=True, how="left")
cl = cl[cl.Unit_OK.fillna(False).astype(bool)].sort_values("Week")
cl["Comp_Unit"], cl["Comp_Min_Unit"] = cl.Comp_Median * cl.Scale, cl.Comp_Min * cl.Scale
last = cl.groupby("Code").tail(1).set_index("Code")[["Week", "Comp_Unit", "Comp_Min_Unit", "Comp_Stores"]]
grid = np.round(np.arange(-MAX_CUT, MAX_RISE + 1e-9, 0.005), 3)
items, out = [], []
for code in sorted(set(d.Code) | set(last.index)):
    if code not in o.index or code not in meta.index:
        continue
    r, mg = o.loc[code], meta.loc[code, "MainGroup"]
    gg = grp.set_index("MainGroup").loc[mg] if mg in set(grp.MainGroup) else pd.Series({"g1": G1, "g2": G2})
    P, C, SP, B = r.P, r.C, r.Gross_P, r.Base_52w
    rec = {"Code": code, "Article": meta.loc[code, "Article"], "MainGroup": mg, "SubGroup": meta.loc[code, "SubGroup"],
           "Shelf_Price_Kz": SP, "Net_Price_Kz": P, "Cost_Kz": C, "Comp_Median_Kz": np.nan, "Comp_Min_Kz": np.nan,
           "Survey_Week": pd.NaT, "Index_now": np.nan, "Elasticity_3y": r.Elasticity, "Gap_sens": gg.g1,
           "Above_market_sens": gg.g2, "Confidence": r.Confidence, "In_model": code in set(d.Code)}
    if code not in last.index or not (B > 0 and P > 0 and C > 0 and SP > 0) or pd.isna(r.Rise):
        rec["Decision"] = "hold: no competitor price, forecast, price or cost"; out.append(rec); continue
    L = last.loc[code]
    cap = L.Comp_Unit * (1 + X_CAP) / SP - 1
    g0 = np.log(SP / L.Comp_Unit)
    rec.update(Comp_Median_Kz=L.Comp_Unit, Comp_Min_Kz=L.Comp_Min_Unit, Survey_Week=L.Week, Index_now=SP / L.Comp_Unit * 100)
    up = MAX_RISE if r.Confidence != "Low" else min(MAX_RISE, LOW_RISE)
    fl = r.Floor_Min_Chg if r.Floor_Min_Chg == r.Floor_Min_Chg else np.nan
    floor = max(C / P - 1, fl if fl == fl else -1)    # never below cost / the Sakidila +5% floor
    lo = max(floor, -MAX_CUT)
    note = ""
    if fl == fl and fl > 0:                           # below Sakidila +5%: the rise to the floor is a business rule (as in the main plan)
        req = float(np.ceil(fl * 100 - 1e-6) / 100)
        opts = np.array([req])
        note = "Sakidila +5% floor (business rule)" + (f", above the +{MAX_RISE * 100:.0f}% KVI limit" if req > up + 1e-9 else "") +                (", above the market median - review" if req > cap + 1e-9 else "")
    elif lo > up:
        opts, note = np.array([up]), "below cost: max rise, still below cost - review"
    elif cap < lo and lo <= -MAX_CUT + 1e-9:          # reaching the median needs a cut deeper than MAX_CUT
        opts, note = np.array([0.0]), f"{(1 / (1 + cap) - 1) * 100:.0f}% above the median, needs a cut over {MAX_CUT * 100:.0f}%: held - review (check pack size / competitor match)"
    elif cap < lo:
        opts, note = np.array([lo]), "market median below our cost/floor: priced at the floor - review"
    else:
        hi = min(up, cap)
        opts = np.unique(np.r_[grid[(grid >= lo - 1e-9) & (grid <= hi + 1e-9)], lo, hi])
        if cap < 0:
            note = "above market: cut to the median (rule)"
    if opts.min() <= 0 <= opts.max():
        opts = np.unique(np.r_[opts, 0.0])
    # the main plan's other rules: not on shelf -> hold; supply at risk -> no cut; overstock or a >= 15% rise in 26 weeks -> no rise
    rules = []
    if not bool(r.get("in_scope", True)):
        opts, rules = np.array([0.0]), ["not on shelf / no stock: held"]
    else:
        if bool(r.get("Supply_Risk", False)) and (opts < 0).any():
            opts, rules = opts[opts >= 0] if (opts >= 0).any() else np.array([0.0]), rules + ["supply at risk: no cut"]
        if (bool(r.get("Overstock", False)) or (r.get("Repriced_26w_%", 0) or 0) >= 15) and (opts > 0).any() and not (fl == fl and fl > 0):
            opts, rules = opts[opts <= 0] if (opts <= 0).any() else np.array([0.0]), rules + ["overstock or recent big rise: no rise"]
    rule_txt = "; ".join(rules)

    def units(x, k=1.0, r=r, gg=gg, g0=g0, B=B):  # noqa: E306
        x = np.asarray(x, float)
        own = np.where(x > 0, (1 + x) ** (k * r.Rise), (1 + x) ** (k * r.Cut))
        gap = np.exp(k * (gg.g1 * np.log1p(x) + gg.g2 * (np.maximum(g0 + np.log1p(x), 0) - max(g0, 0))))
        return B * own * gap
    # the main plan's unit-loss limit per article: 10% class A, 15% others (15% on scarcity lines); cautious case for Low confidence
    vcap = 0.15 if code in SCARCITY else (0.10 if r.get("ABC") == "A" else 0.15)
    kc = 1.5 if r.Confidence == "Low" else 1.0
    okv = (units(opts, kc) / units([0.0], kc)[0] - 1 >= -vcap - 1e-9) | (opts <= 0)
    if not okv.all() and not (fl == fl and fl > 0):
        opts = opts[okv] if okv.any() else np.array([0.0])
        if len(opts) and opts.max() <= 0 and not rule_txt:
            rule_txt = f"unit-loss limit ({vcap * 100:.0f}% a year): no rise"
    u = units(opts)
    items.append(dict(rec=rec, opts=opts, u=u, gp=u * (P * (1 + opts) - C), u0=units([0.0])[0], gp0=units([0.0])[0] * (P - C),
                      units=units, note=note, rules=rule_txt, cap=cap, up=up, P=P, C=C, SP=SP, L=L))
    out.append(rec)


def pick(lam):
    """best option per KVI for GP + lam x units (lam > 0 pulls toward keeping units).
    The units limit only scales rises back: no option below min(0, the GP-best move) is opened by it,
    so it never 'buys' units with cuts that lose GP."""
    ch = []
    for it in items:
        sc_ = it["gp"] + lam * it["u"]
        if lam > 0:
            sc_ = np.where(it["opts"] >= min(0.0, it["x0"]) - 1e-9, sc_, -np.inf)
        j = int(np.argmax(sc_))
        z = np.where(np.isclose(it["opts"], 0))[0]
        if len(z) and sc_[j] - sc_[z[0]] < 0.001 * abs(it["gp0"]) and not it["note"]:
            j = z[0]
        ch.append(j)
    return ch


def units_chg(ch):
    return sum(it["u"][j] for it, j in zip(items, ch)) / sum(it["u0"] for it in items) - 1


lam, ch = 0.0, pick(0.0)
for it, j in zip(items, ch):
    it["x0"] = it["opts"][j]
if units_chg(ch) < -UNIT_LOSS_MAX:                 # total KVI units may fall at most UNIT_LOSS_MAX
    a, b = 0.0, 1.0
    while units_chg(pick(b)) < -UNIT_LOSS_MAX and b < 1e9:
        b *= 2
    for _ in range(60):
        mid = (a + b) / 2
        a, b = (mid, b) if units_chg(pick(mid)) < -UNIT_LOSS_MAX else (a, mid)
    lam, ch = b, pick(b)

for it, j in zip(items, ch):
    rec, best, units, P, C, SP, L = it["rec"], it["opts"][j], it["units"], it["P"], it["C"], it["SP"], it["L"]
    u1 = it["u"][j]
    tag = (it["rules"] if it["rules"] and abs(best) < 1e-9 else "") or it["note"] or ("capped at market median" if best > 0 and abs(best - it["cap"]) < 0.003 and it["cap"] <= it["up"]
                         else "max rise" if best > 0 and abs(best - it["up"]) < 1e-9 else "")
    rec.update(Change_pct=best * 100, New_Shelf_Price_Kz=SP * (1 + best), Index_new=SP * (1 + best) / L.Comp_Unit * 100,
               Units_52w_now=it["u0"], Units_52w_new=u1, Units_chg_pct=(u1 / it["u0"] - 1) * 100,
               GP_52w_now_USD=it["gp0"] / FX, GP_52w_new_USD=it["gp"][j] / FX, GP_gain_USD=(it["gp"][j] - it["gp0"]) / FX,
               GP_gain_cautious_USD=(units([best], 1.5)[0] * (P * (1 + best) - C) - units([0.0], 1.5)[0] * (P - C)) / FX,
               Margin_now_pct=(1 - C / P) * 100, Margin_new_pct=(1 - C / (P * (1 + best))) * 100,
               Decision=("raise" if best > 0.0005 else "cut" if best < -0.0005 else "hold") + (f" ({tag})" if tag else ""))
res_df = pd.DataFrame(out).sort_values("GP_gain_USD", ascending=False)
t = res_df.dropna(subset=["GP_gain_USD"])
w = t.Units_52w_now * t.Shelf_Price_Kz
summary = pd.DataFrame([
    ("KVIs in the reports (ACTIVE)", int(meta.index.isin(o.index).sum())),
    ("KVIs in the model", d.Code.nunique()),
    ("KVIs priced", len(t)),
    ("Weeks trained", d.Week.nunique()),
    ("Rows (KVI x week)", len(d)),
    ("Latest survey", str(comp.Week.max().date())),
    ("Fresmart sales to", str(cw.Week.max().date())),
    ("Price cap: shelf price <= competitor median x", f"{1 + X_CAP:.2f}"),
    ("Max rise per KVI", f"{MAX_RISE * 100:.0f}%"),
    ("Max fall in total KVI units", f"{UNIT_LOSS_MAX * 100:.0f}%"),
    ("Gap sensitivity g1 (overall)", f"{G1:.2f} (se {m.bse.Gap:.2f}, p {m.pvalues.Gap:.3f})"),
    ("Extra when above market g2", f"{G2:.2f} (se {m.bse.GapPos:.2f}, p {m.pvalues.GapPos:.3f})"),
    ("Holdout error, 1 week ahead: without / with competitor", f"{T1['Without competitor prices']:.1f}% / {T1['With competitor prices']:.1f}%"),
    ("Holdout error, 4 weeks ahead: without / with competitor", f"{T4['Without competitor prices']:.1f}% / {T4['With competitor prices']:.1f}%"),
    ("Raise / cut / hold", f"{(t.Change_pct > 0.05).sum()} / {(t.Change_pct < -0.05).sum()} / {(t.Change_pct.abs() <= 0.05).sum()}"),
    ("GP now, 52 weeks ($)", round(t.GP_52w_now_USD.sum())),
    ("GP gain likely ($)", round(t.GP_gain_USD.sum())),
    ("GP gain cautious ($)", round(t.GP_gain_cautious_USD.sum())),
    ("Units change (%)", round((t.Units_52w_new.sum() / t.Units_52w_now.sum() - 1) * 100, 2)),
    ("Price index vs median now (sales-weighted)", round(np.average(t.Index_now, weights=w), 1)),
    ("Price index vs median new (sales-weighted)", round(np.average(t.Index_new, weights=w), 1)),
], columns=["Item", "Value"])
print(summary.to_string(index=False))

d[["Code", "Week", "Units", "Price_KZ", "Comp_Unit", "Comp_Min_Unit", "Gap", "Stores_Selling", "OOS_Share",
   "Elasticity", "Comp_Carried", "MainGroup"]].to_parquet("clean/competitors/kvi_model_panel.parquet", index=False)
res_df.to_parquet("clean/competitors/kvi_best_prices.parquet", index=False)
with pd.ExcelWriter(OUT_X) as xw:
    summary.to_excel(xw, sheet_name="Summary", index=False)
    res_df.round(3).to_excel(xw, sheet_name="Best prices", index=False)
    pd.concat([coef.assign(Model="Main (own elasticity from 3-year model)"),
               free.assign(Model="Free check (20 weeks only)")]).round(4).to_excel(xw, sheet_name="Model")
    grp.round(4).to_excel(xw, sheet_name="By MainGroup", index=False)
    test.round(2).to_excel(xw, sheet_name="Holdout test", index=False)
    sc.reset_index().merge(meta, left_on="Code", right_index=True).round(3).to_excel(xw, sheet_name="Unit scale", index=False)
    dropped.to_excel(xw, sheet_name="Dropped", index=False)
print("written", OUT_X)

# ---------- 7. studio data (dashboard/studio/data/kvi.json) ----------
import json
from datetime import datetime as _dt


def rnd(v, n=2):
    return None if v is None or (isinstance(v, float) and not np.isfinite(v)) or pd.isna(v) else round(float(v), n)


dates = sorted(k.Survey_Date.dt.normalize().unique())
di = {pd.Timestamp(x): i for i, x in enumerate(dates)}
kk = k.dropna(subset=["Price_Clean_Kz"]).assign(D=k.Survey_Date.dt.normalize())
scl = sc.Scale.where(sc.Unit_OK.fillna(False).astype(bool))
hist = {}
for code, gk in k.assign(D=k.Survey_Date.dt.normalize()).groupby("Code"):
    s_ = scl.get(code, np.nan)
    f = s_ if s_ == s_ else 1.0                       # till unit where the report unit lines up, else the report's own unit
    arr = lambda ser: [rnd(ser.get(x, np.nan) * f, 1) for x in dates]
    gc = kk[kk.Code == code]
    chains = {ch: arr(gch.groupby("D").Price_Clean_Kz.median()) for ch, gch in gc.groupby("Chain")}
    hist[code] = {"fm": arr(gk.groupby("D").Fresmart_Price_Kz.first()), "med": arr(gc.groupby("D").Price_Clean_Kz.median()),
                  "min": arr(gc.groupby("D").Price_Clean_Kz.min()), "chains": chains, "till_unit": bool(s_ == s_), "f": rnd(f, 6),
                  "stores": {st: arr(gst.groupby("D").Price_Clean_Kz.first()) for st, gst in gc.groupby("Store")}}
mkt = []                                             # Fresmart (report) vs market median, geometric index per survey
for x in dates:
    z = kk[kk.D == x].groupby("Code").agg(med=("Price_Clean_Kz", "median"), fm=("Fresmart_Price_Kz", "first")).dropna()
    mkt.append(rnd(np.exp(np.log(z.fm / z.med).mean()) * 100, 1) if len(z) else None)
# price movement since the first survey: chain-linked Jevons (same articles in both surveys), market median vs Fresmart
lv_m, lv_f, n_pairs = [100.0], [100.0], [None]
pm = kk.groupby(["Code", "D"]).Price_Clean_Kz.median().unstack()
pf = k.assign(D=k.Survey_Date.dt.normalize()).groupby(["Code", "D"]).Fresmart_Price_Kz.first().unstack()
for a_, b_ in zip(dates[:-1], dates[1:]):
    a_, b_ = pd.Timestamp(a_), pd.Timestamp(b_)
    both = pm[[a_, b_]].dropna() if a_ in pm and b_ in pm else pd.DataFrame()
    bf = pf[[a_, b_]].dropna() if a_ in pf and b_ in pf else pd.DataFrame()
    bf = bf[bf.index.isin(both.index)]
    lv_m.append(lv_m[-1] * (np.exp(np.log(both[b_] / both[a_]).mean()) if len(both) else 1.0))
    lv_f.append(lv_f[-1] * (np.exp(np.log(bf[b_] / bf[a_]).mean()) if len(bf) else 1.0))
    n_pairs.append(int(len(bf)))
level = {"market": [rnd(v, 2) for v in lv_m], "fresmart": [rnd(v, 2) for v in lv_f], "pairs": n_pairs}
# Fresmart index vs the median per KVI and survey (history heatmap)
# Fresmart's chain till price (this article's unit scale) / competitor median; the surveyed Cuca price where no sales week yet
till = g[g.Unit_OK.fillna(False).astype(bool) & ~g.Comp_Carried & g.Comp_Unit.notna() & (g.Price_KZ > 0)]
till = (till.Price_KZ / till.Comp_Unit * 100).groupby([till.Code, till.Week]).first()
idx_hist = {}
for code_ in pm.index:
    row = []
    for x in dates:
        x = pd.Timestamp(x); wk_ = x - pd.Timedelta(days=x.weekday())
        v = till.get((code_, wk_), np.nan)
        if not v == v and code_ in pf.index:
            v = pf.loc[code_].get(x, np.nan) / pm.loc[code_].get(x, np.nan) * 100
        row.append(rnd(v, 1))
    if sum(v is not None for v in row) >= 3:
        idx_hist[code_] = row
cols = ["Code", "Article", "MainGroup", "SubGroup", "Shelf_Price_Kz", "Cost_Kz", "Comp_Median_Kz", "Comp_Min_Kz", "Index_now",
        "Change_pct", "New_Shelf_Price_Kz", "Index_new", "Units_chg_pct", "GP_52w_now_USD", "GP_gain_USD", "GP_gain_cautious_USD",
        "Margin_now_pct", "Margin_new_pct", "Gap_sens", "Elasticity_3y", "Confidence", "Decision", "In_model"]
rows = [[(None if pd.isna(v) else v) if not isinstance(v, (float, np.floating)) else rnd(v, 2) for v in r_]
        for r_ in res_df[cols].itertuples(index=False)]
files = sorted({f_ for f_ in k.File.unique()})
studio = {"generated": _dt.now().strftime("%d %b %Y %H:%M"), "dates": [pd.Timestamp(x).strftime("%Y-%m-%d") for x in dates],
          "files": len(files), "stores": int(k.Store.nunique()), "latest_survey": pd.Timestamp(dates[-1]).strftime("%d %b %Y"),
          "sales_to": cw.Week.max().strftime("%d %b %Y"), "market_index": mkt,
          "limits": {"cap_pct": X_CAP * 100, "max_rise_pct": MAX_RISE * 100, "max_cut_pct": MAX_CUT * 100, "unit_loss_max_pct": UNIT_LOSS_MAX * 100},
          "model": {"g1": rnd(G1, 3), "g1_se": rnd(m.bse.Gap, 3), "g1_p": rnd(m.pvalues.Gap, 4), "g2": rnd(G2, 3), "g2_p": rnd(m.pvalues.GapPos, 4),
                    "kvis": int(d.Code.nunique()), "weeks": int(d.Week.nunique()), "rows": int(len(d)),
                    "wape1_without": rnd(T1["Without competitor prices"], 1), "wape1_with": rnd(T1["With competitor prices"], 1),
                    "wape4_without": rnd(T4["Without competitor prices"], 1), "wape4_with": rnd(T4["With competitor prices"], 1),
                    "test_weeks": TEST_WEEKS, "lam": rnd(lam, 4)},
          "summary": {k_: (v_.item() if hasattr(v_, "item") else v_) for k_, v_ in summary.values},
          "columns": cols, "rows": rows, "hist": hist, "level": level, "idx_hist": idx_hist}
with open("dashboard/studio/data/kvi.json", "w", encoding="utf-8") as fh:
    json.dump(studio, fh, separators=(",", ":"), default=str)
print("written dashboard/studio/data/kvi.json")
