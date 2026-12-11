"""All-SKU project, phase H (+ I1 price list): from optimal % changes to shelf prices, rules, reasons, waves and tests.

H1  Shelf price: latest price record, store mode, incl. IVA per sales pack; rounded to Fresmart endings (...9.99 below
    10,000 Kz, ...99.99 above) on the same side of today's price; guardrails re-checked after rounding (one price point
    back when the unit-loss cap or cost is broken, or when rounding takes a rise more than 0.5 points over the rise
    limit: 8%, Low confidence 5%, unless no ending lies between today's price and the limit); rounding impact on GP
    reported; key thresholds (1,000 / 5,000 / 10,000 / 50,000 / 100,000 Kz) flagged when crossed, with the just-below
    price and the share of the gain it keeps.
H2  Store rules: each store keeps its own tier (the chain % change is applied to its own price); HRCA left out;
    wholesale (HDDS, HDS2-4) get no rises on staples; stores > 12% off the chain price are listed for pricing.
H3  Business rules check against the A2 catalogue (R1-R20; ladders / price lines need pack data -> short description phase).
H4  Plain-language reason per SKU.
H5  Waves: Wave 1 (High / Medium confidence, rise <= 8%), Review (Low confidence, big moves, rule flags), Test (Danger zone
    rises, chicken legs), Hold; label changes per store per wave.
H7  Holdout stores: a small control group keeps old prices, every other retail store changes. Sizes 6-30 tested:
    control groups drawn stratified by store sales (one per sales band, zones mixed), placebo runs on past weeks give
    the noise of the changed-vs-control difference-in-differences (pooled ratio of sums) for GP (net of IVA), units and
    sales over 4-16 weeks. Smallest size whose 4-week minimum detectable GP change (2.8 x noise SD) is at most half
    the expected GP change (so even half the planned effect shows). The control stores: best pre-period match of
    500 stratified draws (lowest week-to-week tracking error over the last 26 weeks). Gain given up = the control
    stores' share of the changed SKUs' sales x plan gain x 8 test weeks.
H8  Rollback rules: pause / roll back limits per wave and SKU, set from the same placebo noise.
H6  Impact for any date window from the weekly 52-week table: --start / --end.

Usage: python scripts/allsku_finalise.py [--start 2026-11-30 --end 2027-01-31]
Outputs: clean/allsku/price_list.parquet, clean/allsku/store_prices.parquet, analysis/allsku/price_list.xlsx
"""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

import pilot_recommend as R
from allsku_optimise import LOW_RISE, MAX_RISE
KVI_MAX_RISE = 0.03                                   # D11: KVIs priced against competitors (kvi_competitor_model.py)

ROOT = Path(__file__).resolve().parents[1]
CL, OUT = ROOT / "clean" / "allsku", ROOT / "analysis" / "allsku"
FX, SEED = 1050.0, 2026
THRESHOLDS = [1000, 5000, 10000, 50000, 100000, 250000]
STAPLES = ["RICE", "OIL", "SUGAR", "MILK", "EGG", "FLOUR"]
WHOLESALE = ["HDDS", "HDS2", "HDS3", "HDS4"]
OFF_TIER = 12
CPI_MONTHLY = 0.6


def shelf_prices(codes):
    """as pilot_recommend.shelf_prices, robust to SKUs whose price records are blank"""
    p = pd.read_parquet(ROOT / "clean" / "price_changes.parquet")
    p["c"] = p.ArticleCode.astype(str).str.lstrip("0")
    q = p[p.c.isin(codes) & p.Primary_UOM & ~p.Is_Spike & (p.PriceIVA > 0)].sort_values("EffectiveTS")
    last = q.groupby(["Plant", "c"]).tail(1)
    g = last.groupby("c")
    mode = lambda x: x.mode().iloc[0] if len(x.mode()) else np.nan
    s = pd.DataFrame({"Sales_UOM": g.SalesUOM.agg(mode), "Units_Per_Pack": g.Factor.median(), "IVA_%": g.IVA.median(),
                      "Shelf_Price_KZ": g.PriceIVA.agg(mode), "Stores_Priced": g.Plant.nunique(), "Last_Price_Record": g.EffectiveTS.max()})
    s["Stores_At_Main_Price_%"] = g.apply(lambda d: (d.PriceIVA == mode(d.PriceIVA)).mean() * 100)
    return s, last


def impact(weekly, start, end):
    w = weekly[(weekly.Week >= pd.Timestamp(start)) & (weekly.Week <= pd.Timestamp(end))]
    s = w.sum(numeric_only=True)
    return {"Start": str(pd.Timestamp(start).date()), "End": str(pd.Timestamp(end).date()), "Weeks": w.Week.nunique(),
            "GP_now_$": s.GP_now_KZ / FX, "GP_gain_likely_$": (s.GP_new_L_KZ - s.GP_now_KZ) / FX,
            "GP_gain_cautious_$": (s.GP_new_S_KZ - s.GP_now_KZ) / FX, "GP_gain_optimistic_$": (s.GP_new_O_KZ - s.GP_now_KZ) / FX,
            "Revenue_change_$": (s.Rev_new_L_KZ - s.Rev_now_KZ) / FX, "Units_change_%": (s.Units_new_L / s.Units_now - 1) * 100}


def own_gp(r, d):
    e = r.Rise if d > 0 else r.Cut
    u = r.Base_52w * (1 + d) ** e
    return u * (r.P * (1 + d) - r.C), u


def holdout(changed, expected, gain_52w):
    """small control group vs all other retail stores on the SKUs that change; size chosen on placebo power; rollback
    limits from the same placebo noise"""
    w = pd.read_parquet(CL / "model_weekly.parquet", columns=["Week", "Plant", "Code", "Qty_Clean", "Sales_KZ", "KZ_COGS", "Channel", "Area_Zone"])
    w = w[w.Code.isin(changed) & (w.Channel == "STORE")]
    iva = pd.read_parquet(CL / "iva_by_sku.parquet").set_index("Code").IVA_Pct
    w["GP_KZ"] = w.Sales_KZ / (1 + w.Code.map(iva).fillna(0) / 100) - w.KZ_COGS
    tabs = {m: w.groupby(["Plant", "Week"])[col].sum().unstack(fill_value=0) for m, col in [("GP", "GP_KZ"), ("Units", "Qty_Clean"), ("Sales", "Sales_KZ")]}
    s = tabs["Sales"]
    end = s.columns.max()
    recent = s.loc[:, s.columns > end - pd.Timedelta(weeks=13)]
    info = pd.DataFrame({"Weekly_Sales_13w": recent.mean(axis=1), "Zone": w.drop_duplicates("Plant").set_index("Plant").Area_Zone})
    info = info[(recent > 0).sum(axis=1) >= 12].sort_values("Weekly_Sales_13w")
    stores = info.index.to_numpy()
    rng = np.random.default_rng(SEED)

    def draw(k):
        """one store per sales band (k bands), zones mixed where possible"""
        bands = np.array_split(stores, k)
        pick, zones = [], set()
        for b in bands:
            b = rng.permutation(b)
            new_zone = [x for x in b if info.at[x, "Zone"] not in zones]
            x = new_zone[0] if new_zone else b[0]
            pick.append(x); zones.add(info.at[x, "Zone"])
        return np.array(pick)

    weeks = [c for c in s.columns if pd.Timestamp("2025-06-02") <= c <= end - pd.Timedelta(weeks=16)]
    windows = {}
    for metric, t in tabs.items():
        t = t.reindex(stores)
        for n in (4, 8, 12, 16):
            pre = np.column_stack([t.loc[:, (t.columns >= s0 - pd.Timedelta(weeks=8)) & (t.columns < s0)].sum(axis=1) for s0 in weeks])
            post = np.column_stack([t.loc[:, (t.columns >= s0) & (t.columns < s0 + pd.Timedelta(weeks=n))].sum(axis=1) * 8 / n for s0 in weeks])
            windows[(metric, n)] = (pre, post)

    def placebo_sd(k, draws=60):
        out = {}
        for key, (pre, post) in windows.items():
            est = []
            for _ in range(draws):
                c = np.isin(stores, draw(k))
                est.append(np.log(post[~c].sum(0) / pre[~c].sum(0)) - np.log(post[c].sum(0) / pre[c].sum(0)))
            out[key] = float(np.std(np.concatenate(est)))
        return out

    sizes = [6, 8, 10, 12, 15, 20, 30]
    sds = {k: placebo_sd(k) for k in sizes}
    share = {}
    for k in sizes:
        sh = [info.Weekly_Sales_13w.reindex(draw(k)).sum() / info.Weekly_Sales_13w.sum() for _ in range(40)]
        share[k] = float(np.mean(sh))
    size_tab = pd.DataFrame([{"Control_stores": k, "Changed_stores": len(stores) - k, "Control_share_of_sales_%": share[k] * 100,
                              "GP_MDE_4w_%": 2.8 * sds[k][("GP", 4)] * 100, "GP_MDE_8w_%": 2.8 * sds[k][("GP", 8)] * 100,
                              "Expected_GP_change_%": expected["GP"],
                              "Detects_half_the_expected_at_4w": 2.8 * sds[k][("GP", 4)] * 100 <= abs(expected["GP"]) / 2,
                              "Gain_given_up_8w_$": gain_52w * share[k] * 8 / 52} for k in sizes])
    ok = size_tab[size_tab.Detects_half_the_expected_at_4w]
    k = int(ok.Control_stores.min()) if len(ok) else 30
    size_tab["Chosen"] = size_tab.Control_stores == k

    # pick the control stores: best pre-period tracking of 500 stratified draws
    g = tabs["GP"].reindex(stores)
    last = g.loc[:, g.columns > end - pd.Timedelta(weeks=26)].to_numpy(float)
    best, best_err = None, np.inf
    for _ in range(500):
        c = np.isin(stores, draw(k))
        a, b = last[~c].sum(0), last[c].sum(0)
        if (a <= 0).any() or (b <= 0).any():
            continue
        err = float(np.std(np.log(a / a.mean()) - np.log(b / b.mean())))
        if err < best_err:
            best, best_err = c, err
    ctrl = set(stores[best])
    tab = info.assign(Role=np.where(info.index.isin(ctrl), "Control (old prices)", "Changed (new prices)"))
    tab["Weekly_Sales_13w_$"] = tab.Weekly_Sales_13w / FX
    tab = tab.reset_index().rename(columns={"index": "Store", "Plant": "Store"})[["Store", "Role", "Zone", "Weekly_Sales_13w_$"]]
    tab = tab.sort_values(["Role", "Weekly_Sales_13w_$"], ascending=[False, False])

    sd = sds[k]
    power = pd.DataFrame([{"Metric": m, "Weeks": n, "Control_stores": k, "Changed_stores": len(stores) - k, "Placebo_SD_%": sd[(m, n)] * 100,
                           "Min_Detectable_Change_%": 2.8 * sd[(m, n)] * 100, "Expected_change_%": expected[m],
                           "Detectable": abs(expected[m]) >= 2.8 * sd[(m, n)] * 100} for m in tabs for n in (4, 8, 12, 16)])
    rollback = pd.DataFrame([
        {"Level": "Wave", "Check": "GP of changed SKUs, changed vs control stores (difference-in-differences)", "When": "every week from week 2",
         "Pause next wave if": f"below {expected['GP'] - 2 * sd[('GP', 4)] * 100:+.1f}% after 4 weeks (expected {expected['GP']:+.1f}% minus 2 noise SD)",
         "Roll back the wave if": f"below {-2 * sd[('GP', 4)] * 100:+.1f}% after 4 weeks, or below {-2 * sd[('GP', 8)] * 100:+.1f}% after 8 weeks (GP clearly falling)"},
        {"Level": "Wave", "Check": "Units of changed SKUs, changed vs control stores", "When": "every week from week 2",
         "Pause next wave if": f"below {expected['Units'] - 2 * sd[('Units', 4)] * 100:+.1f}% after 4 weeks",
         "Roll back the wave if": f"below {expected['Units'] - 3 * sd[('Units', 4)] * 100:+.1f}% after 4 weeks (units fall far more than planned)"},
        {"Level": "SKU", "Check": "Units of one SKU in changed stores vs control stores", "When": "weekly, 3-week rolling",
         "Pause next wave if": "units fall more than 2x the planned loss and more than 15% for 3 weeks",
         "Roll back the wave if": "same for 4 weeks in a row, or an Everyday KVI family loses more than 10%: return to the old price"},
        {"Level": "SKU", "Check": "Hard stops", "When": "every release",
         "Pause next wave if": "price at the till differs from the approved price",
         "Roll back the wave if": "new price below cost, wrong IVA or a pricing error: correct at once"}])
    return tab, power, rollback, size_tab, best_err


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start"); ap.add_argument("--end")
    a = ap.parse_args()
    op = pd.read_parquet(CL / "optimal_prices.parquet").set_index("Code")
    weekly = pd.read_parquet(CL / "weekly_impact.parquet")
    if a.start and a.end:
        print(pd.Series(impact(weekly, a.start, a.end)).round(1).to_string())
        return
    acc = pd.read_excel(OUT / "price_accuracy.xlsx", sheet_name="Accuracy by SKU", dtype={"Code": str}).set_index("Code")
    cw = pd.read_parquet(CL / "chain_weekly.parquet", columns=["Code", "Week", "Markdown_Week"])
    md_now = cw[cw.Week >= cw.Week.max() - pd.Timedelta(weeks=1)].groupby("Code").Markdown_Week.any()

    # ---- H1 shelf prices
    shelf, last = shelf_prices(list(op.index[op.in_scope.fillna(False)]))
    op = op.join(shelf[["Sales_UOM", "Shelf_Price_KZ", "Stores_Priced", "Stores_At_Main_Price_%"]])
    op["Change_%"] = op["Change_%"].fillna(0)
    new, note = [], []
    for code, r in op.iterrows():
        cur, dpc = r.Shelf_Price_KZ, r["Change_%"]
        if not (cur > 0) or dpc == 0:
            new.append(cur); note.append(""); continue
        p = R.round_shelf(cur, dpc)
        d = p / cur - 1
        fl = r.get("Floor_Min_Chg", np.nan)
        if fl == fl and fl > 0:                                            # Sakidila +5% floor: at least the first price ending above it
            step = 10 if cur * (1 + fl) < 10000 else 100
            pf = float(np.ceil((cur * (1 + fl) + 0.01) / step) * step - 0.01)
            if dpc / 100 <= np.ceil(fl * 100 - 1e-6) / 100 + 1e-6 or p < pf:   # the optimiser chose the floor itself
                new.append(pf); note.append("Sakidila +5% floor"); continue
            new.append(p); note.append("above the Sakidila +5% floor"); continue
        cap = 0.15 if r.ABC != "A" else 0.10
        rise_cap = (LOW_RISE if r.Confidence == "Low" else MAX_RISE) + 0.005
        kvi = r.get("KVI_Change", np.nan) == r.get("KVI_Change", np.nan)
        if kvi:                                                            # D11 KVI: rounding keeps it within +3% and at or under the competitor median
            mcap = 100 / r.KVI_Index_now - 1 if r.get("KVI_Index_now", 0) > 0 else np.inf
            lim = min(mcap, KVI_MAX_RISE + 0.005) if dpc > 0 else mcap
            while d > lim + 1e-9:
                lower = [x for x in R.price_points(p) if x < p and (x > cur if dpc > 0 else r.P * x / cur >= r.C)]
                if not lower:
                    break
                p = max(lower)
                d = p / cur - 1
            if dpc > 0 and d > lim + 1e-9:
                new.append(cur); note.append("KVI: no price ending under the competitor median / +3%"); continue
            if d < 0 and r.P * (1 + d) < r.C:
                higher = [x for x in R.price_points(p) if p < x < cur and r.P * x / cur >= r.C]
                p = min(higher) if higher else cur
                d = p / cur - 1
            new.append(p); note.append("KVI: competitor median" if d < 0 or abs(d - mcap) < 0.006 else "")
            continue
        while d > rise_cap:                                                # rounding must not break the rise limit
            lower = [x for x in R.price_points(p) if cur < x < p]
            if not lower:
                break
            p = max(lower)
            d = p / cur - 1
        while d > 0 and ((1 + d) ** r.Rise - 1 < -cap - 1e-9):
            lower = [x for x in R.price_points(p) if cur < x < p]
            p = max(lower) if lower else cur
            d = p / cur - 1
        while d < 0 and r.P * (1 + d) < r.C:
            higher = [x for x in R.price_points(p) if p < x < cur]
            p = min(higher) if higher else cur
            d = p / cur - 1
        new.append(p)
        note.append("no ending under the limit" if d > rise_cap else "stepped back after rounding" if abs(d * 100 - dpc) > 2.5 else "")
    op["New_Shelf_Price_KZ"] = new
    op["Rounding_Note"] = note
    op["Final_Change_%"] = (op.New_Shelf_Price_KZ / op.Shelf_Price_KZ - 1) * 100
    op.loc[op.Shelf_Price_KZ.isna(), "Final_Change_%"] = 0
    # rounding impact (own response, 52 weeks)
    gp_opt = [own_gp(r, r["Change_%"] / 100)[0] for _, r in op.iterrows()]
    gp_rnd = [own_gp(r, (r["Final_Change_%"] if r["Final_Change_%"] == r["Final_Change_%"] else 0) / 100)[0] for _, r in op.iterrows()]
    op["Rounding_GP_effect_$"] = (np.array(gp_rnd) - np.array(gp_opt)) / FX
    # thresholds
    thr, keep = [], []
    for code, r in op.iterrows():
        cur, p = r.Shelf_Price_KZ, r.New_Shelf_Price_KZ
        crossed = [t for t in THRESHOLDS if cur < t <= p] if cur == cur and p == p else []
        if crossed:
            below = crossed[0] - 0.01
            g0 = own_gp(r, 0)[0]; gfull = own_gp(r, p / cur - 1)[0]; gb = own_gp(r, below / cur - 1)[0]
            thr.append(f"crosses {crossed[0]:,} Kz; {below:,.2f} keeps {((gb - g0) / max(gfull - g0, 1e-9)) * 100:.0f}% of the gain")
        else:
            thr.append("")
    op["Threshold_Flag"] = thr

    # ---- H3 business rules
    sub_p90 = op.groupby("SubGroup")["Margin_now_%"].quantile(0.9)
    fr = op["Final_Change_%"].fillna(0)
    units = op["Units_chg_%"].fillna(0)
    rules = pd.DataFrame(index=op.index)
    below = op.P * (1 + fr / 100) < op.C
    rules["R1 never below cost"] = np.select([below & (fr < 0), below & (fr > 0)], ["FAIL", "FLAG"], "PASS")   # rise still short of cost: 2nd step
    rules["R2 step and tested range"] = np.where(fr.abs() > 10.5, "FAIL", "PASS")
    rules["R3 endings"] = np.where((fr != 0) & ~op.New_Shelf_Price_KZ.apply(lambda p: p == p and round((p + 0.01) % 10, 2) == 0), "FLAG", "PASS")
    rules["R7 thresholds"] = np.where(op.Threshold_Flag != "", "FLAG", "PASS")
    rules["R8 recent big rise"] = np.where((fr > 0) & (op["Repriced_26w_%"] >= 15), "FAIL", "PASS")
    rules["R9 markdown running now"] = np.where((fr != 0) & op.index.map(md_now).fillna(False).astype(bool), "FLAG", "PASS")
    kvi_comp = op.KVI_Change.notna() if "KVI_Change" in op else pd.Series(False, op.index)
    rules["R10 Everyday KVI"] = np.where((fr != 0) & (op.Insight == "Everyday KVI") & ~kvi_comp, "FLAG", "PASS")   # KVIs priced against competitors pass R21
    if "KVI_Index_now" in op:                                               # R21: a KVI priced against competitors stays at or under the median
        idx_new = op.KVI_Index_now * (1 + fr / 100)
        sak_k = op.get("Floor_Min_Chg", pd.Series(np.nan, op.index)).fillna(0) > 0
        rules["R21 KVI at or under competitor median"] = np.select(
            [kvi_comp & (fr > 0) & (idx_new > 100.5) & ~sak_k, kvi_comp & (fr > 0) & (idx_new > 100.5), kvi_comp & (fr > KVI_MAX_RISE * 100 + 0.6) & ~sak_k],
            ["FAIL", "FLAG", "FAIL"], "PASS")
    rules["R11 selling vs system price"] = np.where((fr != 0) & op.index.map(acc.Accuracy_Flag).fillna("").str.contains(">5%"), "FLAG", "PASS")
    rules["R12 margin ceiling"] = np.where((fr > 0) & (op["Margin_new_%"] > op.SubGroup.map(sub_p90)), "FLAG", "PASS")
    rules["R14 unit-loss guardrail"] = np.where((fr > 0) & (units < -np.where(op.ABC == "A", 10, 15) - 0.5), "FAIL", "PASS")
    rules["R16 supply at risk: no cut"] = np.where((fr < 0) & op.Supply_Risk.fillna(False), "FAIL", "PASS")
    rules["R19 not on shelf: no change"] = np.where((fr != 0) & ~op.in_scope.fillna(False), "FAIL", "PASS")
    # like articles (same SubGroup + short description) move together: flag a family whose changes differ by > 3 points
    if "Family" in op:
        fam = op.Family.where(op.Family.notna() & op.in_scope.fillna(False).astype(bool))
        spread = fr.groupby(fam).transform(lambda x: x.max() - x.min())
        rules["R5 like articles move together"] = np.where(fam.notna() & (spread > 3), "FLAG", "PASS")
    rules["R4/R15 ladders, price lines"] = "not checked (needs pack data)"
    # a rise to the Sakidila +5% floor is a business rule: a limit it breaks is flagged for review, not failed
    sak = (op.Rounding_Note.fillna("") == "Sakidila +5% floor").to_numpy()
    rules.loc[sak] = rules.loc[sak].replace("FAIL", "FLAG")
    op["Rule_FAILs"] = (rules == "FAIL").sum(axis=1)
    op["Rule_FLAGs"] = (rules == "FLAG").sum(axis=1)
    basket = (op["Final_Change_%"].fillna(0) * op.Revenue_USD.fillna(0)).sum() / op.Revenue_USD.fillna(0).sum()

    # ---- H4 reasons
    fam_n = op[op.in_scope.fillna(False).astype(bool)].Family.value_counts().to_dict() if "Family" in op else {}

    def reason(r):
        if r["Final_Change_%"] == 0 or r["Final_Change_%"] != r["Final_Change_%"]:
            return "Hold: " + (r.Hold_Reason if isinstance(r.Hold_Reason, str) else "no rise or cut pays within the guardrails")
        sens = "low price sensitivity" if r.Elasticity > -1 else "high price sensitivity" if r.Elasticity <= -2 else "moderate price sensitivity"
        parts = [("Raise" if r["Final_Change_%"] > 0 else "Cut") + f" {r['Final_Change_%']:+.1f}%", sens + f" ({r.Elasticity:.2f})",
                 f"margin {r['Margin_now_%']:.1f}% -> {r['Margin_new_%']:.1f}%"]
        if r["Cost_chg_26w_%"] == r["Cost_chg_26w_%"] and r["Cost_chg_26w_%"] - r["Price_chg_26w_%"] > 3:
            parts.append(f"cost +{r['Cost_chg_26w_%']:.0f}% vs price {r['Price_chg_26w_%']:+.0f}% in 26 weeks")
        if isinstance(r.get("Family"), str):
            n = fam_n.get(r.Family, 1) - 1
            parts.append(f"moves with {n} like article{'s' if n > 1 else ''} ({r.Family.split(' | ')[-1]}), cross effect {r.Cross:.2f}")
        elif r.Diversion > 0.2:
            parts.append(f"{r.Diversion * 100:.0f}% of lost sales stay with SubGroup rivals")
        if r.get("KVI_Index_now", np.nan) == r.get("KVI_Index_now", np.nan):
            parts.append(f"KVI priced against competitors: index {r.KVI_Index_now:.1f} -> {r.KVI_Index_now * (1 + r['Final_Change_%'] / 100):.1f} vs the median (survey {r.KVI_Survey})")
        parts.append(f"units {r['Units_chg_%']:+.1f}%, GP {r['GP_gain_52w_$']:+,.0f} $/yr")
        return "; ".join(parts)
    op["Reason"] = op.apply(reason, axis=1)

    # ---- H5 waves
    rise = op["Final_Change_%"] > 0
    cut = op["Final_Change_%"] < 0
    test = (op.Insight == "Danger zone") & (op["Final_Change_%"] != 0) | op.index.isin(["100501", "100423", "107620", "107637", "100520"]) & (op["Final_Change_%"] != 0)
    # review: low evidence, big moves, any FAIL, or flags that need a person (thresholds, markdown running, still below cost);
    # selling-vs-system-price (R11, the open 14% IVA question) and margin-ceiling (R12) flags are notes, not a stop
    stop_flags = (rules[["R1 never below cost", "R7 thresholds", "R9 markdown running now"]] == "FLAG").any(axis=1)
    review = (op["Final_Change_%"] != 0) & ((op.Confidence == "Low") | (op["Final_Change_%"].abs() > 8) | (op.Rule_FAILs > 0) | stop_flags)
    op["Wave"] = np.select([op["Final_Change_%"].fillna(0) == 0, test, review], ["Hold", "Test", "Review then Wave 1"], "Wave 1")

    # ---- H2 store prices
    st = last.copy()
    st["Code"] = st.c
    st = st[st.Code.isin(op.index[op["Final_Change_%"] != 0])]
    st = st.join(op[["Shelf_Price_KZ", "Final_Change_%", "SubGroup", "Wave"]], on="Code")
    st["Store_vs_Chain_%"] = (st.PriceIVA / st.Shelf_Price_KZ - 1) * 100
    staple = st.SubGroup.fillna("").str.upper().apply(lambda s: any(k in s for k in STAPLES))
    st["Store_Rule"] = np.select([st.Plant.eq("HRCA"), st.Plant.isin(WHOLESALE) & staple & (st["Final_Change_%"] > 0),
                                  st["Store_vs_Chain_%"].abs() > OFF_TIER], ["HRCA: excluded", "wholesale staple: no rise", "store >12% off chain: check first"], "")
    st["New_Store_Price_KZ"] = np.where(st.Store_Rule == "", [R.round_shelf(p, d) for p, d in zip(st.PriceIVA, st["Final_Change_%"])], st.PriceIVA)
    st = st[["Code", "Plant", "SalesUOM", "PriceIVA", "New_Store_Price_KZ", "Store_vs_Chain_%", "Store_Rule", "Wave"]].rename(columns={"PriceIVA": "Store_Price_KZ"})
    st.to_parquet(CL / "store_prices.parquet", index=False)
    labels = st[st.New_Store_Price_KZ != st.Store_Price_KZ].groupby(["Wave", "Plant"]).size().groupby(level=0).agg(["median", "max"])

    # ---- H7 holdout stores, H6 windows
    chg = op["Final_Change_%"].fillna(0) != 0
    e = op[chg].sum(numeric_only=True)
    expected = {"GP": (e.GP_L / e.GP_now - 1) * 100, "Units": (e.Units_L / e.Units_now - 1) * 100, "Sales": (e.Rev_L / e.Rev_now - 1) * 100}
    stores_tab, power, rollback, size_tab, track_err = holdout(set(op.index[chg]), expected, op["GP_gain_52w_$"].sum())
    wins = pd.DataFrame([impact(weekly, s, e) for s, e in [("2026-11-30", "2027-01-31"), ("2026-12-01", "2026-12-31"), ("2027-01-01", "2027-03-31"),
                                                          ("2026-11-23", "2027-11-15")]])
    op.index.name = "Code"
    op.reset_index().to_parquet(CL / "price_list.parquet", index=False)
    pl = op.reset_index()[["Code", "Name", "MainGroup", "SubGroup", "Segment", "ABC", "Insight", "Confidence", "Wave", "Sales_UOM",
                           "Shelf_Price_KZ", "New_Shelf_Price_KZ", "Final_Change_%", "Elasticity", "Units_chg_%", "Margin_now_%",
                           "Margin_new_%", "GP_gain_52w_$", "GP_gain_52w_cautious_$", "Rounding_GP_effect_$", "Threshold_Flag",
                           "Rule_FAILs", "Rule_FLAGs", "Reason"]]
    op["Recommendation_scope"] = np.where(op.in_scope.fillna(False), "In scope (on shelf)", "Not on shelf / no stock")
    wv = op.groupby(["Wave", "Recommendation_scope"]).agg(SKUs=("Name", "size"), Avg_change=("Final_Change_%", "mean"), GP_gain_52w=("GP_gain_52w_$", "sum"),
                                                 GP_gain_cautious=("GP_gain_52w_cautious_$", "sum"))
    g2 = pd.read_excel(OUT / "optimisation.xlsx", sheet_name="G2 optimiser test")
    milp = float(g2.loc[g2.Optimiser.str.startswith("MILP"), "GP_gain_likely_$"].iloc[0])
    by_wave = op.groupby("Wave")["GP_gain_52w_$"].sum()
    net = op["GP_gain_52w_$"].sum()
    bridge = pd.DataFrame([
        ("MILP optimiser, best price per SKU", milp),
        ("Trim and clean-up: smallest move keeping 90% of each SKU's gain, minimum-gain rule (can add gain: it drops moves "
         "that lose money once shoppers switching between brands is counted)", net - milp),
        ("Plan gain, likely (headline)", net),
        ("   of which Wave 1", by_wave.get("Wave 1", 0)),
        ("   of which Review then Wave 1", by_wave.get("Review then Wave 1", 0)),
        ("   of which Test", by_wave.get("Test", 0)),
        ("   of which Hold (unchanged SKUs gaining from shoppers switching to them)", by_wave.get("Hold", 0)),
        ("Shelf-price rounding", op["Rounding_GP_effect_$"].sum()),
        ("Plan gain after rounding", net + op["Rounding_GP_effect_$"].sum()),
        ("Cautious case (customers react 1.5x)", op["GP_gain_52w_cautious_$"].sum())],
        columns=["Item", "GP_gain_52w_$"]).round(0)
    with pd.ExcelWriter(OUT / "price_list.xlsx") as xw:
        pd.DataFrame({"Item": ["SKUs priced", "Raise", "Cut", "Hold", "Rule FAILs", "SKUs with FLAGs", "Basket price change % (sales weighted)",
                               "Basket change in months of CPI (0.6%/month)", "Rounding effect on GP $/yr", "Store price rows"],
                      "Value": [int(op.Shelf_Price_KZ.notna().sum()), int(rise.sum()), int(cut.sum()), int((op["Final_Change_%"].fillna(0) == 0).sum()),
                                int(op.Rule_FAILs.sum()), int((op.Rule_FLAGs > 0).sum()), round(basket, 2), round(basket / CPI_MONTHLY, 1),
                                round(op["Rounding_GP_effect_$"].sum()), len(st)]}).to_excel(xw, sheet_name="Summary", index=False)
        wins.round(1).to_excel(xw, sheet_name="H6 impact windows", index=False)
        wv.round(1).to_excel(xw, sheet_name="H5 waves")
        labels.to_excel(xw, sheet_name="H5 labels per store")
        pl[pl["Final_Change_%"].fillna(0) != 0].round(2).to_excel(xw, sheet_name="Price list (changes)", index=False)
        pl.round(2).to_excel(xw, sheet_name="All SKUs", index=False)
        rules.reset_index().to_excel(xw, sheet_name="H3 rules", index=False)
        (rules == "FAIL").sum().to_frame("FAIL").join((rules == "FLAG").sum().to_frame("FLAG")).to_excel(xw, sheet_name="H3 rule counts")
        st[st.Store_Rule != ""].to_excel(xw, sheet_name="H2 store exceptions", index=False)
        size_tab.round(2).to_excel(xw, sheet_name="H7 holdout size", index=False)
        stores_tab.round(0).to_excel(xw, sheet_name="H7 holdout stores", index=False)
        power.round(2).to_excel(xw, sheet_name="H7 holdout power", index=False)
        rollback.to_excel(xw, sheet_name="H8 rollback rules", index=False)
        bridge.to_excel(xw, sheet_name="Profit bridge", index=False)
    pd.set_option("display.width", 220)
    print(f"raise {int(rise.sum())} cut {int(cut.sum())} | FAIL {int(op.Rule_FAILs.sum())} | flagged SKUs {int((op.Rule_FLAGs > 0).sum())} | basket {basket:+.2f}% "
          f"({basket / CPI_MONTHLY:.1f} months CPI) | rounding {op['Rounding_GP_effect_$'].sum():+,.0f} $/yr")
    print(wv.round(1).to_string()); print(wins.round(1).to_string(index=False)); print(size_tab.round(2).to_string(index=False)); print(f"control-store tracking error {track_err:.3f}"); print(power.round(2).to_string(index=False)); print(rollback.to_string(index=False)); print(bridge.to_string(index=False))
    print((rules == "FAIL").sum()[lambda x: x > 0].to_string()); print((rules == "FLAG").sum()[lambda x: x > 0].to_string())


if __name__ == "__main__":
    main()
