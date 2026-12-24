"""All-SKU project, phase D11: cross-price elasticity BETWEEN families (e.g. bread -> butter), on top of D10 (like articles).

Question per directed pair A -> B: when article A's price moves, do article B's units move, after B's own price, its
SubGroup price level, the season, the store and the trend?  ln Q_B = b ln P_B + g ln P_A + store FE + week FE.
  g < 0  complements (A dearer -> B sells less, as bread and butter)
  g > 0  substitutes (A dearer -> B sells more)
Weekly store sales, no till receipts: a link means B's sales respond to A's price, not that they share a basket.

Steps
 1 Candidates: the 500 ACTIVE in-scope articles with the most revenue (about 79% of sales). A's price must move inside
   stores (real price SD >= 0.015 after store means).
 2 Screening: B's weekly units with store and week effects taken out; pairs whose units move together most (|corr|),
   up to 12 partners per article, never in the same like-article family (D10 already covers those).
 3 Test: the regression above with store AND week fixed effects (only differences between stores in the same week count,
   so chain-wide inflation, repricing waves and seasons drop out), SE clustered by store; A's price in a store-week =
   its last paid price in that store (carried up to 4 weeks when A had no sale).
 4 Checks a link must pass:
   a Benjamini-Hochberg false discovery rate 5% over every pair tested (many pairs -> some pass by chance otherwise)
   b placebo: A's price 8 weeks AHEAD must not "explain" B's units today (|t| < 1.96); a future price that does means
     a shared trend, not a price effect
   c stability: same sign in the first and the second half of the period
   d size: |cross| no bigger than B's own price elasticity (another article's price never matters more than B's own)
 5 Size: shrunk toward 0 (empirical Bayes over all pairs tested), capped at |0.5|.
Outputs: clean/allsku/cross_links.parquet, analysis/allsku/cross_links.xlsx, dashboard/studio/data/cross_links.json
   e business sense: a substitute must be in the same MainGroup (customers swap like for like); complements may cross
Run:  python scripts/allsku_cross_family.py      (re-do only steps 4-5 and the outputs: --from-saved)
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from joblib import Parallel, delayed
from scipy import stats

from allsku_elasticity import CONTROLS, MIN_SD, SE_FLOOR, demean, demean2, load, ols_cluster

ROOT = Path(__file__).resolve().parents[1]
CL, OUT = ROOT / "clean" / "allsku", ROOT / "analysis" / "allsku"
STUDIO = ROOT / "dashboard" / "studio" / "data"
N_CAND, PARTNERS, MIN_CORR, MIN_ROWS = 500, 12, 0.05, 400
FDR, LEAD, CARRY, CAP = 0.05, 8, 4, 0.5


def main():
    sc = pd.read_parquet(CL / "scope.parquet")
    sc["Code"] = sc.Code.astype(str)
    sc = sc.set_index("Code")
    s = sc[sc.in_scope.fillna(False).astype(bool)].sort_values("Revenue_USD", ascending=False)
    cand = list(s.index[:N_CAND])
    fam = (s.SubGroup.astype(str) + " | " + s.ShortDesc.astype(str)).where(s.ShortDesc_Real.fillna(False).astype(bool), s.index.to_series())

    d = load(set(cand))
    d["Code"] = d.Code.astype(str)
    print(f"{len(cand)} candidate articles, {d.Code.nunique()} with model rows, panel {len(d):,} rows", flush=True)

    # store-week grid and A's price (all rows, not only model rows: the shelf price exists in excluded weeks too)
    raw = pd.read_parquet(CL / "model_weekly.parquet", columns=["Week", "Plant", "Code", "ln_Price_Real"])
    raw["Code"] = raw.Code.astype(str)
    raw = raw[raw.Code.isin(cand) & np.isfinite(raw.ln_Price_Real)]
    P = raw.pivot_table(index=["Plant", "Week"], columns="Code", values="ln_Price_Real", aggfunc="mean")
    del raw
    full = pd.MultiIndex.from_product([P.index.levels[0], P.index.levels[1]], names=["Plant", "Week"])
    P = P.reindex(full).groupby(level=0).ffill(limit=CARRY)
    lead = P.groupby(level=0).shift(-LEAD)
    pos = pd.Series(np.arange(len(P)), index=P.index)
    Pv, Lv, col = P.to_numpy(), lead.to_numpy(), {c: i for i, c in enumerate(P.columns)}

    # 2 screening on units with store and week effects out
    d["pos"] = pos.reindex(pd.MultiIndex.from_arrays([d.Plant, d.Week])).to_numpy()
    R = np.full((len(P), len(P.columns)), np.nan)
    for c, g in d.groupby("Code"):
        if c not in col or len(g) < MIN_ROWS:
            continue
        gs = g.Plant.astype("category").cat.codes.to_numpy()
        gw = g.Week.astype("category").cat.codes.to_numpy()
        R[g.pos.to_numpy(), col[c]] = demean2(g.ln_Qty.to_numpy(), gs, gw, gs.max() + 1, gw.max() + 1, iters=10)
    C = pd.DataFrame(R, columns=P.columns).corr(min_periods=MIN_ROWS)
    del R
    pairs = []
    for b in C.columns:
        cs = C[b].drop(b).dropna()
        cs = cs[(cs.abs() >= MIN_CORR) & (cs.index.map(fam) != fam.get(b))]
        for a, r in cs.reindex(cs.abs().sort_values(ascending=False).index[:PARTNERS]).items():
            pairs.append((a, b, r))
    print(f"screened {len(pairs):,} directed pairs (A price -> B units)", flush=True)

    # 3 test each pair
    by_b = {c: g for c, g in d.groupby("Code")}

    el = pd.read_parquet(CL / "elasticity.parquet", columns=["Code", "Elasticity"]).assign(Code=lambda x: x.Code.astype(str)).set_index("Code").Elasticity

    def fe(g, v):
        """store and week fixed effects out (both, iterated)"""
        return demean2(v, g["gs"], g["gw"], g["ns"], g["nw"])

    def prep(b):
        g = by_b.get(b)
        if g is None:
            return None
        gs, gw = g.Plant.astype("category").cat.codes.to_numpy(), g.Week.astype("category").cat.codes.to_numpy()
        return {"d": g, "gs": gs, "gw": gw, "ns": gs.max() + 1, "nw": gw.max() + 1, "half": (g.Week >= g.Week.median()).to_numpy()}

    def fit(g, m, pa, extra=None):
        """ln Q_B on A's price and B's own price (and extra), store + week FE, SE clustered by store, rows m"""
        h = {"gs": g["gs"][m], "gw": g["gw"][m]}
        h["gs"], h["gw"] = pd.factorize(h["gs"])[0], pd.factorize(h["gw"])[0]
        h["ns"], h["nw"] = h["gs"].max() + 1, h["gw"].max() + 1
        cols = [pa[m], g["d"].ln_Price_Real.to_numpy()[m]] + ([extra[m]] if extra is not None else [])
        X = np.column_stack([fe(h, v) for v in cols])
        sd = np.sqrt((X[:, 0] ** 2).mean())
        if sd < MIN_SD / 3:
            return None, None, sd
        b_, se = ols_cluster(X, fe(h, g["d"].ln_Qty.to_numpy()[m]), h["gs"])
        return b_, se, sd

    def test(a, b, corr):
        out = {"Driver": a, "Target": b, "Corr": corr}
        g = prep(b)
        if g is None:
            return out
        pos_ = g["d"].pos.to_numpy()
        pa, la = Pv[pos_, col[a]], Lv[pos_, col[a]]
        m = np.isfinite(pa)
        out["Rows"], out["Stores"] = int(m.sum()), int(g["d"].Plant[m].nunique())
        if m.sum() < MIN_ROWS:
            return out
        b_, se, sd = fit(g, m, pa)                                       # primary: store + week fixed effects
        out["Driver_Price_SD"] = sd
        if b_ is None or not np.isfinite(se[0]) or se[0] <= 0:
            return out
        out["Cross_Raw"], out["Cross_SE"], out["Own"] = b_[0], se[0], b_[1]
        ml = m & np.isfinite(la)                                          # placebo: A's price 8 weeks ahead
        if ml.sum() >= MIN_ROWS:
            bl, sl, _ = fit(g, ml, pa, la)
            if bl is not None and sl[2] > 0:
                out["Lead"], out["Lead_t"] = bl[2], bl[2] / sl[2]
        for k, hm in (("H1", m & ~g["half"]), ("H2", m & g["half"])):  # stability: each half of the period
            if hm.sum() >= MIN_ROWS / 2:
                bh, _, _ = fit(g, hm, pa)
                if bh is not None:
                    out[k] = bh[0]
        return out

    res = Parallel(n_jobs=8, batch_size=16, backend="threading")(delayed(test)(a, b, r) for a, b, r in pairs)
    r = pd.DataFrame(res)
    ok = r.Cross_Raw.notna() & (r.Cross_SE > 0)
    r["t"] = r.Cross_Raw / r.Cross_SE
    r["p"] = 2 * stats.norm.sf(r.t.abs())
    # 4a Benjamini-Hochberg over all tested pairs
    p = r.loc[ok, "p"].sort_values()
    q = (p * len(p) / np.arange(1, len(p) + 1))[::-1].cummin()[::-1].clip(upper=1)
    r["q"] = q.reindex(r.index)
    r["Pass_FDR"] = r.q <= FDR
    r["Pass_Placebo"] = r.Lead_t.abs() < 1.96
    r["Pass_Stable"] = (np.sign(r.H1) == np.sign(r.Cross_Raw)) & (np.sign(r.H2) == np.sign(r.Cross_Raw))
    r["Own_Elasticity_B"] = r.Target.map(el)
    r["Pass_Size"] = r.Cross_Raw.abs() <= r.Own_Elasticity_B.abs().fillna(1.0)   # one other price never moves B more than B's own price
    r.to_parquet(CL / "cross_pairs_tested.parquet", index=False)
    finish(r, sc, len(cand))


def finish(r, sc, n_cand):
    """links, size and outputs from the tested pairs (python allsku_cross_family.py --from-saved re-runs only this)"""
    ok = r.Cross_Raw.notna() & (r.Cross_SE > 0)
    nm = sc[["Name", "MainGroup", "SubGroup", "ShortDesc", "Revenue_USD"]]
    r = r.drop(columns=[c for c in r.columns if c.startswith(("Driver_", "Target_")) and c != "Driver_Price_SD"]).join(nm.add_prefix("Driver_"), on="Driver").join(nm.add_prefix("Target_"), on="Target")
    r["Type"] = np.where(r.Cross_Raw < 0, "Complement", "Substitute")
    # e business sense: a substitute replaces a similar article, so it must be in the same MainGroup; complements may cross groups
    r["Pass_Sense"] = (r.Type == "Complement") | (r.Driver_MainGroup == r.Target_MainGroup)
    r["Link"] = r.Pass_FDR & r.Pass_Placebo.fillna(False) & r.Pass_Stable & r.Pass_Size & r.Pass_Sense

    # 5 size: shrink toward 0 over all tested pairs, cap
    x, se = r.Cross_Raw[ok].clip(-3, 3), r.Cross_SE[ok].clip(lower=SE_FLOOR / 2)
    tau2 = max(float(np.average(x ** 2, weights=1 / se ** 2) - np.average(se ** 2, weights=1 / se ** 2)), 1e-4)
    w = tau2 / (tau2 + r.Cross_SE.clip(lower=SE_FLOOR / 2) ** 2)
    r["Shrink_Weight"] = w
    r["Cross"] = (w * r.Cross_Raw).clip(-CAP, CAP).where(r.Link)

    r["Same_SubGroup"] = r.Driver_SubGroup == r.Target_SubGroup
    r.to_parquet(CL / "cross_links.parquet", index=False)

    L = r[r.Link].copy()
    summ = pd.DataFrame({"Item": [
        "Candidate articles (top revenue, ACTIVE)", "Directed pairs screened (A price -> B units)", "Pairs with an estimate",
        "Significant at p<5% (before FDR)", "Pass FDR 5% (Benjamini-Hochberg)", "... and pass the placebo (price 8 weeks ahead)",
        "... and same sign in both halves of the period", "... and smaller than the article's own price effect", "... and substitutes only in the same MainGroup = LINKS", "Complements (negative)", "Substitutes (positive)",
        "Links across different SubGroups", "Links across different MainGroups", "Median |cross| of links (after shrinkage)",
        "Shrinkage spread tau"],
        "Value": [n_cand, len(r), int(ok.sum()), int((r.p < 0.05).sum()), int(r.Pass_FDR.sum()), int((r.Pass_FDR & r.Pass_Placebo).sum()),
                  int((r.Pass_FDR & r.Pass_Placebo & r.Pass_Stable).sum()), int((r.Pass_FDR & r.Pass_Placebo & r.Pass_Stable & r.Pass_Size).sum()), len(L), int((L.Type == "Complement").sum()), int((L.Type == "Substitute").sum()), int((~L.Same_SubGroup).sum()),
                  int((L.Driver_MainGroup != L.Target_MainGroup).sum()), round(float(L.Cross.abs().median()), 3) if len(L) else None,
                  round(float(np.sqrt(tau2)), 3)]})
    cols = ["Driver", "Driver_Name", "Driver_MainGroup", "Driver_SubGroup", "Target", "Target_Name", "Target_MainGroup", "Target_SubGroup",
            "Type", "Cross", "Cross_Raw", "Cross_SE", "t", "q", "Lead_t", "H1", "H2", "Own_Elasticity_B", "Corr", "Rows", "Stores"]
    # reliability score 0-100 per link: evidence strength, false-link risk, placebo, stability over the two halves, store coverage
    L["Score"] = (35 * (L.t.abs() / 6).clip(upper=1) + 20 * (1 - (L.q / FDR).clip(upper=1)) + 15 * (1 - (L.Lead_t.abs() / 1.96).clip(upper=1))
                  + 15 * (np.minimum(L.H1.abs(), L.H2.abs()) / np.maximum(L.H1.abs(), L.H2.abs())).fillna(0) + 15 * (L.Stores / 60).clip(upper=1)).round(0)
    L["Score_Band"] = np.where(L.Score >= 70, "High", np.where(L.Score >= 50, "Medium", "Low"))
    r.loc[L.index, "Score"], r.loc[L.index, "Score_Band"] = L.Score, L.Score_Band
    r.to_parquet(CL / "cross_links.parquet", index=False)
    with pd.ExcelWriter(OUT / "cross_links.xlsx") as xw:
        summ.to_excel(xw, sheet_name="Summary", index=False)
        L.sort_values("Score", ascending=False)[cols + ["Score", "Score_Band"]].round(4).to_excel(xw, sheet_name="Links", index=False)
        r[cols + ["Pass_FDR", "Pass_Placebo", "Pass_Stable", "Pass_Size", "Pass_Sense"]].round(4).to_excel(xw, sheet_name="All pairs tested", index=False)

    # like articles (D10, allsku_cross.py): cross elasticity inside each family, with its own score (evidence + own-data weight)
    fx = pd.read_parquet(CL / "cross_elasticity.parquet").assign(Code=lambda x: x.Code.astype(str))
    # signed t: between like articles only a positive value (switching) makes sense; a negative one is set to 0 in D10 and gets no evidence credit
    ft = (fx.Cross_Raw / fx.Cross_SE.clip(lower=SE_FLOOR)).clip(lower=0)
    fx["Score"] = (60 * (ft / 4).clip(upper=1) + 40 * fx.Cross_Own_Weight.fillna(0)).where(fx.Measured_Cross & (fx.Cross > 0), 0).round(0)
    fam_rows = [[x.Code, str(x.Name), str(x.MainGroup), str(x.SubGroup), str(x.Family), int(x.Family_Size),
                 None if pd.isna(x.Cross) else round(float(x.Cross), 4), None if pd.isna(x.Cross_Raw) else round(float(x.Cross_Raw), 4),
                 None if pd.isna(x.Cross_SE) else round(float(x.Cross_SE), 4), int(x.Score), bool(x.Measured_Cross)] for x in fx.itertuples()]

    # studio: per article, the links where it is the driver ("out") and where it is affected ("in"); all links with their checks
    js = {}
    for x in L.itertuples():
        row = [round(float(x.Cross), 4), round(float(x.Cross_SE * x.Shrink_Weight), 4), round(float(x.q), 5), int(x.Stores), int(x.Score)]
        js.setdefault(x.Driver, {"out": [], "in": []})["out"].append([x.Target] + row)
        js.setdefault(x.Target, {"out": [], "in": []})["in"].append([x.Driver] + row)
    f = lambda v, d=4: None if pd.isna(v) else round(float(v), d)
    allrows = [[x.Driver, x.Target, x.Type, f(x.Cross), f(x.Cross_Raw), f(x.Cross_SE), f(x.t, 2), f(x.q, 5), f(x.Lead_t, 2), f(x.H1, 3), f(x.H2, 3),
                int(x.Stores), int(x.Score), x.Score_Band] for x in L.itertuples()]
    STUDIO.joinpath("cross_links.json").write_text(json.dumps({"cols": ["code", "cross", "se", "q", "stores", "score"], "links": js,
        "all_cols": ["driver", "target", "type", "cross", "raw", "se", "t", "q", "lead_t", "h1", "h2", "stores", "score", "band"], "all": allrows,
        "fam_cols": ["code", "name", "group", "sub", "family", "size", "cross", "raw", "se", "score", "measured"], "families": fam_rows,
        "names": {c: [str(sc.at[c, "Name"]), str(sc.at[c, "MainGroup"]), str(sc.at[c, "SubGroup"])] for c in js if c in sc.index},
        "summary": dict(zip(summ.Item, [None if v is None else (float(v) if isinstance(v, float) else int(v)) for v in summ.Value]))},
        separators=(",", ":")), encoding="utf-8")
    pd.set_option("display.width", 220)
    print(summ.to_string(index=False))
    print(L.sort_values("Cross")[["Driver_Name", "Target_Name", "Type", "Cross", "Cross_Raw", "t", "Lead_t", "H1", "H2"]].head(25).round(3).to_string(index=False))
    print(L.sort_values("Cross")[["Driver_Name", "Target_Name", "Type", "Cross", "Cross_Raw", "t", "Lead_t", "H1", "H2"]].tail(15).round(3).to_string(index=False))



if __name__ == "__main__":
    import sys
    if "--from-saved" in sys.argv:
        s0 = pd.read_parquet(CL / "scope.parquet")
        s0["Code"] = s0.Code.astype(str)
        finish(pd.read_parquet(CL / "cross_links.parquet" if not (CL / "cross_pairs_tested.parquet").exists() else CL / "cross_pairs_tested.parquet"), s0.set_index("Code"), N_CAND)
    else:
        main()
