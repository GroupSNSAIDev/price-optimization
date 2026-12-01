"""Imported KVIs: new-stock cost and the Sakidila +5% price floor, for the optimiser (allsku_optimise / allsku_finalise).

New cost: Azure Newaco.Fact_Stock_Details (daily opening / closing quantity and value per plant; value in USD).
  An arrival = a warehouse (not a store) whose stock rises by >= 5% of the chain's stock in one day; its unit cost =
  value added / quantity added. New cost = the latest arrival's cost, else the chain stock average cost on the last day.
  USD -> Kz at the rate in the sales COGS (KZ_COGS / USD_COGS).
Sakidila floor: Sakidila (VNCS, wholesale) S.P x 1.05 from the import cost report, put in our selling unit with the
  report's Fresmart S.P (same unit as Sakidila) against our Azure shelf price.
  Floor_Min_Chg = floor / today's shelf price - 1 (> 0: the shelf price is below the floor and must rise).

Writes clean/allsku/cost_floor.parquet and analysis/allsku/import_kvi_new_cost.xlsx.
Run:  python scripts/import_kvi_cost_floor.py [--pull]    (--pull refreshes the stock data from Azure first)
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CL = ROOT / "clean" / "allsku"
STOCK = ROOT / "checkpoints" / "stock_import_kvi.parquet"
SAK_MARGIN = 0.05
STORE = r"^(FE|LI|LF|LM|LO|SK|CA|HU|LB|MO|UI|LC|LU|MA|MB|ME|NE|NM|NZ|ON|PC|SA|SD|SO|SU|BG|BI|CP|DU|FP|KM|LAN)\d"


def kvis():
    s = pd.read_parquet(CL / "import_selection.parquet")
    return s[(s.Role == "KVI") & (s.Import_Basis != "Local")].set_index("Code")


def pull(codes):
    import pyodbc
    from dotenv import load_dotenv
    load_dotenv(ROOT / ".env")
    cs = (f"DRIVER={{SQL Server}};SERVER={os.environ['AZURE_SQL_SERVER']};DATABASE={os.environ['AZURE_SQL_DATABASE']};"
          f"UID={os.environ['AZURE_SQL_USER']};PWD={os.environ['AZURE_SQL_PASSWORD']};Encrypt=yes;TrustServerCertificate=no;")
    start = (pd.Timestamp.now() - pd.Timedelta(days=120)).strftime("%Y%m%d")
    with pyodbc.connect(cs, timeout=60) as c:
        d = pd.read_sql("select * from Newaco.Fact_Stock_Details where ArticleCode in (%s) and Date >= '%s'"
                        % (",".join(f"'{x.zfill(18)}'" for x in codes), start), c)
    d.to_parquet(STOCK, index=False)
    return d


def main():
    k = kvis()
    if "--pull" in sys.argv or not STOCK.exists():
        d = pull(list(k.index))
    else:
        d = pd.read_parquet(STOCK)
    d["c"] = d.ArticleCode.str.lstrip("0")
    d["Date"] = pd.to_datetime(d.Date.astype(str))
    d["dQ"], d["dV"] = d.CS_Qty - d.OS_Qty, d.CS_Value - d.OS_Value
    s = pd.read_parquet(sorted((ROOT / "checkpoints").glob("sales_article_level_*.parquet"))[-1], columns=["KZ_COGS", "USD_COGS"])
    fx = s.KZ_COGS.sum() / s.USD_COGS.sum()
    op = pd.read_parquet(CL / "optimal_prices.parquet").assign(Code=lambda x: x.Code.astype(str)).set_index("Code")
    cr = json.loads((ROOT / "dashboard" / "studio" / "data" / "cost_report.json").read_text(encoding="utf-8"))
    by = {str(r[0]): dict(zip(cr["columns"], r)) for r in cr["rows"]}
    store = d.Plants.str.match(STORE)
    last = d.Date.max()
    rows = []
    for code in k.index:
        x = d[d.c == code]
        L = x[x.Date == last]
        q, v = L.CS_Qty.sum(), L.CS_Value.sum()
        chain = x.groupby("Date").CS_Qty.sum()
        w = x[~store.loc[x.index] & (x.dQ > 0) & (x.dV > 0)]
        w = w[w.dQ >= 0.05 * w.Date.map(chain)].sort_values("Date")
        a = w.iloc[-1] if len(w) else None
        rep = by.get(code, {})
        shelf = k.at[code, "Shelf_Price_KZ"]
        sak, zsp = rep.get("VNCS\nS.P"), rep.get("ZCDC\nS.P")
        floor = shelf * sak * (1 + SAK_MARGIN) / zsp if (sak and zsp and shelf) else np.nan
        rows.append({"Code": code, "Name": k.at[code, "Name"], "Plan_Cost_KZ": op.C.get(code, np.nan),
                     "Stock_Avg_Cost_KZ": v / q * fx if q > 0 else np.nan, "Stock_Qty": q,
                     "Last_Arrival": a.Date if a is not None else pd.NaT, "Arrival_Plant": a.Plants if a is not None else None,
                     "Arrival_Qty": a.dQ if a is not None else np.nan, "Arrival_Cost_KZ": a.dV / a.dQ * fx if a is not None else np.nan,
                     "Shelf_Price_KZ": shelf, "Sakidila_SP": sak, "Fresmart_SP_Report": zsp, "Floor_Shelf_KZ": floor})
    r = pd.DataFrame(rows)
    r["New_Cost_KZ"] = r.Arrival_Cost_KZ.fillna(r.Stock_Avg_Cost_KZ)
    r["Cost_Source"] = np.where(r.Arrival_Cost_KZ.notna(), "latest arrival", "stock average")
    r["Cost_Chg_%"] = (r.New_Cost_KZ / r.Plan_Cost_KZ - 1) * 100
    r["Floor_Min_Chg"] = r.Floor_Shelf_KZ / r.Shelf_Price_KZ - 1
    r.to_parquet(CL / "cost_floor.parquet", index=False)
    print(f"{len(r)} imported KVIs | stock to {last:%d %b %Y}, FX {fx:,.0f} | cost up >2%: {(r['Cost_Chg_%'] > 2).sum()}, "
          f"down >2%: {(r['Cost_Chg_%'] < -2).sum()} | below Sakidila +5%: {(r.Floor_Min_Chg > 0).sum()}, no Sakidila price: {r.Floor_Shelf_KZ.isna().sum()}")


if __name__ == "__main__":
    main()
