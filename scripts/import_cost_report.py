"""Import cost report (VNCS = Sakidila wholesale vs ZCDC = Fresmart) for the studio's Today's price page.

Reads the category sheets of 'IMPORT COST VNCS VS ZCDC PRICE REPORT.xlsb' (same 34 columns as the POULTRY sheet),
keeps the articles shown in the studio (dashboard/studio/data/skus.json) and writes:
  clean/allsku/cost_report.parquet
  dashboard/studio/data/cost_report.json   columns (the report's own names, in display order), groups, rows
An article in more than one sheet is taken from its category sheet (CHILD_ARTICLE last).

Run:  python scripts/import_cost_report.py "C:/Users/DELL/Downloads/IMPORT COST VNCS VS ZCDC  PRICE REPORT.xlsb"
"""
import json
import sys
from datetime import datetime
from pathlib import Path

import pandas as pd
from pyxlsb import open_workbook

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dashboard" / "studio" / "data"
SHEETS = ["POULTRY", "CATTLE", "SEA-FOOD", "FNV", "DRY-DIVISION", "DAIRY- PRODUCTS", "PET", "BEVERAGES IMPORT", "SOPH", "CHILD_ARTICLE"]
ARTICLE = ["Article Code", "Description (EN)", "Description (PT)", "Short Discription", "PRODUCT", "Main Group", "Sub Group", "Merch-Category",
           "Purchase Group", "CTN Pack", "Article Type", "Import/Local", "HS CODE", "ACTIVE(Y/N)", "BRAND", "IVA"]
FRESMART = ["ZCDC\nSTK", "ZCDC\nC.P", "ZCDC\nS.P", "ZCDC\nGP%", "ZNCS\nSTK REMARK", "FM\nON_WAY"]
SAKIDILA = ["VNCS \nSTK", "VNCS\nC.P", "VNCS\nS.P", "VNCS\nGP%", "VNCS\nSTK REMARK", "TT\nON_WAY"]
COMPARE = ["VNCS/ ZCDC\n GP%", "ACTION \n", "NEW ZCDC\nPRICE", "NEW GP\nZCDC/VNCS", "ZCDC NEW\nGP%", "CASE"]
PCT = {"IVA", "ZCDC\nGP%", "VNCS\nGP%", "VNCS/ ZCDC\n GP%", "NEW GP\nZCDC/VNCS", "ZCDC NEW\nGP%"}
RENAME = {"GP%": "ZCDC\nGP%"}   # CATTLE names its Fresmart GP column plain "GP%"


def read(path, codes):
    rows = {}
    with open_workbook(str(path)) as wb:
        for name in SHEETS:
            with wb.get_sheet(name) as sh:
                it = sh.rows()
                head = [RENAME.get(c.v, c.v) for c in next(it)]
                for r in it:
                    v = r[0].v if r else None
                    if isinstance(v, (int, float)):
                        code = str(int(v))
                        if code in codes and code not in rows:
                            rows[code] = {"Sheet": name, **{h: c.v for h, c in zip(head, r) if h}}
    return rows


def main():
    path = Path(sys.argv[1])
    sk = json.loads((OUT / "skus.json").read_text(encoding="utf-8"))
    codes = {str(r[sk["columns"].index("code")]) for r in sk["rows"]}
    rows = read(path, codes)
    cols = ARTICLE[:4] + FRESMART + SAKIDILA + COMPARE + ARTICLE[4:]   # Fresmart first, then Sakidila (as asked); same names as the report
    d = pd.DataFrame([{c: r.get(c) for c in ["Sheet"] + cols} for r in rows.values()])
    for c in ["Article Code", "HS CODE"]:
        d[c] = d[c].map(lambda v: str(int(v)) if isinstance(v, (int, float)) and v == v else v)
    d.to_parquet(ROOT / "clean" / "allsku" / "cost_report.parquet", index=False)
    stamp = datetime.fromtimestamp(path.stat().st_mtime).strftime("%d %b %Y")
    table = ARTICLE[:4] + ["IVA"] + FRESMART + SAKIDILA + COMPARE   # the table; the other article columns stay for the article panel
    out = {"source": path.name, "file_date": stamp, "columns": cols, "table": table, "pct": sorted(PCT),
           "groups": [["Article", 5], ["Fresmart (ZCDC)", len(FRESMART)], ["Sakidila (VNCS)", len(SAKIDILA)], ["Comparison and action", len(COMPARE)]],
           "fresmart": FRESMART, "sakidila": SAKIDILA, "compare": COMPARE,
           "rows": json.loads(d.drop(columns="Sheet").to_json(orient="values", double_precision=4))}
    (OUT / "cost_report.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    print(f"cost report: {len(d)} of {len(codes)} studio articles found ({path.name}, saved {stamp})")
    print("missing:", ", ".join(sorted(codes - set(d["Article Code"]))))


if __name__ == "__main__":
    main()
