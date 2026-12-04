"""KVI competitor EDA, step 1: numbers, tables and charts (report/kvi_eda/).

Inputs: clean/competitors/kvi_prices.parquet (scripts/import_kvi_reports.py), clean/allsku/chain_weekly.parquet (Fresmart POS),
        clean/allsku/scope.parquet. Like-for-like competitor price = Price_Clean_Kz. Fresmart price = the report's FM-CUCA price
        (same day as the survey); Fresmart sales / margin = chain POS for the survey's week (Monday start). USD at 1,050 Kz.
Run:  python scripts/kvi_eda_compute.py   then   python scripts/kvi_eda_pdf.py
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "report" / "kvi_eda"
CH = OUT / "charts"
CH.mkdir(parents=True, exist_ok=True)
FX = 1050.0
GREEN, NAVY, ORANGE, GREY, RED, PURPLE = "#3F7A1C", "#1F4E79", "#E08A1E", "#8A8F87", "#B03A2E", "#7A3E9D"
CHAIN_COL = {"SHOPRITE": "#C8102E", "KERO": "#E08A1E", "MAXI": "#1F4E79", "ALIMENTA ANGOLA": "#7A3E9D", "ARREIOU": "#2A9D8F",
             "AFRICANA": "#8C6D1F", "ANGOMART": "#5B8DB8", "NOSSA CASA": "#B5838D", "FRESMART": GREEN}
plt.rcParams.update({"font.family": "Segoe UI", "font.size": 9, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.edgecolor": "#9AA09A", "axes.labelcolor": "#333", "xtick.color": "#444", "ytick.color": "#444",
                     "axes.grid": True, "grid.color": "#E6E8E4", "grid.linewidth": .6, "axes.axisbelow": True,
                     "axes.titlesize": 10.5, "axes.titleweight": "bold", "axes.titlelocation": "left", "figure.dpi": 170})
N, T = {}, {}


def save(fig, name):
    fig.tight_layout()
    fig.savefig(CH / f"{name}.png", dpi=170, facecolor="white")
    plt.close(fig)


def gmean(x):
    x = np.asarray(x, float)
    x = x[np.isfinite(x) & (x > 0)]
    return float(np.exp(np.log(x).mean())) if len(x) else np.nan


d = pd.read_parquet(ROOT / "clean" / "competitors" / "kvi_prices.parquet")
d["Week"] = d.Survey_Date - pd.to_timedelta(d.Survey_Date.dt.weekday, unit="D")
weeks = sorted(d.Survey_Date.unique())
wlab = {w: pd.Timestamp(w).strftime("%d %b") for w in weeks}
sc = pd.read_parquet(ROOT / "clean" / "allsku" / "scope.parquet").assign(Code=lambda x: x.Code.astype(str)).set_index("Code")
cw = pd.read_parquet(ROOT / "clean" / "allsku" / "chain_weekly.parquet")
cw = cw[cw.Code.isin(set(d.Code)) & (cw.Week >= "2026-06-01")].copy()

# article master per code (latest name / group)
art = d.sort_values("Survey_Date").groupby("Code").agg(Article=("Article", "last"), MainGroup=("MainGroup", "last"),
                                                       SubGroup=("SubGroup", "last"), Import_Local=("Import_Local", "last"),
                                                       Active=("Active_status", "last"), Weeks=("Survey_Date", "nunique"))
art["Revenue_52w_USD"] = sc.Revenue_USD.reindex(art.index)
art["GP_52w_USD"] = sc.GP_USD.reindex(art.index)

# ------------------------------------------------------------------ 1 data at a glance
N["files"], N["weeks"] = int(d.File.nunique()), len(weeks)
N["first"], N["last"] = pd.Timestamp(weeks[0]).strftime("%d %b %Y"), pd.Timestamp(weeks[-1]).strftime("%d %b %Y")
N["articles"], N["stores"], N["chains"] = int(d.Code.nunique()), int(d.Store.nunique()), int(d.Chain.nunique())
N["prices"], N["clean"] = int(len(d)), int(d.Price_Clean_Kz.notna().sum())
N["promo"], N["other_brand"], N["pack"], N["outlier"] = int(d.Promo.sum()), int(d.Other_Brand.sum()), int(d.Pack_Price.sum()), int(d.Outlier.sum())
N["active"] = int(art.Active.eq("ACTIVE").sum())
N["kvi_rev_share"] = float(art.Revenue_52w_USD.sum() / sc[sc.in_scope.fillna(False).astype(bool)].Revenue_USD.sum() * 100)
N["kvi_rev_usd"] = float(art.Revenue_52w_USD.sum())
grid = d.groupby(["Store", "Survey_Date"]).size().unstack()
art_per_week = d.groupby("Survey_Date").Code.nunique()
N["articles_per_week_min"], N["articles_per_week_max"] = int(art_per_week.min()), int(art_per_week.max())
art_all = art.Weeks.value_counts().sort_index()
N["articles_all_weeks"] = int((art.Weeks == len(weeks)).sum())
N["articles_le5_weeks"] = int((art.Weeks <= 5).sum())

fig, ax = plt.subplots(figsize=(9.6, 4.4))
g = grid.reindex(columns=weeks)
order = d.groupby("Store").Chain.first().sort_values().index
g = g.reindex(order)
im = ax.imshow(g.fillna(0).values, aspect="auto", cmap="Greens", vmin=0, vmax=g.max().max())
for i in range(g.shape[0]):
    for j in range(g.shape[1]):
        v = g.iat[i, j]
        if pd.notna(v):
            ax.text(j, i, int(v), ha="center", va="center", fontsize=6, color="white" if v > 60 else "#222")
        else:
            ax.text(j, i, "–", ha="center", va="center", fontsize=7, color="#B03A2E")
ax.set_yticks(range(len(g.index)), [s.title() for s in g.index], fontsize=7.5)
ax.set_xticks(range(len(weeks)), [wlab[w] for w in weeks], rotation=60, fontsize=7)
ax.grid(False)
ax.set_title("Prices recorded per store and survey week (– = store not surveyed)")
save(fig, "coverage")

# survey articles per week / stores per week
fig, ax = plt.subplots(figsize=(9.6, 2.6))
ax.bar([wlab[w] for w in weeks], art_per_week.reindex(weeks).values, color=GREEN, width=.65, label="Articles")
ax2 = ax.twinx()
ax2.plot([wlab[w] for w in weeks], d.groupby("Survey_Date").Store.nunique().reindex(weeks).values, color=NAVY, marker="o", ms=3, lw=1.6)
ax2.set_ylim(0, 16); ax2.grid(False); ax2.set_ylabel("Stores", color=NAVY); ax2.spines["right"].set_visible(True)
ax.set_ylabel("Articles", color=GREEN); ax.tick_params(axis="x", rotation=60, labelsize=7)
ax.set_title("Survey size per week: articles (bars) and competitor stores (line)")
save(fig, "survey_size")

# ------------------------------------------------------------------ 2 quality
q = d.groupby("Store").agg(Chain=("Chain", "first"), Weeks=("Survey_Date", "nunique"), Articles=("Code", "nunique"), Prices=("Price_Kz", "size"),
                           Promo=("Promo", "sum"), Other_brand=("Other_Brand", "sum"), Pack=("Pack_Price", "sum"), Outlier=("Outlier", "sum"),
                           Clean=("Price_Clean_Kz", "count"))
q["Clean_%"] = q.Clean / q.Prices * 100
T["quality"] = q.sort_values(["Chain", "Store"]).reset_index()
fig, ax = plt.subplots(figsize=(9.6, 3.6))
qq = q.sort_values("Prices")
left = np.zeros(len(qq))
for col, c, lab in [("Clean", GREEN, "Like-for-like regular"), ("Other_brand", ORANGE, "Other brand (cheapest in category)"),
                    ("Promo", RED, "Promotion"), ("Outlier", GREY, "Outlier")]:
    v = qq[col].values if col != "Clean" else qq.Clean.values
    ax.barh([s.title() for s in qq.index], v, left=left, color=c, label=lab, height=.7)
    left += v
ax.legend(ncol=4, fontsize=7.5, loc="lower right", frameon=False)
ax.set_xlabel("Prices recorded, 20 weeks"); ax.tick_params(axis="y", labelsize=7.5)
ax.set_title("What each store's prices are: like-for-like, other brand, promotion, outlier")
save(fig, "quality")

# Fresmart report price vs POS average price that week
pos = cw[["Code", "Week", "Price_KZ", "Regular_Price_KZ", "Units", "Sales_USD", "GP_KZ", "Margin_Pct", "Unit_Cost_KZ", "Stores_Selling"]]
fm = d.drop_duplicates(["Code", "Survey_Date"])[["Code", "Survey_Date", "Week", "Fresmart_Price_Kz"]].merge(pos, on=["Code", "Week"], how="left")
fm["POS_ratio"] = fm.Fresmart_Price_Kz / fm.Price_KZ
ok = fm.POS_ratio.notna()
N["pos_match"] = int(ok.sum())
N["pos_within5"] = float((fm.POS_ratio[ok].sub(1).abs() <= .05).mean() * 100)
N["pos_median_ratio"] = float(fm.POS_ratio[ok].median())
N["pos_off15"] = int((fm.POS_ratio[ok].sub(1).abs() > .15).sum())
T["pos_off"] = (fm[ok & (fm.POS_ratio.sub(1).abs() > .15)].groupby("Code").agg(Weeks=("Survey_Date", "size"), Report_Kz=("Fresmart_Price_Kz", "median"),
                                                                                  POS_Kz=("Price_KZ", "median"), Ratio=("POS_ratio", "median"))
                .join(art.Article).sort_values("Weeks", ascending=False).head(12).reset_index())

# ------------------------------------------------------------------ 3 price position
c = d[d.Price_Clean_Kz.notna()]
aw = c.groupby(["Code", "Survey_Date"]).agg(Mkt_Med=("Price_Clean_Kz", "median"), Mkt_Min=("Price_Clean_Kz", "min"), Mkt_Max=("Price_Clean_Kz", "max"),
                                             N_Stores=("Price_Clean_Kz", "size"), FM=("Fresmart_Price_Kz", "first")).reset_index()
aw = aw[aw.FM.notna() & (aw.N_Stores >= 2)]
aw["Gap_Med_%"] = (aw.FM / aw.Mkt_Med - 1) * 100
aw["Gap_Min_%"] = (aw.FM / aw.Mkt_Min - 1) * 100
aw = aw.merge(pos[["Code", "Week", "Units", "Sales_USD", "Margin_Pct"]], left_on=["Code", aw.Survey_Date - pd.to_timedelta(aw.Survey_Date.dt.weekday, unit="D")],
              right_on=["Code", "Week"], how="left")
idx_w = aw.groupby("Survey_Date").apply(lambda g: pd.Series({
    "Index_vs_median": gmean(g.FM / g.Mkt_Med) * 100, "Index_vs_min": gmean(g.FM / g.Mkt_Min) * 100,
    "Index_vs_median_wtd": float(np.exp(np.average(np.log(g.FM / g.Mkt_Med), weights=g.Sales_USD.fillna(0) + 1e-6))) * 100,
    "Cheaper_%": (g.FM < g.Mkt_Med).mean() * 100, "Dearer_than_all_%": (g.FM > g.Mkt_Max).mean() * 100,
    "Cheapest_%": (g.FM <= g.Mkt_Min).mean() * 100, "Articles": len(g)}))
T["index_week"] = idx_w.reset_index()
N["index_med_mean"] = float(idx_w.Index_vs_median.mean())
N["index_med_first"], N["index_med_last"] = float(idx_w.Index_vs_median.iloc[0]), float(idx_w.Index_vs_median.iloc[-1])
N["index_wtd_mean"] = float(idx_w.Index_vs_median_wtd.mean())
N["index_min_mean"] = float(idx_w.Index_vs_min.mean())
N["cheaper_mean"] = float(idx_w["Cheaper_%"].mean())
N["cheapest_mean"] = float(idx_w["Cheapest_%"].mean())
N["dearest_mean"] = float(idx_w["Dearer_than_all_%"].mean())

fig, ax = plt.subplots(figsize=(9.6, 3.4))
x = [wlab[w] for w in idx_w.index]
ax.plot(x, idx_w.Index_vs_median, color=GREEN, marker="o", ms=3.5, lw=2, label="vs market median (simple)")
ax.plot(x, idx_w.Index_vs_median_wtd, color=GREEN, ls="--", lw=1.4, label="vs market median (weighted by Fresmart sales)")
ax.plot(x, idx_w.Index_vs_min, color=RED, marker="o", ms=3, lw=1.6, label="vs cheapest store")
ax.axhline(100, color="#333", lw=.8)
ax.set_ylabel("Fresmart price index (market = 100)"); ax.tick_params(axis="x", rotation=60, labelsize=7)
ax.legend(fontsize=7.5, frameon=False, ncol=3, loc="upper left")
ax.set_title("Fresmart price index against the market, like-for-like KVIs")
save(fig, "index_week")

# per chain index over time
cc = c.groupby(["Code", "Survey_Date", "Chain"]).agg(P=("Price_Clean_Kz", "median"), FM=("Fresmart_Price_Kz", "first")).reset_index()
cc = cc[cc.FM.notna()]
ci = cc.groupby(["Chain", "Survey_Date"]).apply(lambda g: gmean(g.FM / g.P) * 100 if len(g) >= 10 else np.nan).unstack(0)
cn = cc.groupby(["Chain", "Survey_Date"]).size().unstack(0)
fig, ax = plt.subplots(figsize=(9.6, 3.8))
for ch in ci.columns:
    s = ci[ch].dropna()
    ax.plot([wlab[w] for w in s.index], s.values, color=CHAIN_COL.get(ch, GREY), lw=1.8, marker="o", ms=2.5, label=ch.title())
ax.axhline(100, color="#333", lw=.8)
ax.set_ylabel("Fresmart index (chain = 100)"); ax.tick_params(axis="x", rotation=60, labelsize=7)
ax.legend(fontsize=7.5, frameon=False, ncol=4, loc="lower left")
ax.set_title("Fresmart against each chain: below 100 = Fresmart cheaper on the same articles")
save(fig, "index_chain")
chain_sum = cc.groupby("Chain").apply(lambda g: pd.Series({"Index": gmean(g.FM / g.P) * 100, "Pairs": len(g), "Articles": g.Code.nunique(),
                                                           "FM_cheaper_%": (g.FM < g.P).mean() * 100, "FM_dearer_%": (g.FM > g.P).mean() * 100,
                                                           "Weeks": g.Survey_Date.nunique()}))
last4 = weeks[-4:]
chain_sum["Index_last4w"] = cc[cc.Survey_Date.isin(last4)].groupby("Chain").apply(lambda g: gmean(g.FM / g.P) * 100)
T["chain"] = chain_sum.sort_values("Index").reset_index()

# store level
sp = c.groupby(["Store", "Chain"]).apply(lambda g: pd.Series({"Index": gmean(g.Fresmart_Price_Kz / g.Price_Clean_Kz) * 100, "Pairs": len(g),
                                                              "FM_cheaper_%": (g.Fresmart_Price_Kz < g.Price_Clean_Kz).mean() * 100})).reset_index()
T["store"] = sp.sort_values("Index")

# latest position (last 4 surveys pooled, per article)
lp = aw[aw.Survey_Date.isin(last4)].groupby("Code").agg(FM=("FM", "median"), Mkt_Med=("Mkt_Med", "median"), Mkt_Min=("Mkt_Min", "median"),
                                                        Stores=("N_Stores", "median"))
lp["Gap_Med_%"] = (lp.FM / lp.Mkt_Med - 1) * 100
lp["Gap_Min_%"] = (lp.FM / lp.Mkt_Min - 1) * 100
lp = lp.join(art)
N["latest_articles"] = len(lp)
N["latest_cheaper"] = int((lp["Gap_Med_%"] < -2).sum())
N["latest_level"] = int((lp["Gap_Med_%"].abs() <= 2).sum())
N["latest_dearer"] = int((lp["Gap_Med_%"] > 2).sum())
N["latest_dearer10"] = int((lp["Gap_Med_%"] > 10).sum())
N["latest_gap_median"] = float(lp["Gap_Med_%"].median())
fig, ax = plt.subplots(figsize=(9.6, 3.0))
bins = np.arange(-40, 42, 4)
v = lp["Gap_Med_%"].clip(-40, 40)
ax.hist(v[v < -2], bins=bins, color=GREEN, label="Fresmart cheaper (< -2%)")
ax.hist(v[v.abs() <= 2], bins=bins, color=GREY, label="Level (±2%)")
ax.hist(v[v > 2], bins=bins, color=RED, label="Fresmart dearer (> +2%)")
ax.axvline(0, color="#333", lw=.8)
ax.set_xlabel("Fresmart price vs market median, % (last 4 surveys, clipped at ±40%)"); ax.set_ylabel("Articles")
ax.legend(fontsize=7.5, frameon=False)
ax.set_title("Where each KVI sits against the market today")
save(fig, "gap_hist")

mg = lp.groupby("MainGroup").agg(Articles=("FM", "size"), Gap=("Gap_Med_%", "median"), Gap_min=("Gap_Min_%", "median"),
                                 Revenue_USD=("Revenue_52w_USD", "sum")).sort_values("Gap")
T["maingroup"] = mg.reset_index()
fig, ax = plt.subplots(figsize=(9.6, 3.4))
cols = [GREEN if g < -2 else RED if g > 2 else GREY for g in mg.Gap]
ax.barh([f"{t.title()} ({n})" for t, n in zip(mg.index, mg.Articles)], mg.Gap, color=cols, height=.65)
for i, g in enumerate(mg.Gap):
    ax.text(g + (0.4 if g >= 0 else -0.4), i, f"{g:+.1f}%", va="center", ha="left" if g >= 0 else "right", fontsize=7.5)
ax.axvline(0, color="#333", lw=.8)
ax.set_xlabel("Median gap vs market median, % (articles in brackets)"); ax.tick_params(axis="y", labelsize=7.5)
ax.set_title("Price position by main group (last 4 surveys)")
save(fig, "gap_group")

# import vs local
il = lp.groupby("Import_Local")["Gap_Med_%"].agg(["size", "median"])
N["gap_import"], N["gap_local"] = float(il.loc["IMPORT", "median"]) if "IMPORT" in il.index else np.nan, float(il.loc["LOCAL", "median"]) if "LOCAL" in il.index else np.nan
N["n_import"], N["n_local"] = int(il.loc["IMPORT", "size"]) if "IMPORT" in il.index else 0, int(il.loc["LOCAL", "size"]) if "LOCAL" in il.index else 0

top_dear = lp[lp["Gap_Med_%"] > 2].assign(Rev=lambda x: x.Revenue_52w_USD.fillna(0)).sort_values("Gap_Med_%", ascending=False).head(15)
top_cheap = lp[lp["Gap_Med_%"] < -2].sort_values("Gap_Med_%").head(15)
T["top_dear"], T["top_cheap"] = top_dear.reset_index(), top_cheap.reset_index()
# dearer articles weighted by sales
N["dearer_rev_usd"] = float(lp[lp["Gap_Med_%"] > 2].Revenue_52w_USD.sum())
N["cheaper_rev_usd"] = float(lp[lp["Gap_Med_%"] < -2].Revenue_52w_USD.sum())

# ------------------------------------------------------------------ 4 who is cheapest
rows = []
for (code, sd), g in c.groupby(["Code", "Survey_Date"]):
    fmp = g.Fresmart_Price_Kz.iloc[0]
    pr = g.groupby("Store").Price_Clean_Kz.min()
    if pd.isna(fmp) or len(pr) < 2:
        continue
    allp = pd.concat([pr, pd.Series({"FRESMART": fmp})])
    mn = allp.min()
    win = allp[allp <= mn * 1.0001].index
    for s in win:
        rows.append({"Store": s, "w": 1 / len(win)})
    rank = (allp < fmp).sum() + 1
    rows.append({"Store": "_rank", "w": (rank - 1) / (len(allp) - 1)})
cw_ = pd.DataFrame(rows)
rk = cw_[cw_.Store == "_rank"].w
N["fm_rank_pct_mean"] = float(rk.mean() * 100)
win = cw_[cw_.Store != "_rank"].groupby("Store").w.sum()
win = win / win.sum() * 100
T["cheapest"] = win.sort_values(ascending=False).reset_index().rename(columns={"w": "Share_%"})
N["fm_cheapest_share"] = float(win.get("FRESMART", 0))
fig, axs = plt.subplots(1, 2, figsize=(9.6, 3.4), gridspec_kw={"width_ratios": [1.5, 1]})
ws = win.sort_values()
axs[0].barh([s.title() for s in ws.index], ws.values, color=[GREEN if s == "FRESMART" else NAVY for s in ws.index], height=.7)
for i, v in enumerate(ws.values):
    axs[0].text(v + .3, i, f"{v:.1f}%", va="center", fontsize=7)
axs[0].set_xlabel("Share of article-weeks where the store is the cheapest"); axs[0].tick_params(axis="y", labelsize=7)
axs[0].set_title("Who is the cheapest (Fresmart included)")
axs[1].hist(rk * 100, bins=np.arange(0, 105, 10), color=GREEN)
axs[1].set_xlabel("Fresmart's place: 0 = cheapest, 100 = dearest"); axs[1].set_ylabel("Article-weeks")
axs[1].set_title("Fresmart's place among the stores")
save(fig, "cheapest")

# ------------------------------------------------------------------ 5 price movement
def moves(df, key, price):
    df = df.sort_values("Survey_Date")
    df["prev"] = df.groupby(key)[price].shift()
    df["prev_d"] = df.groupby(key).Survey_Date.shift()
    df = df[df.prev.notna()]
    df["chg"] = df[price] / df.prev - 1
    return df

st = moves(c[["Code", "Store", "Chain", "Survey_Date", "Price_Clean_Kz"]].copy(), ["Code", "Store"], "Price_Clean_Kz")
st["moved"] = st.chg.abs() > .005
fmv = moves(d.drop_duplicates(["Code", "Survey_Date"])[["Code", "Survey_Date", "Fresmart_Price_Kz"]].dropna().assign(Store="FRESMART", Chain="FRESMART"),
            ["Code"], "Fresmart_Price_Kz")
fmv["moved"] = fmv.chg.abs() > .005
allmv = pd.concat([st.assign(P=st.Price_Clean_Kz), fmv.assign(P=fmv.Fresmart_Price_Kz)])
mv = allmv.groupby("Store").apply(lambda g: pd.Series({"Pairs": len(g), "Change_rate_%": g.moved.mean() * 100,
                                                       "Rises_%": (g.chg > .005).mean() * 100, "Cuts_%": (g.chg < -.005).mean() * 100,
                                                       "Avg_rise_%": g.chg[g.chg > .005].median() * 100, "Avg_cut_%": g.chg[g.chg < -.005].median() * 100}))
T["moves"] = mv.sort_values("Change_rate_%", ascending=False).reset_index()
N["fm_change_rate"] = float(mv.loc["FRESMART", "Change_rate_%"])
N["mkt_change_rate"] = float(st.moved.mean() * 100)
N["fm_avg_rise"], N["fm_avg_cut"] = float(mv.loc["FRESMART", "Avg_rise_%"]), float(mv.loc["FRESMART", "Avg_cut_%"])

# chain-linked price level (Jevons on matched pairs, week to week), per chain and Fresmart
def chain_index(df, by):
    out = {}
    for k, g in df.groupby(by):
        r = g.groupby("Survey_Date").chg.apply(lambda x: np.exp(np.log1p(x.clip(-.5, 1)).mean()) if len(x) >= 8 else np.nan)
        r = r.reindex(weeks[1:]).fillna(1)
        out[k] = pd.Series(np.r_[100, 100 * np.cumprod(r.values)], index=weeks)
    return pd.DataFrame(out)

lvl = chain_index(pd.concat([st, fmv]), "Chain")
mkt_lvl = chain_index(st.assign(All="MARKET"), "All")
T["level"] = lvl.join(mkt_lvl).iloc[[-1]].T.rename(columns=lambda x: "Level_last").reset_index()
N["mkt_inflation"] = float(mkt_lvl.MARKET.iloc[-1] - 100)
N["fm_inflation"] = float(lvl.FRESMART.iloc[-1] - 100)
fig, ax = plt.subplots(figsize=(9.6, 3.6))
for ch in lvl.columns:
    ax.plot([wlab[w] for w in weeks], lvl[ch], color=CHAIN_COL.get(ch, GREY), lw=2.6 if ch == "FRESMART" else 1.4,
            label=ch.title(), zorder=5 if ch == "FRESMART" else 2)
ax.plot([wlab[w] for w in weeks], mkt_lvl.MARKET, color="#222", ls="--", lw=1.4, label="All competitors")
ax.set_ylabel("Price level (30 Jun = 100)"); ax.tick_params(axis="x", rotation=60, labelsize=7)
ax.legend(fontsize=7, frameon=False, ncol=5, loc="upper left")
ax.set_title("Price inflation on the same KVIs: Fresmart vs each chain (week-to-week, same articles)")
save(fig, "inflation")

fig, ax = plt.subplots(figsize=(9.6, 3.0))
mvs = mv.sort_values("Change_rate_%")
ax.barh([s.title() for s in mvs.index], mvs.Rises_.values if False else mvs["Rises_%"], color=RED, height=.7, label="Rises")
ax.barh([s.title() for s in mvs.index], mvs["Cuts_%"], left=mvs["Rises_%"], color=GREEN, height=.7, label="Cuts")
ax.set_xlabel("% of article prices that changed from one survey to the next"); ax.tick_params(axis="y", labelsize=7)
ax.legend(fontsize=7.5, frameon=False, loc="lower right")
ax.set_title("How often each store changes its KVI prices")
save(fig, "change_rate")

# ------------------------------------------------------------------ 6 promotions and other brands
pr = d[d.Promo].copy()
reg = d[d.Price_Clean_Kz.notna()].groupby(["Code", "Store"]).Price_Clean_Kz.median()
pr["Depth_%"] = (pr.Price_Kz / pr.set_index(["Code", "Store"]).index.map(reg).values - 1) * 100
pc = pr.groupby("Store").agg(Promos=("Price_Kz", "size"), Articles=("Code", "nunique"), Depth=("Depth_%", "median"))
T["promo"] = pc.sort_values("Promos", ascending=False).reset_index()
T["promo_art"] = pr.groupby(["Code"]).agg(Article=("Article", "first"), Promos=("Price_Kz", "size"), Stores=("Store", "nunique"),
                                          Depth=("Depth_%", "median")).sort_values("Promos", ascending=False).head(10).reset_index()
N["promo_depth"] = float(pr["Depth_%"].median())
N["promo_share_kero_alimenta"] = float(pc.loc[pc.index.str.startswith(("KERO", "ALIMENTA")), "Promos"].sum() / pc.Promos.sum() * 100)

ob = d[~d.Promo & ~d.Outlier].groupby(["Code", "Survey_Date"]).agg(
    Same=("Price_Clean_Kz", "min"), Any=("Price_Category_Kz", "min"), Share_OB=("Other_Brand", "mean"), FM=("Fresmart_Price_Kz", "first")).reset_index()
obb = ob[ob.Same.notna() & (ob.Any < ob.Same)]
N["ob_saving"] = float(((obb.Any / obb.Same - 1) * 100).median())
obart = d.groupby("Code").Other_Brand.mean()
N["ob_articles_mostly"] = int((obart > .5).sum())
ob_list = d[d.Other_Brand].groupby("Code").agg(Article=("Article", "first"), Prices=("Price_Kz", "size"),
                                               Brands=("Marker", lambda x: ", ".join(x.str.title().value_counts().index[:4])))
ob_list["Share_%"] = obart.reindex(ob_list.index) * 100
cat_gap = ob.groupby("Code").apply(lambda g: (g.FM / g.Any - 1).median() * 100)
ob_list["FM_vs_cheapest_brand_%"] = cat_gap.reindex(ob_list.index)
T["ob"] = ob_list.sort_values("Prices", ascending=False).head(14).reset_index()

# ------------------------------------------------------------------ 7 Fresmart sales, margin and the gap
k = cw.copy()
k["GP_USD"] = k.GP_Net_KZ / FX                 # gross profit after IVA, as in the studio
k["Sales_USD"] = k.Net_Sales_KZ / FX           # sales after IVA
kw = k[k.Week >= "2026-06-29"].groupby("Week").agg(Units=("Units", "sum"), Sales_USD=("Sales_USD", "sum"), GP_USD=("GP_USD", "sum"))
kw["Margin_%"] = kw.GP_USD / kw.Sales_USD * 100
T["sales_week"] = kw.reset_index()
N["kvi_sales_usd_period"] = float(kw.Sales_USD.sum())
N["kvi_gp_usd_period"] = float(kw.GP_USD.sum())
N["kvi_margin_period"] = float(kw.GP_USD.sum() / kw.Sales_USD.sum() * 100)
N["kvi_weeks_sales"] = len(kw)
first8, last8 = kw.iloc[:4], kw.iloc[-4:]
N["margin_first4"], N["margin_last4"] = float(first8.GP_USD.sum() / first8.Sales_USD.sum() * 100), float(last8.GP_USD.sum() / last8.Sales_USD.sum() * 100)
N["sales_first4"], N["sales_last4"] = float(first8.Sales_USD.mean()), float(last8.Sales_USD.mean())

fig, ax = plt.subplots(figsize=(9.6, 3.2))
xl = [w.strftime("%d %b") for w in kw.index]
ax.bar(xl, kw.Sales_USD / 1000, color=GREEN, width=.65, label="Sales, USD K")
ax.bar(xl, kw.GP_USD / 1000, color=NAVY, width=.45, label="Gross profit, USD K")
ax2 = ax.twinx()
ax2.plot(xl, kw["Margin_%"], color=ORANGE, marker="o", ms=3, lw=1.8, label="Margin %")
ax2.set_ylabel("Margin %", color=ORANGE); ax2.grid(False); ax2.spines["right"].set_visible(True)
ax2.set_ylim(0, max(kw["Margin_%"].max() * 1.3, 10))
ax.set_ylabel("USD thousand"); ax.tick_params(axis="x", rotation=60, labelsize=7)
h1, l1 = ax.get_legend_handles_labels(); h2, l2 = ax2.get_legend_handles_labels()
ax.legend(h1 + h2, l1 + l2, fontsize=7.5, frameon=False, ncol=3, loc="upper left")
ax.set_title("Fresmart sales and gross profit after IVA on the surveyed KVIs, per week (all stores)")
save(fig, "sales_week")

# within-article: does a bigger gap go with fewer units? (article and week fixed effects)
r = aw[aw.Units > 0].copy()
r["lnU"] = np.log(r.Units)
r["lnGap"] = np.log(r.FM / r.Mkt_Med)
r["lnFM"] = np.log(r.FM)
r = r[r.groupby("Code").Code.transform("size") >= 8]
def twfe(y, x, a, t):
    df = pd.DataFrame({"y": y, "x": x, "a": a, "t": t})
    for _ in range(20):
        for g in ("a", "t"):
            df["y"] -= df.groupby(g).y.transform("mean")
            df["x"] -= df.groupby(g).x.transform("mean")
    b = (df.x * df.y).sum() / (df.x ** 2).sum()
    e = df.y - b * df.x
    # cluster by article
    s = df.assign(u=df.x * e).groupby(a.values).u.sum()
    se = np.sqrt((s ** 2).sum()) / (df.x ** 2).sum()
    return float(b), float(se), int(len(df))
b, se, n = twfe(r.lnU.values, r.lnGap.values, r.Code, r.Survey_Date)
N["gap_elast"], N["gap_elast_se"], N["gap_elast_n"], N["gap_elast_arts"] = b, se, n, int(r.Code.nunique())
# own-price within article (Fresmart price only)
b2, se2, _ = twfe(r.lnU.values, r.lnFM.values, r.Code, r.Survey_Date)
N["own_elast"], N["own_elast_se"] = b2, se2
# binned: units index vs gap bucket (within article)
r["U_idx"] = r.Units / r.groupby("Code").Units.transform("mean") * 100
r["Gap_b"] = pd.cut(r["Gap_Med_%"], [-100, -10, -5, -2, 2, 5, 10, 100], labels=["< -10%", "-10 to -5", "-5 to -2", "±2%", "2 to 5", "5 to 10", "> +10%"])
r["Gap_dev"] = r["Gap_Med_%"] - r.groupby("Code")["Gap_Med_%"].transform("mean")
r["Dev_b"] = pd.cut(r.Gap_dev, [-100, -6, -3, -1, 1, 3, 6, 100], labels=["< -6", "-6 to -3", "-3 to -1", "±1", "1 to 3", "3 to 6", "> +6"])
bb = r.groupby("Dev_b", observed=False).agg(U=("U_idx", "mean"), n=("U_idx", "size"))
T["gap_bins"] = bb.reset_index()
fig, axs = plt.subplots(1, 2, figsize=(9.6, 3.2))
axs[0].bar(bb.index.astype(str), bb.U, color=[GREEN if i < 3 else GREY if i == 3 else RED for i in range(len(bb))], width=.65)
axs[0].axhline(100, color="#333", lw=.8)
for i, (u, nn) in enumerate(zip(bb.U, bb.n)):
    axs[0].text(i, u + 1, f"{u:.0f}\n(n={nn})", ha="center", fontsize=6.5)
axs[0].set_ylim(0, max(bb.U.max() * 1.2, 120))
axs[0].set_xlabel("Gap vs market, points away from the article's usual gap"); axs[0].set_ylabel("Units (article's average = 100)")
axs[0].set_title("Units when Fresmart is cheaper / dearer than usual")
axs[0].tick_params(axis="x", labelsize=7)
sc_ = lp.dropna(subset=["Revenue_52w_USD"])
axs[1].scatter(sc_["Gap_Med_%"].clip(-40, 40), sc_.Revenue_52w_USD / 1000, s=14, color=[RED if g > 2 else GREEN if g < -2 else GREY for g in sc_["Gap_Med_%"]], alpha=.8)
axs[1].axvline(0, color="#333", lw=.8); axs[1].set_yscale("log")
axs[1].set_xlabel("Gap vs market median, % (last 4 surveys)"); axs[1].set_ylabel("Sales 52 weeks, USD K (log)")
axs[1].set_title("Gap vs how much each KVI sells")
save(fig, "gap_units")

# margin vs gap per article
lm = lp.join(k[k.Week >= pd.Timestamp(weeks[-4]) - pd.Timedelta(days=7)].groupby("Code").apply(lambda g: g.GP_Net_KZ.sum() / g.Net_Sales_KZ.sum() * 100 if g.Net_Sales_KZ.sum() > 0 else np.nan).rename("Margin_last_%"))
N["corr_gap_margin"] = float(lm[["Gap_Med_%", "Margin_last_%"]].dropna().corr().iloc[0, 1])
THIN = 5.0                                     # margin after IVA below 5% = thin
lm["Zone"] = np.select([(lm["Gap_Med_%"] > 2) & (lm["Margin_last_%"] < THIN), (lm["Gap_Med_%"] < -2) & (lm["Margin_last_%"] < THIN),
                        (lm["Gap_Med_%"] < -2) & (lm["Margin_last_%"] >= THIN), (lm["Gap_Med_%"] > 2) & (lm["Margin_last_%"] >= THIN)],
                       ["Dearer, thin margin", "Cheaper, thin margin", "Cheaper, healthy margin", "Dearer, healthy margin"], "Level with market")
T["zones"] = lm.Zone.value_counts().reset_index()
T["zone_list"] = lm[lm.Zone.isin(["Cheaper, healthy margin", "Dearer, thin margin"])].reset_index()[
    ["Code", "Article", "Zone", "Gap_Med_%", "Margin_last_%", "Revenue_52w_USD"]].sort_values(["Zone", "Revenue_52w_USD"], ascending=[True, False])
hr = lm[(lm["Gap_Min_%"] < -5)].copy()
N["below_min5"], N["below_min5_rev"] = int(len(hr)), float(hr.Revenue_52w_USD.sum())
N["below_min5_healthy"] = int((hr["Margin_last_%"] >= THIN).sum())
T["headroom"] = hr.reset_index()[["Code", "Article", "MainGroup", "FM", "Mkt_Min", "Mkt_Med", "Gap_Min_%", "Gap_Med_%", "Margin_last_%",
                                  "Revenue_52w_USD"]].sort_values("Revenue_52w_USD", ascending=False)
fig, ax = plt.subplots(figsize=(9.6, 3.8))
zc = {"Dearer, thin margin": RED, "Cheaper, thin margin": ORANGE, "Cheaper, healthy margin": GREEN, "Dearer, healthy margin": PURPLE, "Level with market": GREY}
for z, g in lm.dropna(subset=["Margin_last_%"]).groupby("Zone"):
    ax.scatter(g["Gap_Med_%"].clip(-40, 40), g["Margin_last_%"].clip(-30, 60), s=10 + np.sqrt(g.Revenue_52w_USD.fillna(0)) / 6, color=zc[z], alpha=.75, label=f"{z} ({len(g)})")
ax.axvline(0, color="#333", lw=.8); ax.axhline(THIN, color="#333", lw=.6, ls=":")
ax.set_xlabel("Gap vs market median, % (last 4 surveys)"); ax.set_ylabel("Fresmart margin after IVA %, last 4 weeks")
ax.legend(fontsize=7, frameon=True, framealpha=.9, edgecolor="none", loc="lower right", ncol=1)
ax.set_title("Price gap against margin: where there is room to move (bubble = 52-week sales)")
save(fig, "gap_margin")

# ------------------------------------------------------------------ 8 who moves first
mk = aw.sort_values("Survey_Date").copy()
mk["fm_chg"] = mk.groupby("Code").FM.pct_change()
mk["mk_chg"] = mk.groupby("Code").Mkt_Med.pct_change()
mk["mk_next"] = mk.groupby("Code").mk_chg.shift(-1)
mk["fm_next"] = mk.groupby("Code").fm_chg.shift(-1)
TH = .02
def p(a, b):
    return float((a & b).sum() / max(a.sum(), 1) * 100)
fu, fd = mk.fm_chg > TH, mk.fm_chg < -TH
mu, mdn = mk.mk_chg > TH, mk.mk_chg < -TH
N["lead_fm_up"] = int(fu.sum()); N["lead_fm_down"] = int(fd.sum())
N["mk_up_after_fm_up"] = p(fu, mk.mk_next > TH); N["mk_up_base"] = float((mk.mk_next > TH).mean() * 100)
N["fm_up_after_mk_up"] = p(mu, mk.fm_next > TH); N["fm_up_base"] = float((mk.fm_next > TH).mean() * 100)
N["fm_down_after_mk_down"] = p(mdn, mk.fm_next < -TH); N["fm_down_base"] = float((mk.fm_next < -TH).mean() * 100)
N["mk_down_after_fm_down"] = p(fd, mk.mk_next < -TH); N["mk_down_base"] = float((mk.mk_next < -TH).mean() * 100)
N["same_week_up"] = p(fu, mu)
N["mk_moves_up"], N["mk_moves_down"] = int(mu.sum()), int(mdn.sum())

# ------------------------------------------------------------------ 9 volatility per article (market spread)
sp_ = aw.assign(Spread=(aw.Mkt_Max / aw.Mkt_Min - 1) * 100).groupby("Code").Spread.median()
N["spread_median"] = float(sp_.median())
T["spread"] = sp_.sort_values(ascending=False).head(10).rename("Spread_%").to_frame().join(art.Article).reset_index()

# issues
iss = pd.read_excel(ROOT / "analysis" / "competitors" / "kvi_competitor_prices.xlsx", sheet_name="Issues")
T["issues"] = iss.Issue.value_counts().reset_index()
T["inactive"] = art[art.Active.ne("ACTIVE")].reset_index()[["Code", "Article", "Active", "Weeks"]]
T["art_weeks"] = art_all.reset_index()

json.dump(N, open(OUT / "numbers.json", "w"), indent=1, default=float)
pd.to_pickle(T, OUT / "tables.pkl")
with pd.ExcelWriter(OUT / "kvi_eda_tables.xlsx") as xw:
    for k_, v in T.items():
        v.to_excel(xw, sheet_name=k_[:31], index=False)
for k_, v in N.items():
    print(f"{k_:28s} {v:,.2f}" if isinstance(v, float) else f"{k_:28s} {v}")
