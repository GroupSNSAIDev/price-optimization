"""Competitor prices from the weekly KVI shopping reports (Newaco 'Controlo Shopping Diario - Luanda', sheet 'Rosto').

One file per survey week (Jun - Nov 2026). Each row is a Fresmart KVI article; each competitor store has a price column
and an 'M' column (marker: PROMO / PROMOCAO = promotion, EMB = price worked out from a pack, a brand name = the store's
cheapest like product of another brand, used where the article is not sold there).

Cleaning
- header row found by 'Lowest Price'; article columns (main group .. name, Fresmart price, flags) by position.
- store names unified (e.g. 'AFRICANA DISCUNT' -> 'AFRICANA DISCOUNT', 'MAXI MAINGA' / 'MAXI - MAIANGA' -> 'MAXI MAIANGA');
  '#REF!' columns dropped; 'FRESMART CUCA' (own store) kept apart as Fresmart's surveyed shelf price.
- survey date = the date in the file name (the sheet's date row is often a copied or day/month-swapped value);
  the sheet date is kept as Sheet_Date.
- prices: numbers > 0 only; Excel errors and text dropped.
- flags per price: Promo, Other_Brand (brand marker), Pack_Price (EMB / KG), Outlier (price < 1/3 or > 3x Fresmart's price).
  Price_Clean = like-for-like, regular price: not promo, not other brand, not outlier.
- article codes matched to the article master (Active_status, In_Scope).
- a file that repeats the previous week's prices exactly is flagged (Duplicate_Of).

Outputs: clean/competitors/kvi_prices.parquet (long: one row per article, store and week)
         analysis/competitors/kvi_competitor_prices.xlsx (Read me, Prices, Latest, Article x week, Stores, Files, Issues)
Run:  python scripts/import_kvi_reports.py [folder]   (default raw/kvi_reports: the weekly files, incl. studio uploads)
"""
import re
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CL, OUT = ROOT / "clean" / "competitors", ROOT / "analysis" / "competitors"

STORE_FIX = {
    "AFRICANA DISCUNT": "AFRICANA DISCOUNT",
    "ARREIOU-KILAMBA": "ARREIOU KILAMBA",
    "MAXI - MORRO BENTO": "MAXI MORRO BENTO",
    "MAXI - MAIANGA": "MAXI MAIANGA", "MAXI MAINGA": "MAXI MAIANGA",
    "KERO-NOVAVIDA": "KERO NOVA VIDA",
    "KERO-KILAMBA": "KERO KILAMBA",
    "ALIMENTA ANGOLA-CAMAMA 2": "ALIMENTA ANGOLA CAMAMA",
    "ALIMENTA ANGOLA-ZANGO": "ALIMENTA ANGOLA ZANGO",
    "NOSSA-CASA MUNDO VERDE": "NOSSA CASA MUNDO VERDE",
}
CHAINS = ["AFRICANA", "ANGOMART", "SHOPRITE", "ARREIOU", "NOSSA CASA", "MAXI", "KERO", "ALIMENTA ANGOLA"]
OWN = "FRESMART CUCA"


FILE_DATE_FIX = {"KVI 7.11.2026.xlsx": datetime(2026, 11, 17)}   # name typo: the sheet says 17/11/2026 and it follows 09.11


def file_date(name):
    if name.strip() in FILE_DATE_FIX:
        return FILE_DATE_FIX[name.strip()]
    m = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", name)
    return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)))


def sheet_date(v):
    if isinstance(v, datetime):
        return v
    try:
        return datetime.strptime(str(v).strip(), "%d/%m/%Y")
    except ValueError:
        return None


def num(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return np.nan
    return x if np.isfinite(x) and x > 0 else np.nan


def bench_date(ws_rows):
    """'Benchmark date:' cell of the 3.1.1-A template (dd.mm.yyyy text or an Excel date)"""
    for r in ws_rows[:6]:
        for j, v in enumerate(r or ()):
            if isinstance(v, str) and v.strip().lower().startswith("benchmark date"):
                d = next((x for x in r[j + 1:] if x not in (None, "")), None)
                if isinstance(d, datetime):
                    return d
                m = re.search(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4})", str(d or ""))
                if m:
                    return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    return None


def read_benchmark(path, wb):
    """NEWACO-SOP-3.1.1-A Competitor Benchmarking (sheet 'Price Benchmark'), the weekly KVI file from 15 Nov 2026 on.
    Fresmart's price and the competitor prices are in the same unit (the template's own rule: a different pack is converted
    to our pack before it is entered). Stores in 'Exclude store 1/2' are on promotion -> PROMO; 'Compared with':
    Equivalent brand -> other brand, Different pack -> EMB (pack price), Comp promo without an excluded store -> the lowest
    store is the promotion, Near expiry -> the lowest store left out, FM promo -> Fresmart's own price is a promotion (left out)."""
    rows = list(wb["Price Benchmark"].iter_rows(values_only=True))
    norm = lambda v: re.sub(r"\s+", " ", str(v or "")).strip().lower()
    h = next(i for i, r in enumerate(rows) if r and any(norm(v) == "article code" for v in r))
    hdr = [norm(v) for v in rows[h]]
    col = lambda name: next(j for j, v in enumerate(hdr) if v.startswith(name))
    c_code, c_desc, c_dep, c_cat, c_sub = col("article code"), col("article description"), col("department"), col("category"), col("sub category")
    c_imp, c_stock, c_fm, c_low, c_lows, c_sug = col("import"), col("in stock"), col("fresmart price"), col("lowest comp price"), col("lowest price store"), col("suggestion")
    c_cmp, c_art = col("compared with"), col("competitor article")
    c_ex = [j for j, v in enumerate(hdr) if v.startswith("exclude store")]
    stores = []
    for j in range(c_art + 1, len(hdr)):
        if not rows[h][j] or not str(rows[h][j]).strip():
            break
        stores.append((j, str(rows[h][j]).strip()))
    fd = file_date(path.name) if re.search(r"\d{1,2}\.\d{1,2}\.\d{4}", path.name) else bench_date(rows)
    out, own = [], []
    for r in rows[h + 1:]:
        code = num(r[c_code]) if r and len(r) > c_code else np.nan
        if np.isnan(code) or not r[c_desc]:
            continue
        code = str(int(code))
        cmp_ = str(r[c_cmp] or "").strip()
        lc = cmp_.lower()
        fm = num(r[c_fm])
        base = {"Survey_Date": fd, "File": path.name.strip(), "Code": code, "Article": str(r[c_desc]).strip(),
                "MainGroup": r[c_dep], "SubGroup": r[c_cat], "Category": r[c_sub], "Import_Local": r[c_imp],
                "Fresmart_Price_Kz": np.nan if "fm promo" in lc else fm,
                "Fresmart_Stock": {"Y": 1, "N": 0}.get(str(r[c_stock] or "").strip().upper()[:1], num(r[c_stock]) if num(r[c_stock]) == num(r[c_stock]) else None),
                "Compared": cmp_ or None,
                "Report_Lowest_Kz": num(r[c_low]), "Report_Lowest_Store": r[c_lows], "Report_Remark": r[c_sug],
                "Cheapest_In_Category_Row": False}
        excl = {STORE_FIX.get(str(r[j]).strip(), str(r[j]).strip()) for j in c_ex if r[j] not in (None, "")}
        prices = {s: num(r[j]) for j, s in stores if j < len(r)}
        valid = {s: p for s, p in prices.items() if p == p}
        low = min(valid, key=valid.get) if valid else None
        for s, p in valid.items():
            st = STORE_FIX.get(s, s)
            if st in excl:
                mk = "PROMO"
            elif "comp promo" in lc and not excl and s == low:
                mk = "PROMO"
            elif "near expiry" in lc and s == low:
                mk = "NEAR EXPIRY"
            elif "equivalent brand" in lc:
                mk = str(r[c_art]).strip() if r[c_art] else "EQUIVALENT BRAND"
            elif "different pack" in lc:
                mk = "EMB"
            else:
                mk = None
            out.append({**base, "Store_Raw": s, "Store": st, "Price_Kz": p, "Marker": mk, "Sheet_Date": fd})
        if fm == fm:
            own.append({**base, "Store_Raw": "FRESMART", "Store": "FRESMART", "Price_Kz": fm, "Marker": "PROMO" if "fm promo" in lc else None, "Sheet_Date": fd})
    return pd.DataFrame(out), pd.DataFrame(own), [STORE_FIX.get(s, s) for _, s in stores]


def read(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    if "Rosto" not in wb.sheetnames and "Price Benchmark" in wb.sheetnames:
        return read_benchmark(path, wb)
    ws = wb["Rosto"]
    rows = list(ws.iter_rows(values_only=True))
    h = next(i for i, r in enumerate(rows) if r and "Lowest Price" in r)
    hdr, dts = rows[h], rows[h + 1]
    stop = next((j for j in range(19, len(hdr)) if hdr[j] == "Controlo para enviar"), len(hdr))
    stores = [(j, str(hdr[j]).strip(), dts[j]) for j in range(19, stop) if hdr[j] and str(hdr[j]).strip() not in ("#REF!",)]
    fd = file_date(path.name)
    out, own = [], []
    for i in range(h + 2, len(rows)):
        r = rows[i]
        code = num(r[4]) if len(r) > 4 else np.nan
        if np.isnan(code) or not r[6]:
            continue
        code = str(int(code))
        fill = ws.cell(row=i + 1, column=7).fill
        yellow = bool(fill and fill.fgColor and fill.fgColor.type == "rgb" and str(fill.fgColor.rgb).upper().endswith("FFFF00"))
        base = {"Survey_Date": fd, "File": path.name.strip(), "Code": code, "Article": str(r[6]).strip(),
                "MainGroup": r[1], "SubGroup": r[2], "Category": r[3], "Import_Local": r[5],
                "Fresmart_Price_Kz": num(r[13]), "Fresmart_Stock": r[11], "Compared": r[12],
                "Report_Lowest_Kz": num(r[14]), "Report_Lowest_Store": r[15], "Report_Remark": r[18] if len(r) > 18 else None,
                "Cheapest_In_Category_Row": yellow}
        for j, s, sd in stores:
            p = num(r[j]) if j < len(r) else np.nan
            mk = r[j + 1] if j + 1 < len(r) else None
            mk = None if mk is None or str(mk).strip() in ("", "0", "#REF!") else str(mk).strip()
            if np.isnan(p):
                continue
            rec = {**base, "Store_Raw": s, "Store": STORE_FIX.get(s, s), "Price_Kz": p, "Marker": mk, "Sheet_Date": sheet_date(sd)}
            (own if rec["Store"] == OWN else out).append(rec)
    return pd.DataFrame(out), pd.DataFrame(own), [STORE_FIX.get(s, s) for _, s, _ in stores]


def main():
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "raw" / "kvi_reports"
    files = sorted(folder.glob("*.xlsx"), key=lambda p: file_date(p.name))
    parts, owns, info = [], [], []
    for f in files:
        d, o, st = read(f)
        parts.append(d); owns.append(o)
        info.append({"File": f.name.strip(), "Survey_Date": file_date(f.name), "Articles": d.Code.nunique(),
                     "Stores": len([s for s in st if s != OWN]), "Prices": len(d),
                     "Sheet_Dates": ", ".join(sorted({x.strftime("%d %b %Y") for x in d.Sheet_Date.dropna()}))})
        print(f"{f.name.strip():40s} {info[-1]['Articles']:4d} articles {info[-1]['Stores']:3d} stores {len(d):5d} prices", flush=True)
    d = pd.concat(parts, ignore_index=True)
    own = pd.concat(owns, ignore_index=True)
    for t in (d, own):                                  # mixed text / number columns across the two report formats
        t["Fresmart_Stock"] = pd.to_numeric(t["Fresmart_Stock"], errors="coerce")
        for c in ["Compared", "Report_Remark", "Report_Lowest_Store", "Import_Local", "Marker", "MainGroup", "SubGroup", "Category"]:
            if c in t:
                t[c] = t[c].map(lambda v: None if v is None or (isinstance(v, float) and v != v) else str(v))
    fi = pd.DataFrame(info)

    # same survey date twice (e.g. two copies): keep the later file
    d = d.drop_duplicates(["Survey_Date", "Code", "Store"], keep="last")

    # a week that repeats the previous week's prices exactly
    key = d.groupby("Survey_Date").apply(lambda g: tuple(sorted(zip(g.Code, g.Store, g.Price_Kz))))
    dup = {}
    for a, b in zip(key.index[:-1], key.index[1:]):
        if key[a] == key[b]:
            dup[b] = a
    fi["Duplicate_Of"] = fi.Survey_Date.map(lambda x: dup[x].strftime("%d %b %Y") if x in dup else None)

    d["Chain"] = d.Store.map(lambda s: next((c for c in CHAINS if s.startswith(c)), s))
    mk = d.Marker.fillna("").str.upper()
    d["Promo"] = mk.str.contains("PROMO")
    d["Pack_Price"] = mk.isin(["EMB", "KG"])
    d["Other_Brand"] = (mk != "") & ~d.Promo & ~d.Pack_Price
    d["Ratio_To_Fresmart"] = d.Price_Kz / d.Fresmart_Price_Kz
    d["Outlier"] = (d.Ratio_To_Fresmart < 1 / 3) | (d.Ratio_To_Fresmart > 3)
    d["Price_Clean_Kz"] = d.Price_Kz.where(~d.Promo & ~d.Other_Brand & ~d.Outlier)          # same article, regular price
    d["Price_Category_Kz"] = d.Price_Kz.where(~d.Promo & ~d.Outlier)                         # incl. the cheapest other brand
    d["Sheet_Date_Off_Days"] = (d.Sheet_Date - d.Survey_Date).dt.days

    # article master
    am = pd.read_parquet(ROOT / "clean" / "dim_article.parquet", columns=["ArticleCode", "ArticleName", "Active_status", "In_Scope"])
    am["Code"] = am.ArticleCode.astype(str).str.lstrip("0")
    am = am.drop_duplicates("Code").set_index("Code")
    d["Master_Name"] = d.Code.map(am.ArticleName)
    d["Active_status"] = d.Code.map(am.Active_status)
    d["In_Scope"] = d.Code.map(am.In_Scope).fillna(False).astype(bool)

    cols = ["Survey_Date", "Code", "Article", "MainGroup", "SubGroup", "Category", "Import_Local", "Chain", "Store", "Price_Kz",
            "Price_Clean_Kz", "Price_Category_Kz", "Marker", "Promo", "Other_Brand", "Pack_Price", "Outlier", "Fresmart_Price_Kz", "Ratio_To_Fresmart",
            "Fresmart_Stock", "Compared", "Cheapest_In_Category_Row", "Report_Lowest_Kz", "Report_Lowest_Store", "Report_Remark",
            "Active_status", "In_Scope", "Master_Name", "Store_Raw", "Sheet_Date", "Sheet_Date_Off_Days", "File"]
    d = d[cols].sort_values(["Code", "Survey_Date", "Chain", "Store"]).reset_index(drop=True)
    CL.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
    d.to_parquet(CL / "kvi_prices.parquet", index=False)
    own.to_parquet(CL / "kvi_fresmart_cuca.parquet", index=False)

    # latest clean price per article and store, and the market view per article
    c = d[d.Price_Clean_Kz.notna()]
    last = c.sort_values("Survey_Date").groupby(["Code", "Store"]).tail(1)
    latest = last.pivot_table(index=["Code"], columns="Store", values="Price_Clean_Kz")
    meta = d.sort_values("Survey_Date").groupby("Code").agg(Article=("Article", "last"), MainGroup=("MainGroup", "last"), SubGroup=("SubGroup", "last"),
                                                            Category=("Category", "last"), Fresmart_Price_Kz=("Fresmart_Price_Kz", "last"),
                                                            Last_Survey=("Survey_Date", "max"), Weeks_Surveyed=("Survey_Date", "nunique"),
                                                            Active_status=("Active_status", "last"))
    mkt = last.groupby("Code").Price_Clean_Kz.agg(Market_Min_Kz="min", Market_Median_Kz="median", Market_Max_Kz="max", Stores="count")
    latest = meta.join(mkt).join(latest)
    latest["Fresmart_vs_Median_%"] = (latest.Fresmart_Price_Kz / latest.Market_Median_Kz - 1) * 100
    latest["Fresmart_vs_Min_%"] = (latest.Fresmart_Price_Kz / latest.Market_Min_Kz - 1) * 100

    wk = c.groupby(["Code", "Survey_Date"]).Price_Clean_Kz.median().unstack()
    wk.columns = [x.strftime("%d %b") for x in wk.columns]
    wk = meta[["Article", "SubGroup"]].join(wk)

    st = d.groupby(["Chain", "Store"]).agg(Weeks=("Survey_Date", "nunique"), First=("Survey_Date", "min"), Last=("Survey_Date", "max"),
                                           Articles=("Code", "nunique"), Prices=("Price_Kz", "size"), Promo=("Promo", "sum"),
                                           Other_Brand=("Other_Brand", "sum"), Pack_Price=("Pack_Price", "sum"), Outlier=("Outlier", "sum"),
                                           Median_Ratio_To_Fresmart=("Ratio_To_Fresmart", "median")).reset_index()

    iss = []
    for (code, art), n in d[d.Active_status.ne("ACTIVE")].groupby(["Code", "Article"]).size().items():
        iss.append({"Issue": "article not ACTIVE in the master (or not found)", "Code": code, "Article": art, "Detail": f"{n} prices"})
    names = d.groupby("Code").Article.nunique()
    for code in names[names > 1].index:
        iss.append({"Issue": "same code, different names across files", "Code": code, "Article": " | ".join(sorted(d[d.Code == code].Article.unique())), "Detail": ""})
    for _, r in d[d.Outlier].iterrows():
        iss.append({"Issue": "price far from Fresmart's (dropped from clean)", "Code": r.Code, "Article": r.Article,
                    "Detail": f"{r.Survey_Date:%d %b} {r.Store}: {r.Price_Kz:,.0f} vs Fresmart {r.Fresmart_Price_Kz:,.0f}"})
    for _, r in fi[fi.Duplicate_Of.notna()].iterrows():
        iss.append({"Issue": "file repeats the previous week's prices", "Code": "", "Article": r.File, "Detail": f"same as {r.Duplicate_Of}"})
    off = d[d.Sheet_Date_Off_Days.abs() > 3].groupby(["File", "Store"]).Sheet_Date.first()
    for (f, s), v in off.items():
        iss.append({"Issue": "sheet date differs from the file date (file date used)", "Code": "", "Article": f, "Detail": f"{s}: sheet says {v:%d %b %Y}"})
    iss = pd.DataFrame(iss)

    readme = pd.DataFrame({"Item": [
        "Source", "Rows", "Survey date", "Store names", "Price_Kz", "Price_Clean_Kz", "Promo", "Other_Brand", "Pack_Price", "Outlier",
        "Price_Category_Kz", "Fresmart CUCA", "Latest", "Article x week"], "Meaning": [
        f"{len(files)} weekly KVI shopping reports, {fi.Survey_Date.min():%d %b %Y} to {fi.Survey_Date.max():%d %b %Y}, sheet 'Rosto'",
        "one row per article, competitor store and survey week",
        "the date in the file name (the sheet's own date is kept as Sheet_Date)",
        "unified across files (e.g. AFRICANA DISCUNT -> AFRICANA DISCOUNT, MAXI MAINGA -> MAXI MAIANGA)",
        "price as typed in the report, Kz",
        "like-for-like regular price: promotions, other-brand substitutes and outliers removed",
        "marker PROMO / PROMOCAO",
        "marker is a brand name: the store's cheapest like product of another brand",
        "marker EMB or KG: price worked out from a pack or per kg (kept in the clean price)",
        "price below 1/3 or above 3x Fresmart's price that week",
        "regular price incl. the store's cheapest other brand (the report's rule for commodity rows)",
        "Fresmart's own store column is kept apart (clean/competitors/kvi_fresmart_cuca.parquet)",
        "last clean price per article and store, with the market min / median / max and Fresmart's gap",
        "median clean competitor price per article and week"]})

    with pd.ExcelWriter(OUT / "kvi_competitor_prices.xlsx") as xw:
        readme.to_excel(xw, sheet_name="Read me", index=False)
        d.assign(Survey_Date=d.Survey_Date.dt.date, Sheet_Date=d.Sheet_Date.dt.date).to_excel(xw, sheet_name="Prices", index=False)
        latest.reset_index().assign(Last_Survey=lambda x: x.Last_Survey.dt.date).round(1).to_excel(xw, sheet_name="Latest", index=False)
        wk.reset_index().round(0).to_excel(xw, sheet_name="Article x week", index=False)
        st.assign(First=st.First.dt.date, Last=st.Last.dt.date).round(3).to_excel(xw, sheet_name="Stores", index=False)
        fi.assign(Survey_Date=fi.Survey_Date.dt.date).to_excel(xw, sheet_name="Files", index=False)
        iss.to_excel(xw, sheet_name="Issues", index=False)

    pd.set_option("display.width", 220)
    print(f"\n{len(d):,} prices, {d.Code.nunique()} articles, {d.Store.nunique()} stores, {d.Survey_Date.nunique()} weeks")
    print(f"clean {d.Price_Clean_Kz.notna().sum():,}  promo {d.Promo.sum()}  other brand {d.Other_Brand.sum()}  pack {d.Pack_Price.sum()}  outlier {d.Outlier.sum()}")
    print(f"articles ACTIVE {d[d.Active_status.eq('ACTIVE')].Code.nunique()}, in scope {d[d.In_Scope].Code.nunique()}")
    print(st.to_string(index=False))
    print(fi.to_string(index=False))
    print(iss.Issue.value_counts().to_string())


if __name__ == "__main__":
    main()
