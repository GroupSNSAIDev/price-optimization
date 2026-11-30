"""Competitor prices from the weekly benchmark (NEWACO-SOP-3.1.1-A, sheet 'Price Benchmark') for the studio.

Every competitor store column in the sheet is kept (the yellow header names, as typed). Prices on promotion that the
team marked with 'Exclude store 1/2' are left out. Writes dashboard/studio/data/competitors.json in the studio's
competitor format: { file, at, builtin, rows: [{ code, comp, price, date, note }] }.

Run:  python scripts/import_competitors.py "C:/Users/DELL/Downloads/-KVI-24.11.2026 -LUANDA .xlsx"
"""
import json
import sys
from datetime import datetime
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dashboard" / "studio" / "data" / "competitors.json"


def main():
    path = Path(sys.argv[1])
    raw = pd.read_excel(path, sheet_name="Price Benchmark", header=None)
    hrow = next(i for i in range(15) if "Article\ncode" in raw.iloc[i].tolist())
    date = next(raw.iloc[i, j + 1] for i in range(hrow) for j in range(raw.shape[1] - 1) if str(raw.iloc[i, j]).strip() == "Benchmark date:")
    date = datetime.strptime(str(date).strip(), "%d.%m.%Y")
    head = raw.iloc[hrow].tolist()
    first = head.index("Competitor article\ncompared") + 1
    stores = []
    for h in head[first:]:
        if not isinstance(h, str) or not h.strip():
            break
        stores.append(h)
    d = raw.iloc[hrow + 1:].copy()
    d.columns = [h if isinstance(h, str) else f"_{i}" for i, h in enumerate(head)]
    d = d[pd.to_numeric(d["Article\ncode"], errors="coerce").notna()]
    rows = []
    for _, r in d.iterrows():
        code = str(int(r["Article\ncode"]))
        skip = {str(r[c]).strip() for c in ["Exclude store 1\n(on promotion)", "Exclude store 2\n(on promotion)"] if pd.notna(r[c])}
        note = "; ".join(str(r[c]).strip() for c in ["Compared with", "Competitor article\ncompared"] if pd.notna(r[c]))
        for s in stores:
            p = pd.to_numeric(r[s], errors="coerce")
            if pd.notna(p) and p > 0 and s not in skip:
                rows.append({"code": code, "comp": s.strip(), "price": float(p), "date": date.strftime("%Y-%m-%d"), **({"note": note} if note else {})})
    out = {"file": path.name.strip(), "at": date.strftime("%d %b %Y"), "builtin": True, "stores": [s.strip() for s in stores], "rows": rows}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"competitors: {len(stores)} stores, {d.shape[0]} articles, {len(rows)} prices, benchmark {out['at']}")
    print("stores:", ", ".join(out["stores"]))


if __name__ == "__main__":
    main()
