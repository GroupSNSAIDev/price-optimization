"""Article roles: KVI, Fast mover, Medium mover, Slow mover (+ Imported / Local tag).

Last 52 weeks, chain level, active articles (clean/allsku/scope.parquet).
  Speed       = baskets a year (Tickets: receipts that hold the article), comparable across kg / units / packs.
  Visibility  = KVI score: mean percentile of baskets a year, store reach (13 weeks) and revenue.
  KVI         = on the shelf, sold in >= 48 of 52 weeks, reach >= 80%, KVI score in the top 5% of eligible articles.
  Fast/Medium/Slow, the rest by baskets: articles making the first 50% of the remaining baskets are Fast,
                the next 30% Medium, the last 20% Slow (Pareto on baskets). Not on the shelf = Not on shelf.
Outputs: clean/allsku/article_roles.parquet, analysis/allsku/article_roles.xlsx
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CLEAN, OUT = ROOT / "clean" / "allsku", ROOT / "analysis" / "allsku"
KVI_WEEKS, KVI_REACH, KVI_TOP = 48, 80.0, 0.05
FAST_CUM, MEDIUM_CUM = 50.0, 80.0
ROLES = ["KVI", "Fast mover", "Medium mover", "Slow mover", "Not on shelf", "Non-trading"]
NON_TRADING = {"NON-TRADING", "3RD PARTY STOCK", "OFFICE"}   # bags, consignment, office supplies: not priced


def load():
    sc = pd.read_parquet(CLEAN / "scope.parquet", columns=["Code", "Name", "MainGroup", "SubGroup", "ShortDesc", "Brand", "On_Shelf", "Insight"])
    c = pd.read_parquet(CLEAN / "chain_weekly.parquet", columns=["Code", "Week", "Tickets", "Units", "Sales_USD", "Stores_Selling", "Stores_Open"])
    end = c.Week.max()
    y = c[c.Week > end - pd.Timedelta(weeks=52)]
    q = c[c.Week > end - pd.Timedelta(weeks=13)].assign(r=lambda d: d.Stores_Selling / d.Stores_Open * 100)
    a = y.groupby("Code").agg(Baskets_52w=("Tickets", "sum"), Units_52w=("Units", "sum"), Revenue_52w_USD=("Sales_USD", "sum"),
                              Weeks_Sold_52=("Units", lambda u: int((u > 0).sum())))
    a["Reach_13w_Pct"] = q.groupby("Code").r.mean()
    m = pd.read_parquet(ROOT / "checkpoints" / "dim_article_master.parquet", columns=["ArticalCode", "PurchaseType"])
    m["Code"] = m.ArticalCode.astype(str).str.lstrip("0")
    pt = m.drop_duplicates("Code").set_index("Code").PurchaseType
    d = sc.merge(a, left_on="Code", right_index=True, how="left")
    d[["Baskets_52w", "Units_52w", "Revenue_52w_USD", "Weeks_Sold_52", "Reach_13w_Pct"]] = d[["Baskets_52w", "Units_52w", "Revenue_52w_USD", "Weeks_Sold_52", "Reach_13w_Pct"]].fillna(0)
    d["Origin"] = d.Code.str.lstrip("0").map(pt).map({"Import": "Imported", "Local": "Local"}).fillna("Unknown")
    return d, end


def assign(d):
    d = d.copy()
    nt = d.MainGroup.isin(NON_TRADING)
    on = d.On_Shelf & (d.Baskets_52w > 0) & ~nt
    d["Role"] = np.select([nt, ~on], ["Non-trading", "Not on shelf"], "")
    pr = lambda s: s[on].rank(pct=True)
    d.loc[on, "KVI_Score"] = ((pr(d.Baskets_52w) + pr(d.Reach_13w_Pct) + pr(d.Revenue_52w_USD)) / 3 * 100).round(1)
    elig = on & (d.Weeks_Sold_52 >= KVI_WEEKS) & (d.Reach_13w_Pct >= KVI_REACH)
    cut = d.loc[on, "KVI_Score"].quantile(1 - KVI_TOP)
    d.loc[elig & (d.KVI_Score >= cut), "Role"] = "KVI"
    rest = d[d.Role == ""].sort_values("Baskets_52w", ascending=False)
    cum = rest.Baskets_52w.cumsum() / rest.Baskets_52w.sum() * 100
    prev = cum - rest.Baskets_52w / rest.Baskets_52w.sum() * 100   # share before this article: the one crossing a cut stays in the upper role
    d.loc[rest.index, "Role"] = np.select([prev < FAST_CUM, prev < MEDIUM_CUM], ["Fast mover", "Medium mover"], "Slow mover")
    d["Baskets_Rank"] = d.Baskets_52w.rank(ascending=False, method="first").astype(int)
    d["Was_Everyday_KVI"] = d.Insight.eq("Everyday KVI")
    return d


def summary(d):
    t = d.groupby("Role").agg(Articles=("Code", "size"), Imported=("Origin", lambda o: int((o == "Imported").sum())),
                              Local=("Origin", lambda o: int((o == "Local").sum())), Revenue_52w_USD=("Revenue_52w_USD", "sum"),
                              Baskets_52w=("Baskets_52w", "sum"), Median_Reach_Pct=("Reach_13w_Pct", "median"), Median_Weeks_Sold=("Weeks_Sold_52", "median")).reindex(ROLES)
    t["Revenue_Share_Pct"] = (t.Revenue_52w_USD / t.Revenue_52w_USD.sum() * 100).round(1)
    t["Basket_Share_Pct"] = (t.Baskets_52w / t.Baskets_52w.sum() * 100).round(1)
    t.loc["Total"] = t.sum(numeric_only=True)
    t.loc["Total", ["Median_Reach_Pct", "Median_Weeks_Sold"]] = np.nan
    return t.reset_index()


def main():
    d, end = load()
    d = assign(d)
    s = summary(d)
    cols = ["Code", "Name", "MainGroup", "SubGroup", "ShortDesc", "Brand", "Role", "Origin", "KVI_Score", "Baskets_52w", "Baskets_Rank", "Units_52w",
            "Revenue_52w_USD", "Weeks_Sold_52", "Reach_13w_Pct", "Was_Everyday_KVI"]
    d = d[cols].assign(_r=d.Role.map(ROLES.index)).sort_values(["_r", "KVI_Score", "Baskets_52w"], ascending=[True, False, False]).drop(columns="_r")
    d.to_parquet(CLEAN / "article_roles.parquet", index=False)
    by_group = d.pivot_table(index="MainGroup", columns="Role", values="Code", aggfunc="size", fill_value=0).reindex(columns=ROLES, fill_value=0)
    by_group["Total"] = by_group.sum(axis=1)
    kv = d[d.Role == "KVI"]
    overlap = pd.DataFrame([{"Item": "New KVIs", "Value": len(kv)}, {"Item": "Old Everyday KVIs", "Value": int(d.Was_Everyday_KVI.sum())},
                            {"Item": "In both", "Value": int(kv.Was_Everyday_KVI.sum())}])
    notes = pd.DataFrame({"Note": [f"Last 52 weeks to {end:%d %b %Y}, chain level, active articles.",
                                   "Baskets = receipts that contain the article (Tickets); comparable across kg, units and packs.",
                                   f"KVI: on the shelf, sold in >= {KVI_WEEKS} of 52 weeks, sold in >= {KVI_REACH:.0f}% of open stores (13 weeks), KVI score in the top {KVI_TOP:.0%}.",
                                   "KVI score = average percentile of baskets, store reach and revenue.",
                                   f"Rest ranked by baskets: first {FAST_CUM:.0f}% of baskets = Fast, to {MEDIUM_CUM:.0f}% = Medium, last {100 - MEDIUM_CUM:.0f}% = Slow.",
                                   "Origin from the article master PurchaseType (Import / Local).",
                                   "Draft for business review: the KVI list should be checked by the category team."]})
    with pd.ExcelWriter(OUT / "article_roles.xlsx") as xw:
        s.to_excel(xw, sheet_name="Summary", index=False)
        for r in ["KVI", "Fast mover", "Medium mover"]:
            d[d.Role == r].to_excel(xw, sheet_name=r + "s" if r != "KVI" else "KVIs", index=False)
        by_group.reset_index().to_excel(xw, sheet_name="By MainGroup", index=False)
        overlap.to_excel(xw, sheet_name="KVI vs old list", index=False)
        d.to_excel(xw, sheet_name="All articles", index=False)
        notes.to_excel(xw, sheet_name="Notes", index=False)
    pd.set_option("display.width", 200)
    print(s[["Role", "Articles", "Imported", "Local", "Revenue_Share_Pct", "Basket_Share_Pct", "Median_Reach_Pct", "Median_Weeks_Sold"]].to_string(index=False))
    print(overlap.to_string(index=False))
    print(kv.head(25)[["Code", "Name", "MainGroup", "Origin", "KVI_Score", "Reach_13w_Pct"]].to_string(index=False))


if __name__ == "__main__":
    main()
