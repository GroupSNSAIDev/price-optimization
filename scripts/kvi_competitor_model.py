"""KVI competitor price model: train demand on Fresmart sales + competitor prices, then find the best price per KVI.

Scope: the ACTIVE KVIs in the weekly KVI shopping reports (Jun-Nov 2026).
Steps
 1. competitor market price per KVI-week (same article only: no promo, no other brand, no outlier)
 2. put it in Fresmart's till unit: per-article scale = median(till price / report FM price); unstable scale -> dropped
 3. gap = ln(Fresmart till price / competitor median)
 4. model: ln units = article + week + own elasticity (known, 3-year model) x ln price
                     + g1 x gap + g2 x max(gap, 0) + ln stores selling + stock-out share
    g1, g2 by MainGroup, shrunk to the overall value (empirical Bayes); SE clustered by article
 5. holdout test: train first weeks, test last 4; with vs without competitor terms (WAPE)
 6. optimiser: price grid per KVI, max 52-week GP, cap: shelf price <= competitor median x (1 + X)
Run: python scripts/kvi_competitor_model.py [X_pct]   (default X = 0)
"""
import sys
import numpy as np
import pandas as pd
import math

FX = 1050.0
X_CAP = float(sys.argv[1]) / 100 if len(sys.argv) > 1 else 0.0
MAX_RISE, LOW_RISE, MAX_CUT = 0.08, 0.05, 0.10
SCALE_SPREAD = 0.15          # (q75-q25)/median of the till/report ratio above this = units don't line up
TEST_WEEKS = 4
OUT_X = "analysis/competitors/kvi_price_model.xlsx"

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
wk = sorted(d.Week.unique())
tr, te = d[d.Week < wk[-TEST_WEEKS]], d[d.Week >= wk[-TEST_WEEKS]]
X_CAL = ["lnStores", "OOS_Share", "Payday_Week", "Holidays_In_Week"]   # no week effects: they can't be forecast
res = []
for name, xs in [("Without competitor prices", X_CAL), ("With competitor prices", X_CAL + ["Gap", "GapPos"])]:
    mt = Fit(tr, "y", xs, fe=("Code",), cluster=False)
    smear = np.mean(np.exp(mt.resid))
    pred = np.exp(mt.predict(te) + te.Elasticity * np.log(te.Price_KZ)) * smear
    err = (pred - te.Units).abs()
    res.append({"Model": name, "WAPE_%": err.sum() / te.Units.sum() * 100,
                "Median_APE_%": (err / te.Units).median() * 100, "Bias_%": (pred.sum() / te.Units.sum() - 1) * 100,
                "Test_rows": len(te)})
test = pd.DataFrame(res)
print(test.round(2))

# ---------- 6. best price per KVI ----------
last = (g.dropna(subset=["Comp_Unit"]).sort_values("Week").groupby("Code").tail(1)
        .set_index("Code")[["Week", "Comp_Unit", "Comp_Min_Unit", "Comp_Stores"]])
grid = np.round(np.arange(-MAX_CUT, MAX_RISE + 1e-9, 0.005), 3)
out = []
for code in sorted(set(d.Code)):
    r, mg = o.loc[code], meta.loc[code, "MainGroup"]
    gg = grp.set_index("MainGroup").loc[mg]
    P, C, GP_ = r.P, r.C, r.Gross_P
    B = r.Base_52w
    rec = {"Code": code, "Article": meta.loc[code, "Article"], "MainGroup": mg, "SubGroup": meta.loc[code, "SubGroup"],
           "Shelf_Price_Kz": GP_, "Net_Price_Kz": P, "Cost_Kz": C, "Comp_Median_Kz": np.nan, "Comp_Min_Kz": np.nan,
           "Survey_Week": pd.NaT, "Index_now": np.nan, "Elasticity_3y": r.Elasticity, "Gap_sens": gg.g1,
           "Above_market_sens": gg.g2, "Confidence": r.Confidence}
    if code not in last.index or not (B > 0 and P > 0 and C > 0):
        rec["Decision"] = "hold: no forecast, price or cost"; out.append(rec); continue
    L = last.loc[code]
    cap_gross = L.Comp_Unit * (1 + X_CAP)
    g0 = np.log(GP_ / L.Comp_Unit)
    rec.update(Comp_Median_Kz=L.Comp_Unit, Comp_Min_Kz=L.Comp_Min_Unit, Survey_Week=L.Week, Index_now=GP_ / L.Comp_Unit * 100)
    up = MAX_RISE if r.Confidence != "Low" else LOW_RISE
    up = min(up, r.Range_Up) if r.Range_Up == r.Range_Up else up
    floor = max(C / P - 1, r.Floor_Min_Chg if r.Floor_Min_Chg == r.Floor_Min_Chg else -1)   # never below cost / Sakidila floor
    cap = cap_gross / GP_ - 1
    lo = max(floor, -MAX_CUT)
    note = ""
    if lo > up:                                   # max rise still leaves it below cost / floor
        opts, note = np.array([up]), "below cost/Sakidila floor: max rise, still below it - review"
    elif cap < lo:                                # market median sits below our cost / floor
        opts, note = np.array([lo]), "market median below our cost/floor: priced at the floor - review"
    else:
        hi = min(up, cap)
        opts = np.unique(np.r_[grid[(grid >= lo - 1e-9) & (grid <= hi + 1e-9)], lo, hi])
        if cap < 0:
            note = "above market: cut to the median (rule)"
    if 0 not in np.round(opts, 3) and opts.min() <= 0 <= opts.max():
        opts = np.r_[opts, 0.0]

    def units(x, k=1.0):
        own = np.where(x > 0, (1 + x) ** (k * r.Rise), (1 + x) ** (k * r.Cut))
        gap = np.exp(k * (gg.g1 * np.log1p(x) + gg.g2 * (np.maximum(g0 + np.log1p(x), 0) - max(g0, 0))))
        return B * own * gap
    gp = units(opts) * (P * (1 + opts) - C)
    gp0 = units(np.array([0.0]))[0] * (P - C)
    best = opts[np.argmax(gp)]
    if np.max(gp) - gp0 < 0.001 * abs(gp0) and not note and 0 in np.round(opts, 3):
        best = 0.0
    u1 = units(np.array([best]))[0]
    rec.update(Change_pct=best * 100, New_Shelf_Price_Kz=GP_ * (1 + best), Index_new=GP_ * (1 + best) / L.Comp_Unit * 100,
               Units_52w_now=B, Units_52w_new=u1, Units_chg_pct=(u1 / B - 1) * 100,
               GP_52w_now_USD=gp0 / FX, GP_52w_new_USD=u1 * (P * (1 + best) - C) / FX,
               GP_gain_USD=(u1 * (P * (1 + best) - C) - gp0) / FX,
               GP_gain_cautious_USD=(units(np.array([best]), 1.5)[0] * (P * (1 + best) - C) - units(np.array([0.0]), 1.5)[0] * (P - C)) / FX,
               Margin_now_pct=(1 - C / P) * 100, Margin_new_pct=(1 - C / (P * (1 + best))) * 100,
               Max_rise_allowed_pct=min(up, cap) * 100 if cap >= floor else np.nan,
               Decision=("raise" if best > 0.0005 else "cut" if best < -0.0005 else "hold") + (f" ({note})" if note else
                         " (capped at market median)" if best > 0 and abs(best - cap) < 0.003 else ""))
    out.append(rec)
res_df = pd.DataFrame(out).sort_values("GP_gain_USD", ascending=False)
t = res_df.dropna(subset=["GP_gain_USD"])
summary = pd.DataFrame([
    ("KVIs in the reports (ACTIVE)", meta.index.isin(o.index).sum()),
    ("KVIs in the model", d.Code.nunique()),
    ("Weeks", d.Week.nunique()),
    ("Rows (KVI x week)", len(d)),
    ("Price cap: shelf price <= competitor median x", f"{1 + X_CAP:.2f}"),
    ("Gap sensitivity g1 (overall)", f"{G1:.2f} (se {m.bse.Gap:.2f}, p {m.pvalues.Gap:.3f})"),
    ("Extra when above market g2", f"{G2:.2f} (se {m.bse.GapPos:.2f}, p {m.pvalues.GapPos:.3f})"),
    ("Holdout WAPE without competitor", f"{test['WAPE_%'].iloc[0]:.1f}%"),
    ("Holdout WAPE with competitor", f"{test['WAPE_%'].iloc[1]:.1f}%"),
    ("Raise / cut / hold", f"{(t.Change_pct > 0.05).sum()} / {(t.Change_pct < -0.05).sum()} / {(t.Change_pct.abs() <= 0.05).sum()}"),
    ("GP now, 52 weeks ($)", round(t.GP_52w_now_USD.sum())),
    ("GP gain likely ($)", round(t.GP_gain_USD.sum())),
    ("GP gain cautious ($)", round(t.GP_gain_cautious_USD.sum())),
    ("Units change (%)", round((t.Units_52w_new.sum() / t.Units_52w_now.sum() - 1) * 100, 2)),
    ("Price index vs median now (sales-weighted)", round(np.average(t.Index_now, weights=t.Units_52w_now * t.Shelf_Price_Kz), 1)),
    ("Price index vs median new (sales-weighted)", round(np.average(t.Index_new, weights=t.Units_52w_now * t.Shelf_Price_Kz), 1)),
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
