"""Store-wise Fresmart selling prices for the Pricing Studio (Today's price: Store dropdown and Price by store).

For every studio article and every store: the store's latest shelf price with IVA (sales pack, the same basis as the
studio's chain price), the date it last changed, and the store's units and sales over the last 52 weeks.
Chain price in the studio = the most common store price, so a store's gap to it shows where a store is off the chain price.

Inputs:  checkpoints/price_changes.parquet (store price records, in the article master's sales unit)
         clean/dim_location.parquet (store name, class, channel)
         clean/allsku/model_weekly.parquet (weekly units and sales per store)
         dashboard/studio/data/skus.json, meta.json (studio articles and their MainGroup files)
Outputs: dashboard/studio/data/stores.json (store list), dashboard/studio/data/stores/gNN.json (per MainGroup)
Run after build_studio_data.py:  python scripts/build_store_prices.py
"""
import json
from pathlib import Path

import pandas as pd
import pyarrow.parquet as pq

ROOT = Path(__file__).resolve().parents[1]
CL = ROOT / "clean"
OUT = ROOT / "dashboard" / "studio" / "data"
FX = 1050.0

sk = json.loads((OUT / "skus.json").read_text(encoding="utf-8"))
skus = pd.DataFrame(sk["rows"], columns=sk["columns"])[["code", "group"]].assign(code=lambda x: x.code.astype(str))
files = json.loads((OUT / "meta.json").read_text(encoding="utf-8"))["history_files"]
codes = set(skus.code)

# latest price per store and article: the full price extract (checkpoints), in the article's sales unit (article master)
p = pd.read_parquet(ROOT / "checkpoints" / "price_changes.parquet", columns=["PlantName", "ArticleCode", "SalesUOM", "PriceIVA", "EffectiveTS"]).rename(columns={"PlantName": "Plant"})
p["code"] = p.ArticleCode.astype(str).str.lstrip("0")
m = pd.read_parquet(ROOT / "checkpoints" / "dim_article_master.parquet", columns=["ArticalCode", "SalesUOM"])
uom = dict(zip(m.ArticalCode.astype(str).str.lstrip("0"), m.SalesUOM))
p = p[p.code.isin(codes) & (p.SalesUOM == p.code.map(uom)) & (p.PriceIVA > 0)].sort_values("EffectiveTS")
last = p.groupby(["Plant", "code"]).tail(1)[["Plant", "code", "PriceIVA", "EffectiveTS"]]
# date the store's price last changed (first record of the current price run)
p["chg"] = p.groupby(["Plant", "code"]).PriceIVA.transform(lambda s: (s.diff().abs() > 0.005).cumsum())
since = p.groupby(["Plant", "code", "chg"]).EffectiveTS.min().groupby(level=[0, 1]).last().rename("Since").reset_index()
last = last.merge(since, on=["Plant", "code"], how="left")

# units and sales per store, last 52 weeks
t = pq.read_table(CL / "allsku" / "model_weekly.parquet", columns=["Week", "Plant", "Code", "Qty_Clean", "Sales_KZ"]).to_pandas()
t["Code"] = t.Code.astype(str)
t = t[t.Code.isin(codes) & (t.Week > t.Week.max() - pd.Timedelta(weeks=52))]
sales = t.groupby(["Plant", "Code"]).agg(Units=("Qty_Clean", "sum"), Sales=("Sales_KZ", "sum")).reset_index().rename(columns={"Code": "code"})
last_week = t.Week.max()

d = last.merge(sales, on=["Plant", "code"], how="outer")

loc = pd.read_parquet(CL / "dim_location.parquet")[["Plant", "Store_Name", "Store_Class", "Channel"]].drop_duplicates("Plant")
plants = sorted(set(d.Plant))
loc = loc.set_index("Plant").reindex(plants)
stores = [[pl, (r.Store_Name if isinstance(r.Store_Name, str) else pl), r.Store_Class if isinstance(r.Store_Class, str) else "",
           r.Channel if isinstance(r.Channel, str) else ""] for pl, r in loc.iterrows()]
idx = {s[0]: i for i, s in enumerate(stores)}

(OUT / "stores").mkdir(exist_ok=True)
d = d.merge(skus, on="code", how="left")
n_rows = 0
for grp, f in files.items():
    g = d[d.group == grp]
    out = {}
    for code, r in g.groupby("code"):
        out[code] = [[idx[x.Plant], None if pd.isna(x.PriceIVA) else round(float(x.PriceIVA), 2),
                      None if pd.isna(x.Since) else x.Since.strftime("%Y-%m-%d"),
                      None if pd.isna(x.Units) else round(float(x.Units), 1),
                      None if pd.isna(x.Sales) else round(float(x.Sales) / FX, 0)] for x in r.itertuples()]
        n_rows += len(r)
    (OUT / "stores" / f).write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")

(OUT / "stores.json").write_text(json.dumps({"stores": stores, "cols": ["store", "price", "since", "units_52w", "sales_52w_usd"],
                                             "price_to": str(last.EffectiveTS.max())[:10], "sales_to": str(last_week)[:10],
                                             "files": files}, separators=(",", ":")), encoding="utf-8")
print(f"{len(stores)} stores, {d.code.nunique()} articles, {n_rows} store-article rows; prices to {str(last.EffectiveTS.max())[:10]}, sales to {str(last_week)[:10]}")
