"""All-SKU project, phase D10: like articles (same short description) - cross-price elasticity and shared price sensitivity.

Like-article family = ACTIVE articles in the same SubGroup with the same real short description (ShortDesc_Real), 2+ members.

D10a Cross-price elasticity: for each family member, on its store-week rows (same sample and filters as
     allsku_elasticity.py), ln units on its own real price, the price of its like articles (sales-weighted average of the
     other members' ln real price in the same store-week, leave-one-out), the SubGroup price level and the controls;
     store fixed effects, SEs clustered by store. Cross > 0: when the like articles get dearer, this one sells more.
D10b Shrinkage: each article's cross effect is pulled toward its family mean, the family mean toward the chain-wide mean
     (empirical Bayes, as D3). Bounded 0 .. 60% of the article's own elasticity (a like article never wins back more than
     60% of what the price move loses, as the SubGroup diversion cap).
D10c Shared price sensitivity: each member's elasticities (overall, rise, cut, cautious) pulled toward the family's
     sales-weighted mean, by evidence: High confidence keeps 70% of its own value, Medium 50%, Low 30%.

The optimiser (allsku_optimise.py) moves each family as one block (same % change), with the cross effect in the units.
Outputs: clean/allsku/cross_elasticity.parquet, analysis/allsku/cross_elasticity.xlsx
Run:  python scripts/allsku_cross.py
"""
from pathlib import Path

import numpy as np
import pandas as pd
from joblib import Parallel, delayed

from allsku_elasticity import CONTROLS, MIN_SD, SE_FLOOR, demean, load, ols_cluster

ROOT = Path(__file__).resolve().parents[1]
CL, OUT = ROOT / "clean" / "allsku", ROOT / "analysis" / "allsku"
MAX_CROSS_SHARE = 0.60
OWN_WEIGHT = {"High": 0.70, "Medium": 0.50, "Low": 0.30}
MIN_ROWS = 60


def families(sc):
    s = sc[sc.in_scope.fillna(False).astype(bool) & sc.ShortDesc_Real.fillna(False).astype(bool)]
    key = s.SubGroup.astype(str) + " | " + s.ShortDesc.astype(str)
    n = key.map(key.value_counts())
    return key[n >= 2].rename("Family")


def sibling_index(d, fam, w):
    """per row: sales-weighted mean ln real price of the other family members sold in the same store-week"""
    d = d[d.Code.isin(fam.index)].copy()
    d["Family"] = d.Code.map(fam)
    d["w"] = d.Code.map(w).fillna(0).clip(lower=1e-6)
    d["wp"] = d.w * d.ln_Price_Real
    g = d.groupby(["Family", "Plant", "Week"])
    S, W = g.wp.transform("sum"), g.w.transform("sum")
    oth = W - d.w
    d["ln_Sib_Price"] = np.where(oth > 1e-9, (S - d.wp) / oth.where(oth > 1e-9, 1), np.nan)
    return d[d.ln_Sib_Price.notna()]


def estimate(code, d):
    out = {"Code": code, "Rows_Cross": len(d)}
    if len(d) < MIN_ROWS:
        return out
    gs = d.Plant.astype("category").cat.codes.to_numpy()
    ns = gs.max() + 1
    y = demean(d.ln_Qty.to_numpy(), gs, ns)
    own = demean(d.ln_Price_Real.to_numpy(), gs, ns)
    sib = demean(d.ln_Sib_Price.to_numpy(), gs, ns)
    cat = demean(d.ln_Cat_Index.to_numpy(), gs, ns)
    out["Sib_Price_SD"] = float(np.sqrt((sib ** 2).mean()))
    if out["Sib_Price_SD"] < MIN_SD or np.sqrt((own ** 2).mean()) < MIN_SD:
        return out
    C = np.column_stack([demean(d[c].to_numpy(float), gs, ns) for c in CONTROLS])
    C = C[:, C.std(axis=0) > 1e-9]
    X = np.column_stack([own, sib, cat, C]) if np.sqrt((cat ** 2).mean()) > MIN_SD else np.column_stack([own, sib, C])
    b, se = ols_cluster(X, y, gs)
    out["Own_Cond"], out["Own_Cond_SE"], out["Cross_Raw"], out["Cross_SE"] = b[0], se[0], b[1], se[1]
    out["Own_Sib_Corr"] = float(np.corrcoef(own, sib)[0, 1])
    return out


def eb(est, se, prior, tau):
    w = tau ** 2 / (tau ** 2 + se ** 2)
    return w * est + (1 - w) * prior, w


def main():
    sc = pd.read_parquet(CL / "scope.parquet").set_index("Code")
    el = pd.read_parquet(CL / "elasticity.parquet").set_index("Code")
    fam = families(sc)
    print(f"{fam.nunique()} like-article families, {len(fam)} articles", flush=True)
    d = sibling_index(load(set(fam.index)), fam, sc.Revenue_USD)
    print(f"panel {len(d):,} rows with a like-article price", flush=True)
    res = Parallel(n_jobs=8, batch_size=8, backend="threading")(delayed(estimate)(c, g) for c, g in d.groupby("Code", sort=False))
    r = pd.DataFrame(res).set_index("Code").reindex(fam.index)
    r["Family"] = fam
    r["Family_Size"] = fam.map(fam.value_counts())

    # D10b shrinkage: article -> family mean -> chain-wide mean
    ok = r.Cross_Raw.notna()
    se = r.Cross_SE.clip(lower=SE_FLOOR)
    x = r.Cross_Raw.clip(-3, 3)
    wt = 1 / se[ok] ** 2
    chain = float(np.average(x[ok], weights=wt))
    tau_chain = float(np.sqrt(max(np.average((x[ok] - chain) ** 2, weights=wt) - np.average(se[ok] ** 2, weights=wt), 0.02)))
    t = pd.DataFrame({"x": x[ok], "se": se[ok], "w": wt, "f": r.Family[ok]})
    fm = t.groupby("f").apply(lambda g: np.average(g.x, weights=g.w))
    fse = t.groupby("f").apply(lambda g: np.sqrt(1 / g.w.sum()))
    fam_mean, _ = eb(fm, fse, chain, tau_chain)
    prior = r.Family.map(fam_mean).fillna(chain)
    shr, w_own = eb(x, se, prior, tau_chain)
    r["Cross_Prior"], r["Cross_Own_Weight"] = prior, w_own
    e_ref = el.Elasticity.reindex(r.index)

    # D10c shared price sensitivity inside the family (sales-weighted family mean, kept share by confidence)
    conf = el.Confidence.reindex(r.index).fillna("Low")
    keep = conf.map(OWN_WEIGHT).fillna(0.3)
    rev = sc.Revenue_USD.reindex(r.index).fillna(0).clip(lower=1e-6)
    for c in ["Elasticity", "Rise", "Cut", "Cautious"]:
        v = el[c].reindex(r.index)
        m = (v * rev).groupby(r.Family).sum() / rev.where(v.notna()).groupby(r.Family).sum()
        r[c + "_Own"] = v
        r[c + "_F"] = (keep * v + (1 - keep) * r.Family.map(m)).where(v.notna())
    r["Elasticity_F"] = r.Elasticity_F.clip(-4, -0.2)
    r["Rise_F"] = r.Rise_F.clip(-5, -0.2)
    r["Cut_F"] = r.Cut_F.clip(-4, -0.1)
    r["Cautious_F"] = np.minimum(r.Cautious_F, r.Elasticity_F).clip(-5, -0.2)
    r["Cross"] = shr.fillna(prior).clip(lower=0)
    r["Cross"] = np.minimum(r.Cross, MAX_CROSS_SHARE * r.Elasticity_F.fillna(e_ref).abs())
    r["Measured_Cross"] = ok
    r = r.join(sc[["Name", "MainGroup", "SubGroup", "ShortDesc", "Revenue_USD"]])
    r.index.name = "Code"
    r.reset_index().to_parquet(CL / "cross_elasticity.parquet", index=False)

    sig = ok & (r.Cross_Raw / se > 1.96)
    neg = ok & (r.Cross_Raw / se < -1.96)
    summ = pd.DataFrame({"Item": ["Families (same SubGroup + short description, 2+ articles)", "Articles in families", "Articles with a cross estimate",
                                  "Cross > 0 and significant (p<5%)", "Cross < 0 and significant (complements)", "Chain-wide mean cross elasticity",
                                  "Spread between articles (tau)", "Median final cross", "Median final cross / own elasticity",
                                  "Median change in elasticity from sharing (abs)"],
                         "Value": [fam.nunique(), len(fam), int(ok.sum()), int(sig.sum()), int(neg.sum()), round(chain, 3), round(tau_chain, 3),
                                   round(float(r.Cross.median()), 3), round(float((r.Cross / r.Elasticity_F.abs()).median()), 3),
                                   round(float((r.Elasticity_F - r.Elasticity_Own).abs().median()), 3)]})
    fams = r.groupby("Family").agg(Articles=("Name", "size"), Revenue_USD=("Revenue_USD", "sum"), Cross_mean=("Cross", "mean"),
                                   Cross_raw_mean=("Cross_Raw", "mean"), Elasticity_own_min=("Elasticity_Own", "min"), Elasticity_own_max=("Elasticity_Own", "max"),
                                   Elasticity_shared_min=("Elasticity_F", "min"), Elasticity_shared_max=("Elasticity_F", "max")).sort_values("Revenue_USD", ascending=False)
    with pd.ExcelWriter(OUT / "cross_elasticity.xlsx") as xw:
        summ.to_excel(xw, sheet_name="Summary", index=False)
        fams.round(3).to_excel(xw, sheet_name="Families")
        r.reset_index().round(3).to_excel(xw, sheet_name="Articles", index=False)
    pd.set_option("display.width", 200)
    print(summ.to_string(index=False))
    print(fams.head(15).round(2).to_string())


if __name__ == "__main__":
    main()
