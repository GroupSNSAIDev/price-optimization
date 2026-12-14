"""Store-class prices for imported articles: class C (and P, the province stores) keep the plan's price; class A and class B
get their own price, set by the model from how each class's customers react to price.

Scope: imported articles (article master PurchaseType Import) on the shelf, with a plan price, cost and forecast.
KVIs, Power SKUs (Fast movers) and SOPH (imported, sold per KG) keep one base price in every store: class prices only for the
other imported articles.
Store class: model_weekly Store_Class (= Formal Location Master 'ST CLASS': A, B, C, P).

1. Class price sensitivity (per MainGroup, pooled over its imported articles)
   ln units(i,s,w) = article x store + article x week + b_A lnP x A + b_B lnP x B + b_P lnP x P + b_C lnP + e
   Article x week effects take out every chain-wide move (season, promotions, chain prices), so b_c - b_C is how much more
   (or less) class c's units move with the same price change than class C's. Two-way demeaning (alternating projections),
   weeks with a stock-out and outside the model sample left out, SE clustered by article, MainGroup values shrunk to the
   all-imports value (empirical Bayes).
2. Per article: chain sensitivity E (3-year model, rise / cut) split into classes so that the class-volume-weighted average
   stays E:  E_c = E + d_c - sum_k w_k d_k, with d_c = b_c - b_C and w_k = class share of the article's units (52 weeks).
3. Per article and class A / B: the plan's C move + (the best move for the class's sensitivity - the best move for C's
   sensitivity), so a class price differs from C only by how its customers react (the plan's group rules stay in the C move);
   best move = max gross profit after IVA on the class's own 52-week volume (Base_52w x class share), limits as the plan: rise <= 8% (Low confidence 5%), cut <= 10%, never below cost, the Sakidila +5%
   floor, unit loss <= 10% class-A articles / 15% others; KVIs priced against competitors: rise <= 3% and at or under the
   competitor median. Shelf price rounded to Fresmart endings. Switching between store classes is not modelled.
Outputs: clean/allsku/class_prices.parquet, analysis/allsku/class_prices.xlsx, dashboard/studio/data/class_prices.json
Run after the plan (allsku_finalise.py):  python scripts/class_prices.py
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

import pilot_recommend as R

ROOT = Path(__file__).resolve().parents[1]
CL, OUT, ST = ROOT / "clean" / "allsku", ROOT / "analysis" / "allsku", ROOT / "dashboard" / "studio" / "data"
FX = 1050.0
CLASSES = ["A", "B", "C", "P"]
MAX_RISE, LOW_RISE, MAX_CUT, KVI_RISE = 0.08, 0.05, 0.10, 0.03
VOL_CAP = {"A": 0.10}
GRID = np.round(np.arange(-MAX_CUT, MAX_RISE + 1e-9, 0.005), 3)

# ---------- scope: imported articles on the shelf, in the plan ----------
m = pd.read_parquet(ROOT / "checkpoints" / "dim_article_master.parquet", columns=["ArticalCode", "PurchaseType", "Active_status", "SalesUOM"])
m["Code"] = m.ArticalCode.astype(str).str.lstrip("0")
imp = set(m[(m.PurchaseType == "Import") & (m.Active_status == "ACTIVE")].Code)
pl = pd.read_parquet(CL / "price_list.parquet")
pl["Code"] = pl.Code.astype(str)
pl = pl[pl.Code.isin(imp) & pl.in_scope.fillna(False).astype(bool) & (pl.P > 0) & (pl.C > 0) & (pl.Base_52w > 0) & pl.Rise.notna()].set_index("Code")
print(f"imported articles on the shelf in the plan: {len(pl)}")

# ---------- 1. class price sensitivity ----------
t = pq.read_table(CL / "model_weekly.parquet", columns=["Week", "Plant", "Code", "Qty_Clean", "Realized_Price_KZ", "Store_Class", "In_Model_Sample", "Out_Of_Stock"],
                  filters=[("Code", "in", list(pl.index))])
d = t.to_pandas()
d = d[d.Store_Class.isin(CLASSES)]
share = (d[d.Week > d.Week.max() - pd.Timedelta(weeks=52)].groupby(["Code", "Store_Class"]).Qty_Clean.sum().unstack(fill_value=0)
         .reindex(columns=CLASSES, fill_value=0))
share = share.div(share.sum(axis=1).replace(0, np.nan), axis=0).fillna(0)
stores_by_class = d[d.Week > d.Week.max() - pd.Timedelta(weeks=8)].groupby("Store_Class").Plant.nunique().to_dict()
e = d[d.In_Model_Sample.astype(bool) & ~d.Out_Of_Stock.fillna(False).astype(bool) & (d.Qty_Clean > 0) & (d.Realized_Price_KZ > 0)].copy()
e["y"], e["x"] = np.log(e.Qty_Clean), np.log(e.Realized_Price_KZ)
e["MainGroup"] = e.Code.map(pl.MainGroup)
for c in ["A", "B", "P"]:
    e["x" + c] = e.x * (e.Store_Class == c)
VARS = ["x", "xA", "xB", "xP"]


def demean(df, cols, keys, it=12):
    v = df[cols].to_numpy(float).copy()
    gs = [pd.factorize(df[k[0]].astype(str) + "|" + df[k[1]].astype(str))[0] for k in keys]
    for _ in range(it):
        for g in gs:
            n = np.bincount(g)
            for j in range(v.shape[1]):
                v[:, j] -= (np.bincount(g, weights=v[:, j]) / np.maximum(n, 1))[g]
    return v


def fit(df):
    v = demean(df, ["y"] + VARS, [("Code", "Plant"), ("Code", "Week")])
    y, X = v[:, 0], v[:, 1:]
    XtXi = np.linalg.pinv(X.T @ X)
    b = XtXi @ X.T @ y
    u = y - X @ b
    ids = pd.factorize(df.Code)[0]
    meat = np.zeros((X.shape[1], X.shape[1]))
    for gi in np.unique(ids):
        s_ = X[ids == gi].T @ u[ids == gi]
        meat += np.outer(s_, s_)
    G = len(np.unique(ids))
    V = XtXi @ meat @ XtXi * G / max(G - 1, 1)
    return pd.Series(b, VARS), pd.Series(np.sqrt(np.clip(np.diag(V), 0, None)), VARS), len(df), G


b0, se0, n0, g0 = fit(e)
print("all imports:", b0.round(3).to_dict(), "se", se0.round(3).to_dict(), n0, "rows", g0, "articles")
res = []
for mg, dg in e.groupby("MainGroup"):
    if dg.Code.nunique() >= 5 and len(dg) >= 2000:
        try:
            b, se, n, g = fit(dg)
            res.append({"MainGroup": mg, "Articles": g, "Rows": n, **{f"d{c}_raw": b["x" + c] for c in "ABP"}, **{f"d{c}_se": se["x" + c] for c in "ABP"}})
            continue
        except Exception as ex:          # noqa: BLE001
            print("fit failed", mg, ex)
    res.append({"MainGroup": mg, "Articles": dg.Code.nunique(), "Rows": len(dg)})
cls = pd.DataFrame(res)
for c in "ABP":                                         # empirical Bayes shrinkage to the all-imports value
    raw, se = cls.get(f"d{c}_raw"), cls.get(f"d{c}_se")
    if raw is None:
        cls[f"d{c}"] = b0["x" + c]; continue
    ok = raw.notna()
    tau2 = max(0.0, raw[ok].var() - (se[ok] ** 2).mean()) if ok.sum() > 1 else 0.0
    w = np.where(ok, tau2 / (tau2 + se.fillna(1e9) ** 2), 0.0)
    cls[f"d{c}"] = w * raw.fillna(0) + (1 - w) * b0["x" + c]
    cls[f"w{c}"] = w
print(cls.round(3).to_string())
dmap = cls.set_index("MainGroup")[["dA", "dB", "dP"]]

# ---------- 2-3. class sensitivity per article and the best A / B prices ----------
kvi = pd.read_parquet(ROOT / "clean" / "competitors" / "kvi_best_prices.parquet").assign(Code=lambda x: x.Code.astype(str)).set_index("Code") \
    if (ROOT / "clean" / "competitors" / "kvi_best_prices.parquet").exists() else pd.DataFrame()
# one base price in every store for KVIs, Power SKUs (Fast movers) and SOPH (imported, sold per KG): class prices only for the other imports
sel = pd.read_parquet(CL / "import_selection.parquet").assign(Code=lambda x: x.Code.astype(str)).set_index("Code")
uom = m.drop_duplicates("Code").set_index("Code").SalesUOM.fillna("").str.upper()


def group_of(code):
    if (code in kvi.index and kvi.loc[code, "Change_pct"] == kvi.loc[code, "Change_pct"]) or sel.Role.get(code) == "KVI":
        return "KVI"
    if sel.Role.get(code) == "Fast mover":
        return "Power SKU"
    if uom.get(code) == "KG":
        return "SOPH"
    return "Other import"


out = []
for code, r in pl.iterrows():
    dd = dmap.loc[r.MainGroup] if r.MainGroup in dmap.index else pd.Series({"dA": b0.xA, "dB": b0.xB, "dP": b0.xP})
    w = share.loc[code] if code in share.index else pd.Series({"A": .35, "B": .35, "C": .1, "P": .2})
    dc = {"A": dd.dA, "B": dd.dB, "C": 0.0, "P": dd.dP}
    avg = sum(w[c] * dc[c] for c in CLASSES)
    base_x = float(r["Final_Change_%"] or 0) / 100                             # C and P: the plan's change (after rounding)
    P, C, B = r.P, r.C, r.Base_52w
    fl = r.Floor_Min_Chg if r.Floor_Min_Chg == r.Floor_Min_Chg else np.nan
    is_kvi = code in kvi.index and kvi.loc[code, "Change_pct"] == kvi.loc[code, "Change_pct"]
    up = KVI_RISE if is_kvi else (LOW_RISE if r.Confidence == "Low" else MAX_RISE)
    if is_kvi and kvi.loc[code, "Index_now"] == kvi.loc[code, "Index_now"]:
        up = min(up, 100 / kvi.loc[code, "Index_now"] - 1)
    lo = max(C / P - 1, -MAX_CUT, fl if fl == fl else -1)
    vcap = VOL_CAP.get(r.ABC, 0.15)
    rec = {"Code": code, "Group": group_of(code), "Class_Pricing": group_of(code) == "Other import", "Name": r.Name, "MainGroup": r.MainGroup, "SubGroup": r.SubGroup, "Sales_UOM": r.Sales_UOM, "Is_KVI": bool(is_kvi),
           "Confidence": r.Confidence, "Shelf_Price_KZ": r.Shelf_Price_KZ, "Elasticity": r.Elasticity, "Base_Change_%": base_x * 100}
    for c in CLASSES:
        k_ = (r.Elasticity + dc[c] - avg) / r.Elasticity if r.Elasticity else 1.0   # class sensitivity relative to the chain
        k_ = float(np.clip(k_, 0.3, 3.0))
        eR, eC = r.Rise * k_, r.Cut * k_
        Bc = B * w[c]
        rec[f"E_{c}"] = r.Elasticity * k_
        rec[f"Share_{c}_%"] = w[c] * 100
        units = lambda x: Bc * np.where(x > 0, (1 + x) ** eR, (1 + x) ** eC)
        grp = group_of(code)
        if c in ("C", "P") or Bc <= 0 or grp != "Other import":
            x = base_x
            why = "base (plan price)" if c in ("C", "P") else f"{grp}: one base price in every store" if grp != "Other import" else "no sales in this class: base"
        elif fl == fl and fl > 0:
            x, why = max(base_x, float(np.ceil(fl * 100 - 1e-6) / 100)), "Sakidila +5% floor"
        else:
            # the class's own best move minus the best move for class C (same limits, no group rules): the class difference;
            # added to the plan's C move, which carries the group rules (price order, 60% of a SubGroup, basket, min gain)
            def best(kk):
                eR_, eC_ = r.Rise * kk, r.Cut * kk
                un = lambda x_: np.where(x_ > 0, (1 + x_) ** eR_, (1 + x_) ** eC_)
                o = GRID[(GRID >= lo - 1e-9) & (GRID <= up + 1e-9)]
                o = np.unique(np.r_[o, 0.0]) if len(o) else np.array([0.0])
                o = o[(un(o) - 1 >= -vcap - 1e-9) | (o <= 0)]
                return float(o[np.argmax(un(o) * (P * (1 + o) - C))])
            kC = float(np.clip((r.Elasticity + dc["C"] - avg) / r.Elasticity, 0.3, 3.0)) if r.Elasticity else 1.0
            diff = best(k_) - best(kC)
            x = float(np.clip(base_x + diff, min(lo, base_x), max(up, base_x)))   # the plan's C move may sit outside the limits (a rule): keep it
            why = ("same as C (same price sensitivity)" if abs(diff) < 1e-9 else f"C {base_x * 100:+.1f}% {'+' if diff > 0 else '-'} {abs(diff) * 100:.1f} pts for this class's price sensitivity") +                   (" (rise limit)" if abs(x - up) < 1e-6 and x > 0 else "") + (" (KVI: competitor median / +3%)" if is_kvi and abs(x - up) < 1e-6 else "")
        u0, u1 = float(units(np.array([0.0]))[0]), float(units(np.array([x]))[0])
        cur = r.Shelf_Price_KZ
        if c in ("C", "P") or grp != "Other import" or abs(x - base_x) < 1e-9:       # the base: the plan's own rounded price
            newp = r.New_Shelf_Price_KZ if r.New_Shelf_Price_KZ == r.New_Shelf_Price_KZ else cur
        else:
            newp = R.round_shelf(cur, x * 100) if cur == cur and cur > 0 and abs(x) > 1e-9 else cur
            if newp == newp and cur == cur and cur > 0 and (newp / cur - 1) > up + 0.005 and x > 0:
                lower = [q for q in R.price_points(newp) if cur < q < newp]
                newp = max(lower) if lower else cur
        xf = newp / cur - 1 if cur == cur and cur > 0 and newp == newp else x
        gp0, gp1 = u0 * (P - C), float(units(np.array([xf]))[0]) * (P * (1 + xf) - C)
        rec.update({f"Price_{c}_KZ": newp, f"Change_{c}_%": xf * 100, f"Units_{c}_chg_%": (float(units(np.array([xf]))[0]) / u0 - 1) * 100 if u0 > 0 else 0.0,
                    f"GP_gain_{c}_$": (gp1 - gp0) / FX, f"Why_{c}": why})
    rec["GP_gain_total_$"] = sum(rec[f"GP_gain_{c}_$"] for c in CLASSES)
    rec["GP_gain_AB_vs_base_$"] = 0.0
    for c in ("A", "B"):                                   # what the class price adds over giving class c the base price
        k_ = rec[f"E_{c}"] / r.Elasticity if r.Elasticity else 1.0
        Bc = B * w[c]
        un = lambda x: Bc * ((1 + x) ** (r.Rise * k_) if x > 0 else (1 + x) ** (r.Cut * k_))
        xb, xc = base_x, rec[f"Change_{c}_%"] / 100
        rec["GP_gain_AB_vs_base_$"] += (un(xc) * (P * (1 + xc) - C) - un(xb) * (P * (1 + xb) - C)) / FX
    out.append(rec)
cp = pd.DataFrame(out)

# ---------- 4. business tiers, fine-tuned (other imports): A = base + 3..7% (anchor 5%), B = base + 2..5% (anchor 3.5%) ----------
# each article's premium tilts with its own price sensitivity in that class (sqrt of median |E| / |E|): articles customers react
# to strongly get less, insensitive ones more; A at least 1 point above B; the plan's total rise limit (+8%, Low confidence +5%)
# caps it, B then sits below A; prices rounded to Fresmart endings with at least one ending between C < B < A.
TIERS = {"A": (0.05, 0.03, 0.07), "B": (0.035, 0.02, 0.05)}
oi = cp.Class_Pricing.to_numpy()
med = {c: float(np.median(np.abs(cp.loc[oi, f"E_{c}"]))) for c in TIERS}


def pts_above(p0, n=1):
    q = p0
    for _ in range(n):
        q = min(x for x in R.price_points(q + 0.02) if x > q + 0.005)
    return q


for i in np.where(oi)[0]:
    rr = cp.iloc[i]
    r = pl.loc[rr.Code]
    base_x = rr["Base_Change_%"] / 100
    cap = max(LOW_RISE if r.Confidence == "Low" else MAX_RISE, base_x)
    cur, pc = r.Shelf_Price_KZ, rr.Price_C_KZ
    gaps = {}
    for c, (anc, lo_, hi_) in TIERS.items():
        gaps[c] = float(np.clip(anc * math.sqrt(med[c] / max(abs(rr[f"E_{c}"]), 0.05)), lo_, hi_))
    gaps["B"] = min(gaps["B"], gaps["A"] - 0.01)
    prices = {}
    for c in ("B", "A"):
        x = min(base_x + gaps[c], cap)
        p_ = R.round_shelf(cur, x * 100) if cur == cur and cur > 0 else np.nan
        floor_p = pc if c == "B" else prices["B"]
        if p_ == p_ and p_ <= floor_p + 0.005:                     # always above the class below it
            p_ = pts_above(floor_p)
        prices[c] = p_
        lo_x, hi_x = min(base_x + TIERS[c][1], cap), min(base_x + TIERS[c][2], cap)
        k_ = rr[f"E_{c}"] / r.Elasticity if r.Elasticity else 1.0
        Bc = r.Base_52w * rr[f"Share_{c}_%"] / 100
        un = lambda x_: Bc * ((1 + x_) ** (r.Rise * k_) if x_ > 0 else (1 + x_) ** (r.Cut * k_))
        xf = p_ / cur - 1 if cur == cur and cur > 0 else x
        gp_new, gp_base, gp_now = un(xf) * (r.P * (1 + xf) - r.C), un(base_x) * (r.P * (1 + base_x) - r.C), un(0.0) * (r.P - r.C)
        cp.loc[cp.index[i], [f"Price_{c}_KZ", f"Change_{c}_%", f"Units_{c}_chg_%", f"GP_gain_{c}_$", f"Why_{c}",
                             f"Range_{c}_Low_KZ", f"Range_{c}_High_KZ", f"Gap_{c}_%"]] = [
            p_, xf * 100, (un(xf) / un(0.0) - 1) * 100 if un(0.0) > 0 else 0.0, (gp_new - gp_now) / FX,
            f"base {base_x * 100:+.1f}% + {gaps[c] * 100:.1f} pts (tier {TIERS[c][0] * 100:.1f}%, tuned to sensitivity {rr[f'E_{c}']:.2f})" + (" - capped by the rise limit" if base_x + gaps[c] > cap + 1e-9 else ""),
            R.round_shelf(cur, lo_x * 100) if cur == cur and cur > 0 and lo_x > 0 else cur, R.round_shelf(cur, hi_x * 100) if cur == cur and cur > 0 and hi_x > 0 else cur, gaps[c] * 100]
        cp.loc[cp.index[i], f"GPx_{c}"] = (gp_new - gp_base) / FX
cp["GP_gain_AB_vs_base_$"] = np.where(oi, cp.get("GPx_A", 0).fillna(0) + cp.get("GPx_B", 0).fillna(0), 0.0)
cp["GP_gain_total_$"] = sum(cp[f"GP_gain_{c}_$"] for c in CLASSES)
cp = cp.drop(columns=[c for c in ("GPx_A", "GPx_B") if c in cp])
cp.to_parquet(CL / "class_prices.parquet", index=False)

summ = {"tiers": {c: {"anchor": v[0] * 100, "low": v[1] * 100, "high": v[2] * 100} for c, v in TIERS.items()}, "groups": {k: int(v) for k, v in cp.Group.value_counts().items()}, "class_priced": int(cp.Class_Pricing.sum()), "articles": int(len(cp)), "stores": {c: int(stores_by_class.get(c, 0)) for c in CLASSES},
        "sens_all": {c: round(float(b0["x" + c]), 3) for c in "ABP"}, "sens_all_se": {c: round(float(se0["x" + c]), 3) for c in "ABP"},
        "by_group": json.loads(cls.round(4).to_json(orient="records")),
        "gain_total": round(float(cp["GP_gain_total_$"].sum())), "gain_ab_vs_base": round(float(cp["GP_gain_AB_vs_base_$"].sum())),
        "diff_A": int((cp["Change_A_%"].round(1) != cp["Base_Change_%"].round(1)).sum()), "diff_B": int((cp["Change_B_%"].round(1) != cp["Base_Change_%"].round(1)).sum()),
        "avg": {c: round(float(np.average(cp[f"Change_{c}_%"], weights=cp.Shelf_Price_KZ.fillna(0) * pl.Base_52w.reindex(cp.Code).fillna(0).values * cp[f"Share_{c}_%"] / 100 + 1e-9)), 2) for c in CLASSES}}
print(json.dumps({k: v for k, v in summ.items() if k != "by_group"}, indent=1))
with pd.ExcelWriter(OUT / "class_prices.xlsx") as xw:
    pd.DataFrame([("Articles (imported, on the shelf)", summ["articles"]), ("Stores A / B / C / P (selling, last 8 weeks)", " / ".join(str(summ["stores"][c]) for c in CLASSES)),
                  ("Extra sensitivity vs C, all imports: A / B / P", " / ".join(f"{summ['sens_all'][c]:+.2f} (se {summ['sens_all_se'][c]:.2f})" for c in "ABP")),
                  ("GP gain a year, all classes ($)", summ["gain_total"]), ("Of which from class prices A, B over the base ($)", summ["gain_ab_vs_base"])],
                 columns=["Item", "Value"]).to_excel(xw, sheet_name="Summary", index=False)
    cp.round(3).to_excel(xw, sheet_name="Class prices", index=False)
    cls.round(4).to_excel(xw, sheet_name="Class sensitivity", index=False)
cols = ["Code", "Group", "Class_Pricing", "Name", "MainGroup", "SubGroup", "Sales_UOM", "Is_KVI", "Confidence", "Shelf_Price_KZ", "Base_Change_%"] + \
       [f"{p}_{c}{s}" for c in CLASSES for p, s in [("Price", "_KZ"), ("Change", "_%"), ("Units", "_chg_%"), ("GP_gain", "_$"), ("E", ""), ("Share", "_%"), ("Why", "")]] + \
       ["Range_A_Low_KZ", "Range_A_High_KZ", "Gap_A_%", "Range_B_Low_KZ", "Range_B_High_KZ", "Gap_B_%", "GP_gain_total_$", "GP_gain_AB_vs_base_$"]
cols = [c for c in cols if c in cp.columns]
rows = [[None if (isinstance(v, float) and not math.isfinite(v)) else (round(v, 3) if isinstance(v, float) else (v.item() if hasattr(v, "item") else v)) for v in r_]
        for r_ in cp[cols].itertuples(index=False)]
(ST / "class_prices.json").write_text(json.dumps({"summary": summ, "columns": cols, "rows": rows}, separators=(",", ":"), default=str), encoding="utf-8")
print("written class_prices.parquet / .xlsx / studio json")
