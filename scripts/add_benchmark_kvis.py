"""Add the KVIs of the weekly competitor benchmark (local and imported) to the studio selection.

Every article of the benchmark sheet that is in our article set (clean/allsku/article_roles.parquet) becomes a KVI in
clean/allsku/import_selection.parquet; articles already selected keep their row and are re-labelled KVI. Latest shelf
prices come from a fresh Azure Fact_Price pull, cleaned the same way as before (clean_and_link.clean_prices: main sales
pack, spikes removed, latest record per store, most common price across stores).

Run:  python scripts/add_benchmark_kvis.py "C:/Users/DELL/Downloads/-KVI-24.11.2026 -LUANDA .xlsx"
"""
import os
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pyodbc
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
CL = ROOT / "clean" / "allsku"
load_dotenv(ROOT / ".env")


def azure_prices(codes):
    cs = (f"DRIVER={{SQL Server}};SERVER={os.environ['AZURE_SQL_SERVER']};DATABASE={os.environ['AZURE_SQL_DATABASE']};"
          f"UID={os.environ['AZURE_SQL_USER']};PWD={os.environ['AZURE_SQL_PASSWORD']};Encrypt=yes;TrustServerCertificate=no;")
    loc = pd.read_excel(ROOT / "Formal Location Master.xlsx")
    plants = sorted(set(loc["ST-Code"].dropna().str.strip()) | {"HRCA"})
    plist = ",".join(f"'{p}'" for p in plants)
    clist = ",".join(f"'{c.zfill(18)}'" for c in codes)
    with pyodbc.connect(cs, timeout=30) as conn:
        p = pd.read_sql(f"select * from Newaco.Fact_Price where PlantName in ({plist}) and ArticleCode in ({clist})", conn)
    for c in ["Price", "Sec_Price_Per", "IVA", "PriceIVA"]:
        p[c] = pd.to_numeric(p[c], errors="coerce").astype(float)
    p["EffectiveTS"] = pd.to_datetime(p["Date"].astype(str) + p["Time"].astype(str).str.zfill(6), format="%Y%m%d%H%M%S", errors="coerce")
    p.to_parquet(ROOT / "checkpoints" / f"price_changes_benchmark_kvi_{pd.Timestamp.now():%Y%m%d}.parquet", index=False)
    return p


def shelf(p):
    spike = float(re.search(r"^SPIKE\s*=\s*([\d.]+)", (ROOT / "scripts" / "clean_and_link.py").read_text(encoding="utf-8"), re.M).group(1))
    uom = pd.read_parquet(ROOT / "clean" / "uom_conversion.parquet")[["ArticleCode", "UOM", "Factor"]]
    p = p[~(p.Price.isna() | (p.Price <= 0) | p.EffectiveTS.isna())]
    key = ["PlantName", "ArticleCode", "SalesUOM", "EffectiveTS"]
    p = p.drop_duplicates(key, keep="last").merge(uom, left_on=["ArticleCode", "SalesUOM"], right_on=["ArticleCode", "UOM"], how="left").dropna(subset=["Factor"])
    p["Base"] = p.Price / p.Factor
    p = p.sort_values(key).reset_index(drop=True)
    g = p.groupby(["PlantName", "ArticleCode", "SalesUOM"]).Base
    pr, nx = g.shift(1), g.shift(-1)
    p["Is_Spike"] = ((p.Base / pr > spike) & (p.Base / nx > spike)) | ((p.Base / pr < 1 / spike) & (p.Base / nx < 1 / spike))
    n = p.groupby(["PlantName", "ArticleCode", "SalesUOM"]).size().rename("n").reset_index()
    prim = n.sort_values("n").drop_duplicates(["PlantName", "ArticleCode"], keep="last")
    p = p.merge(prim[["PlantName", "ArticleCode", "SalesUOM"]].assign(Primary=True), on=["PlantName", "ArticleCode", "SalesUOM"], how="left")
    p["c"] = p.ArticleCode.astype(str).str.lstrip("0")
    q = p[p.Primary.fillna(False).astype(bool) & ~p.Is_Spike & (p.PriceIVA > 0)].sort_values("EffectiveTS")
    last = q.groupby(["PlantName", "c"]).tail(1)
    g = last.groupby("c")
    mode = lambda x: x.mode().iloc[0] if len(x.mode()) else np.nan
    s = pd.DataFrame({"Sales_UOM": g.SalesUOM.agg(mode), "IVA_%": g.IVA.median(), "Shelf_Price_KZ": g.PriceIVA.agg(mode),
                      "Min_Store_Price_KZ": g.PriceIVA.min(), "Max_Store_Price_KZ": g.PriceIVA.max(),
                      "Stores_Priced": g.PlantName.nunique(), "Last_Price_Record": g.EffectiveTS.max()})
    s["Stores_At_Main_Price_%"] = g.apply(lambda d: (d.PriceIVA == mode(d.PriceIVA)).mean() * 100)
    s["Changed_Since_12Nov_Stores"] = last[last.EffectiveTS > pd.Timestamp("2026-11-12 23:59")].groupby("c").PlantName.nunique()
    s["Changed_Since_12Nov_Stores"] = s.Changed_Since_12Nov_Stores.fillna(0).astype(int)
    return s.rename_axis("Code").reset_index()


def main():
    b = pd.read_excel(sys.argv[1], sheet_name="Price Benchmark", header=5)
    b = b[pd.to_numeric(b["Article\ncode"], errors="coerce").notna()]
    bench = set(b["Article\ncode"].astype(int).astype(str))
    roles = pd.read_parquet(CL / "article_roles.parquet").assign(Code=lambda d: d.Code.astype(str))
    sel = pd.read_parquet(CL / "import_selection.parquet")
    plan = set(pd.read_parquet(CL / "price_list.parquet", columns=["Code"]).Code.astype(str))
    if "Sales_Role" not in sel:
        sel["Sales_Role"] = sel.Role
    if "KVI_Source" not in sel:
        sel["KVI_Source"] = np.where(sel.Role == "KVI", "Sales score", "")
    sel.loc[sel.Code.isin(bench), "KVI_Source"] = np.where(sel.loc[sel.Code.isin(bench), "Role"] == "KVI", "Sales score + benchmark", "Benchmark")
    sel.loc[sel.Code.isin(bench), "Role"] = "KVI"
    add = sorted((bench & set(roles.Code) & plan) - set(sel.Code))
    left = sorted(bench - set(roles.Code) - set(sel.Code))
    print(f"benchmark {len(bench)} articles: {len(bench & set(sel.Code))} already selected, {len(add)} added, {len(left)} not in our article set")
    new = roles[roles.Code.isin(add)].copy()
    new["Sales_Role"] = new.Role
    new["Role"], new["KVI_Source"] = "KVI", "Benchmark"
    new["Import_Basis"] = np.where(new.Origin == "Imported", "Article master", "Local")
    s = shelf(azure_prices(add))
    old = pd.read_parquet(CL / "price_list.parquet", columns=["Code", "Shelf_Price_KZ"]).assign(Code=lambda d: d.Code.astype(str)).set_index("Code").Shelf_Price_KZ
    new = new.merge(s, on="Code", how="left")
    new["Shelf_Price_12Nov_KZ"] = new.Code.map(old)
    new["Price_Change_%"] = (new.Shelf_Price_KZ / new.Shelf_Price_12Nov_KZ - 1) * 100
    new["Shelf_Price_USD"] = new.Shelf_Price_KZ / 1050
    out = pd.concat([sel, new[[c for c in sel.columns if c in new.columns]]], ignore_index=True)
    out.to_parquet(CL / "import_selection.parquet", index=False)
    print(f"selection now {len(out)}: " + ", ".join(f"{k} {v}" for k, v in out.Role.value_counts().items()))
    print(f"new articles priced {new.Shelf_Price_KZ.notna().sum()} of {len(new)}, latest record {new.Last_Price_Record.max()}")
    print("not added (not in our article set):")
    print(b[b["Article\ncode"].astype(int).astype(str).isin(left)][["Article\ncode", "Article description"]].to_string(index=False))


if __name__ == "__main__":
    main()
