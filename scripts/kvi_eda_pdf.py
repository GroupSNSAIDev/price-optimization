"""KVI competitor EDA, step 2: the PDF (report/Fresmart_KVI_Competitor_EDA.pdf). Run kvi_eda_compute.py first."""
import json
from pathlib import Path

import pandas as pd
from PIL import Image
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (BaseDocTemplate, Frame, Image as RLImage, KeepTogether, NextPageTemplate, PageBreak, PageTemplate,
                                Paragraph, Spacer, Table, TableStyle, CondPageBreak)

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "report" / "kvi_eda"
CH = SRC / "charts"
OUTF = ROOT / "report" / "Fresmart_KVI_Competitor_EDA.pdf"
N = json.load(open(SRC / "numbers.json"))
T = pd.read_pickle(SRC / "tables.pkl")

F = "C:/Windows/Fonts/"
for name, file in [("Body", "segoeui.ttf"), ("Body-Bold", "segoeuib.ttf"), ("Body-Italic", "segoeuii.ttf"), ("Head", "georgiab.ttf"), ("Head-Reg", "georgia.ttf")]:
    pdfmetrics.registerFont(TTFont(name, F + file))
pdfmetrics.registerFontFamily("Body", normal="Body", bold="Body-Bold", italic="Body-Italic", boldItalic="Body-Bold")

INK, INK2, MUTED, RULE = colors.HexColor("#181917"), colors.HexColor("#4d5751"), colors.HexColor("#7f8781"), colors.HexColor("#dfe3de")
ACC, SOFT = colors.HexColor("#3F7A1C"), colors.HexColor("#EEF5E8")
W, H = A4
M = 18 * mm
CW = W - 2 * M
ST = {
    "h1": ParagraphStyle("h1", fontName="Head", fontSize=19, leading=24, textColor=INK, spaceBefore=4, spaceAfter=8),
    "h2": ParagraphStyle("h2", fontName="Body-Bold", fontSize=11.5, leading=15, textColor=INK, spaceBefore=10, spaceAfter=4),
    "body": ParagraphStyle("body", fontName="Body", fontSize=9.4, leading=13.6, textColor=INK, spaceAfter=6),
    "bullet": ParagraphStyle("bullet", fontName="Body", fontSize=9.4, leading=13.4, textColor=INK, leftIndent=12, bulletIndent=2, spaceAfter=3),
    "cap": ParagraphStyle("cap", fontName="Body", fontSize=8, leading=10.5, textColor=INK2, spaceBefore=2, spaceAfter=10),
    "kicker": ParagraphStyle("kicker", fontName="Body-Bold", fontSize=8, leading=10, textColor=ACC, spaceAfter=2),
    "cell": ParagraphStyle("cell", fontName="Body", fontSize=7.6, leading=9.6, textColor=INK),
    "cellb": ParagraphStyle("cellb", fontName="Body-Bold", fontSize=7.6, leading=9.6, textColor=INK2),
    "box": ParagraphStyle("box", fontName="Body", fontSize=9.2, leading=13.4, textColor=INK),
    "num": ParagraphStyle("num", fontName="Head", fontSize=17, leading=20, textColor=ACC),
    "numl": ParagraphStyle("numl", fontName="Body", fontSize=7.8, leading=10, textColor=INK2),
}
story = []
P = lambda t, s="body": story.append(Paragraph(t, ST[s]))
SEC = [0]


def h1(t, kicker=None):
    SEC[0] += 1
    story.append(PageBreak())
    story.append(Paragraph(f"Section {SEC[0]}" if kicker is None else kicker, ST["kicker"]))
    story.append(Paragraph(t, ST["h1"]))


def h2(t):
    story.append(CondPageBreak(40 * mm))
    P(t, "h2")


def bullets(items):
    for t in items:
        story.append(Paragraph(t, ST["bullet"], bulletText="•"))


def fig(name, caption, width=1.0):
    path = CH / f"{name}.png"
    w, h = Image.open(path).size
    iw = CW * width
    img = RLImage(str(path), width=iw, height=iw * h / w)
    img.hAlign = "LEFT"
    story.append(KeepTogether([img, Paragraph(caption, ST["cap"])]))


def table(head, rows, widths, num_cols=(), font=7.6):
    data = [[Paragraph(h, ST["cellb"]) for h in head]] + [[Paragraph(str(c), ST["cell"]) for c in r] for r in rows]
    t = Table(data, colWidths=[CW * w for w in widths], repeatRows=1)
    style = [("LINEBELOW", (0, 0), (-1, 0), .8, INK2), ("LINEBELOW", (0, 1), (-1, -1), .3, RULE), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
             ("TOPPADDING", (0, 0), (-1, -1), 2.3), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.3), ("LEFTPADDING", (0, 0), (-1, -1), 4),
             ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F1F2EE"))]
    for c in num_cols:
        style.append(("ALIGN", (c, 0), (c, -1), "RIGHT"))
    t.setStyle(TableStyle(style))
    story.append(t)
    story.append(Spacer(1, 8))


def box(text):
    t = Table([[Paragraph(text, ST["box"])]], colWidths=[CW])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), SOFT), ("LEFTPADDING", (0, 0), (-1, -1), 10), ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                           ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8), ("LINEBEFORE", (0, 0), (0, -1), 2.5, ACC)]))
    story.append(KeepTogether([t, Spacer(1, 8)]))


def kpis(items):
    cells = [[Paragraph(v, ST["num"]) for v, _ in items], [Paragraph(l, ST["numl"]) for _, l in items]]
    t = Table(cells, colWidths=[CW / len(items)] * len(items))
    t.setStyle(TableStyle([("LINEABOVE", (0, 0), (-1, 0), 1.2, ACC), ("TOPPADDING", (0, 0), (-1, -1), 4), ("LEFTPADDING", (0, 0), (-1, -1), 2),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(t)
    story.append(Spacer(1, 10))


tt = lambda s: str(s).title().replace("Fnv", "FNV").replace("Kg", "kg")
kz = lambda v: "–" if pd.isna(v) else f"{v:,.0f}"
pc = lambda v, d=1: "–" if pd.isna(v) else f"{v:+.{d}f}%"
p0 = lambda v, d=0: "–" if pd.isna(v) else f"{v:.{d}f}%"
usd = lambda v: "–" if pd.isna(v) else (f"${v / 1e6:,.2f}M" if abs(v) >= 1e6 else f"${v / 1e3:,.0f}K")


def short(s, n=44):
    s = str(s)
    return s if len(s) <= n else s[:n - 1] + "…"


# ------------------------------------------------------------------ page templates
def cover(c, d):
    c.saveState()
    c.setFillColor(colors.HexColor("#1F3A12"))
    c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setFillColor(colors.HexColor("#8CC63F"))
    c.rect(M, H - 62 * mm, 28 * mm, 1.6 * mm, stroke=0, fill=1)
    c.setFillColor(colors.HexColor("#C9E3A8"))
    c.setFont("Body-Bold", 10)
    c.drawString(M, H - 55 * mm, "FRESMART · ANGOLA · PRICE OPTIMIZATION")
    c.setFillColor(colors.white)
    c.setFont("Head", 32)
    c.drawString(M, H - 84 * mm, "KVI Prices: Fresmart")
    c.drawString(M, H - 98 * mm, "vs the Market")
    c.setFont("Head-Reg", 14)
    c.setFillColor(colors.HexColor("#DCEBC8"))
    c.drawString(M, H - 112 * mm, "Exploratory data analysis of the weekly KVI shopping reports")
    c.setFont("Body", 10.5)
    y = H - 140 * mm
    for k, v in [("Period", f"{N['first']} – {N['last']} ({N['weeks']} weekly surveys)"),
                 ("Articles", f"{N['articles']} KVI articles ({N['active']} ACTIVE) · {N['kvi_rev_share']:.0f}% of Fresmart's sales"),
                 ("Competitors", f"{N['stores']} stores in {N['chains']} chains, Luanda"),
                 ("Prices", f"{N['prices']:,} competitor prices · {N['clean']:,} like-for-like"),
                 ("Our data", "Fresmart shelf price in each report + weekly POS sales, cost and margin")]:
        c.setFillColor(colors.HexColor("#C9E3A8"))
        c.drawString(M, y, k.upper())
        c.setFillColor(colors.white)
        c.drawString(M + 38 * mm, y, v)
        y -= 7.5 * mm
    c.setFont("Body", 9)
    c.setFillColor(colors.HexColor("#C9E3A8"))
    c.drawString(M, 22 * mm, "Prepared 4 December 2026 · Newaco / Fresmart pricing analytics · money in USD at 1,050 Kz, shelf prices in Kz")
    c.restoreState()


def page(c, d):
    c.saveState()
    c.setFont("Body", 7.5)
    c.setFillColor(MUTED)
    c.drawString(M, 10 * mm, "Fresmart · KVI prices vs the market · EDA · Dec 2026")
    c.drawRightString(W - M, 10 * mm, f"{d.page}")
    c.setStrokeColor(RULE)
    c.line(M, 13.5 * mm, W - M, 13.5 * mm)
    c.restoreState()


doc = BaseDocTemplate(str(OUTF), pagesize=A4, leftMargin=M, rightMargin=M, topMargin=16 * mm, bottomMargin=18 * mm,
                      title="Fresmart KVI prices vs the market - EDA", author="Newaco pricing analytics", subject="KVI competitor price EDA, Jun-Nov 2026")
frame = Frame(M, 18 * mm, CW, H - 34 * mm, id="f", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
doc.addPageTemplates([PageTemplate("cover", [Frame(0, 0, W, H)], onPage=cover), PageTemplate("body", [frame], onPage=page)])
story += [NextPageTemplate("body"), PageBreak()]

ch = T["chain"].set_index("Chain")
cheapest_comp = T["cheapest"][T["cheapest"].Store != "FRESMART"].iloc[0]

# ------------------------------------------------------------------ summary
story.append(Paragraph("Summary", ST["kicker"]))
story.append(Paragraph("What the 20 weeks of KVI surveys show", ST["h1"]))
kpis([(f"{N['index_med_mean']:.0f}", "Fresmart price index vs the market median (market = 100)"),
      (p0(N["cheaper_mean"]), "of article-weeks Fresmart is below the market median"),
      (p0(N["fm_cheapest_share"]), "of article-weeks Fresmart is the cheapest store of all"),
      (f"{N['index_min_mean']:.0f}", "index vs the cheapest competitor: Fresmart is about level with it")])
box(f"<b>In one line:</b> on its KVIs Fresmart is clearly the price leader in Luanda: about <b>{100 - N['index_med_mean']:.0f}% below the "
    f"market median</b> and level with the cheapest competitor. The gap has widened since June because competitors raised prices faster "
    f"(+{N['mkt_inflation']:.1f}% vs Fresmart +{N['fm_inflation']:.1f}% on the same articles). On <b>{N['below_min5']} articles</b> Fresmart is "
    f"more than 5% below even the cheapest store, {N['below_min5_healthy']} of them with a healthy margin: that is price given away without "
    f"a competitive reason. Sales do react to the gap (units −{abs(N['gap_elast']) * 10:.0f}% for every 10% Fresmart moves above its usual "
    f"position), so moves should be small and targeted.")
P("Key findings", "h2")
bullets([
    f"<b>Price position.</b> Fresmart's KVI basket is {100 - N['index_med_mean']:.0f}% below the market median on average "
    f"({100 - N['index_wtd_mean']:.0f}% when weighted by Fresmart's sales) and moved from {N['index_med_first']:.0f} in June to "
    f"{N['index_med_last']:.0f} in mid-November. Fresmart is dearer than every competitor surveyed in only {N['dearest_mean']:.1f}% of article-weeks.",
    f"<b>By chain.</b> Maxi is the dearest ({100 - ch.loc['MAXI', 'Index']:.0f}% above Fresmart), then Alimenta Angola, Shoprite and Kero "
    f"(12–14%), Africana ({100 - ch.loc['AFRICANA', 'Index']:.0f}%). Arreiou, Angomart and Nossa Casa price within 1–3% of Fresmart: "
    f"they are the real price competitors on KVIs.",
    f"<b>Who is cheapest.</b> Fresmart is the cheapest store in {N['fm_cheapest_share']:.0f}% of article-weeks; the next is "
    f"{tt(cheapest_comp.Store)} with only {cheapest_comp['Share_%']:.0f}%. Fresmart's average place is in the cheapest "
    f"{N['fm_rank_pct_mean']:.0f}% of stores.",
    f"<b>By category.</b> The biggest gaps are in fresh and frozen produce (FNV {T['maingroup'].set_index('MainGroup').loc['FNV', 'Gap']:+.0f}%), "
    f"cattle and charcuterie (−35%) and dry commodities ({T['maingroup'].set_index('MainGroup').loc['DRY-COMMODITY', 'Gap']:+.0f}%). Beverages, "
    f"personal care and baby food sit closest to the market (−3% to −9%). Imported articles are {abs(N['gap_import']):.0f}% below the median, "
    f"local ones {abs(N['gap_local']):.0f}%.",
    f"<b>Inflation.</b> Over the 20 weeks competitors raised the same KVIs by {N['mkt_inflation']:.1f}% (Africana +"
    f"{T['level'].set_index('index').loc['AFRICANA', 'Level_last'] - 100:.1f}%, Shoprite +{T['level'].set_index('index').loc['SHOPRITE', 'Level_last'] - 100:.1f}%); "
    f"Fresmart +{N['fm_inflation']:.1f}%. Fresmart changes KVI prices more often than any chain ({N['fm_change_rate']:.0f}% of article prices change "
    f"from one survey to the next, market {N['mkt_change_rate']:.0f}%).",
    f"<b>Who follows whom.</b> After Fresmart raises a KVI by 2%+, the market median rises in the next survey {N['mk_up_after_fm_up']:.0f}% of the time "
    f"(vs {N['mk_up_base']:.0f}% normally): competitors follow Fresmart's rises a little. Fresmart does not follow market rises "
    f"({N['fm_up_after_mk_up']:.0f}% vs {N['fm_up_base']:.0f}%).",
    f"<b>Promotions</b> are rare in the surveys ({N['promo']} of {N['prices']:,} prices) and {N['promo_share_kero_alimenta']:.0f}% are at Kero and "
    f"Alimenta Angola. <b>Other brands:</b> for {N['ob_articles_mostly']} commodity KVIs (flour, fuba, rice, chicken, mayonnaise…) the surveyors "
    f"mostly record the store's cheapest other brand; that brand is a median {abs(N['ob_saving']):.0f}% cheaper than the same article.",
    f"<b>Fresmart results.</b> The surveyed KVIs sold {usd(N['kvi_sales_usd_period'])} after IVA in the {N['kvi_weeks_sales']} weeks with "
    f"{usd(N['kvi_gp_usd_period'])} gross profit ({N['kvi_margin_period']:.1f}% margin after IVA). Margin slipped from {N['margin_first4']:.1f}% "
    f"(first 4 weeks) to {N['margin_last4']:.1f}% (last 4) while weekly sales grew from {usd(N['sales_first4'])} to {usd(N['sales_last4'])}.",
    f"<b>Data quality.</b> The reports are usable but need cleaning: store names spelled differently, day/month swapped dates, "
    f"{N['outlier']} price outliers (mostly a different pack size), {N['articles'] - N['active']} articles not ACTIVE, Arreiou dropped from "
    f"November and Angomart / Nossa Casa only from October.",
])

# ------------------------------------------------------------------ 1 data
h1("The data: 20 weekly shopping reports")
P(f"Every week the Newaco team surveys the shelf price of Fresmart's KVI articles in competitor stores across Luanda and records it in a "
  f"'Controlo Shopping Diário' workbook. {N['files']} workbooks were received, from {N['first']} to {N['last']} (no survey for the week of "
  f"13 October). They were stacked into one table with one row per article, store and week.")
kpis([(str(N["weeks"]), "survey weeks"), (str(N["articles"]), "KVI articles"), (str(N["stores"]), "competitor stores"),
      (f"{N['prices']:,}", "competitor prices"), (usd(N["kvi_rev_usd"]), "Fresmart 52-week sales of these KVIs")])
fig("coverage", "Figure 1. Number of prices recorded per store and week. Arreiou (4 stores) stops after 27 October; Angomart São Paulo joins "
                "on 6 October and Nossa Casa Mundo Verde on 20 October. The list grew from about 75 to 95 articles in Q4.")
fig("survey_size", "Figure 2. Articles in the report and competitor stores surveyed, per week.")
aw_ = T["art_weeks"]
P(f"Not every article is in every week: {N['articles_all_weeks']} articles appear in all 20 surveys, {N['articles_le5_weeks']} in five or fewer "
  f"(articles added in Q4 or dropped from the list). The KVI list covers {N['kvi_rev_share']:.0f}% of Fresmart's sales, so the surveyed articles are "
  f"central to the shopper's price image.")
h2("What each price row holds")
table(["Field", "Meaning"], [
    ["Fresmart price", "Fresmart's shelf price on the survey day (column FM-CUCA / FRESMART CUCA Price), per the same pack as the competitor price"],
    ["Competitor price", "One column per store, in Kz, per the same pack"],
    ["Marker ('M' column)", "PROMO / PROMOCAO = on promotion; a brand name = the store's cheapest like product of another brand; EMB / KG = worked out from a pack or per kg"],
    ["Lowest price / store", "The report's own lowest competitor price and where (kept for checking)"],
    ["Fresmart POS", "Added from Fresmart's own sales data: units, sales, cost and margin after IVA in the survey's week, all stores"],
], [.22, .78])

# ------------------------------------------------------------------ 2 quality
h1("Data quality and cleaning")
P("The workbooks are filled by hand each week from a template, so the same things drift between files. What was fixed and how:")
table(["Problem found", "How many", "What was done"], [
    ["Same store spelled differently (AFRICANA DISCUNT / DISCOUNT, MAXI MAINGA / MAIANGA, KERO-NOVAVIDA / NOVA VIDA…)", "9 names", "Unified to one name per store; chain added"],
    ["Date row copied from an old week or day/month swapped by Excel (e.g. 04.08 read as 8 April)", f"{T['issues'].set_index('Issue')['count'].iloc[0]} store-weeks", "Survey date taken from the file name; file 'KVI 7.11' is 17 Nov (its sheet date)"],
    ["Store columns with #REF! (deleted Arreiou columns in November)", "3 columns", "Dropped"],
    ["Fresmart's own store (FRESMART CUCA) inside the competitor columns", "Q4 files", "Kept apart, not counted as a competitor"],
    ["Price on promotion", f"{N['promo']}", "Flagged; left out of the like-for-like price"],
    ["Cheapest other brand recorded instead of the article", f"{N['other_brand']:,}", "Flagged; kept only in the 'category' price"],
    ["Price worked out from a pack or per kg (EMB / KG)", f"{N['pack']}", "Kept, flagged"],
    ["Price below 1/3 or above 3× Fresmart's (a different pack size)", f"{N['outlier']}", "Flagged; left out"],
    ["Article not ACTIVE in the article master", f"{N['articles'] - N['active']} articles", "Kept and flagged (see the table below)"],
    ["Same code with two names (101071 Pescada Oceano / Sanodia; 112811 Deli-Go yoghurt)", "2 codes", "Latest name used"],
], [.52, .14, .34], num_cols=(1,))
fig("quality", f"Figure 3. Each store's prices by type. {N['clean']:,} of {N['prices']:,} prices ({N['clean'] / N['prices'] * 100:.0f}%) are like-for-like "
               "regular prices and are used for the price comparisons. Arreiou records another brand for about 40% of its prices.")
h2("Articles in the KVI list that are not ACTIVE")
iv = T["inactive"]
table(["Code", "Article", "Status", "Weeks surveyed"], [[r.Code, tt(r.Article), r.Active, r.Weeks] for r in iv.itertuples()], [.1, .58, .18, .14], num_cols=(3,))
h2("Check: report price vs Fresmart's till price")
P(f"The Fresmart price in the report was compared with the average price paid at Fresmart's tills in the same week ({N['pos_match']:,} article-weeks). "
  f"The median report price is {(N['pos_median_ratio'] - 1) * 100:.0f}% above the till average and only {N['pos_within5']:.0f}% are within ±5%. "
  f"Most of the difference is the unit: the report quotes a pack (a 5 kg bag, a box of 14 tins) while the till sells a unit or a kilo, and till "
  f"averages include markdowns. The comparisons in this report always use the report's own Fresmart price, which is on the same pack and day as the "
  f"competitor price. Articles with the largest unit differences:")
po = T["pos_off"].head(8)
table(["Code", "Article", "Weeks", "Report price, Kz", "Till price, Kz", "Ratio"],
      [[r.Code, tt(short(r.Article, 46)), r.Weeks, kz(r.Report_Kz), kz(r.POS_Kz), f"{r.Ratio:.2f}"] for r in po.itertuples()],
      [.1, .46, .08, .13, .13, .1], num_cols=(2, 3, 4, 5))

# ------------------------------------------------------------------ 3 position
h1("Fresmart's price position")
P("<b>Price index</b> = Fresmart's price ÷ the competitor price on the same article and day, averaged across articles (geometric mean) and × 100. "
  "Below 100 = Fresmart is cheaper. Only like-for-like regular prices are used, and only article-weeks with at least two competitor prices.")
fig("index_week", f"Figure 4. Fresmart's KVI price index per survey. Against the market median Fresmart sits at {N['index_med_mean']:.0f} "
                  f"({N['index_wtd_mean']:.0f} weighted by its own sales); against the cheapest store it is about level ({N['index_min_mean']:.0f}). "
                  f"The gap to the median widened in Q4, mainly because competitors raised prices.")
fig("index_chain", "Figure 5. Fresmart against each chain on the articles both sell. Maxi is consistently about 20% dearer; Arreiou, Angomart and "
                   "Nossa Casa are within a few % of Fresmart.")
cs = T["chain"].rename(columns={"Index": "FMI"})
table(["Chain", "Fresmart index", "Last 4 surveys", "Fresmart cheaper", "Fresmart dearer", "Articles compared", "Weeks"],
      [[tt(r.Chain), f"{r.FMI:.1f}", f"{r.Index_last4w:.1f}", p0(r._5), p0(r._6), int(r.Articles), int(r.Weeks)] for r in cs.itertuples()],
      [.22, .13, .13, .14, .13, .14, .11], num_cols=(1, 2, 3, 4, 5, 6))
P("Store by store the picture is the same within each chain: the two Maxi stores are both at 81, the two Shoprite stores at 87–88, the four Arreiou "
  "stores at 98.5–99. Chains price their stores alike, so one surveyed store per chain would give nearly the same answer.")

h2("Position by article and category")
fig("gap_hist", f"Figure 6. Each KVI's gap to the market median over the last 4 surveys ({N['latest_articles']} articles with 2+ competitor prices). "
                f"{N['latest_cheaper']} are more than 2% cheaper, {N['latest_level']} level and {N['latest_dearer']} dearer. Median gap "
                f"{N['latest_gap_median']:+.0f}%.")
fig("gap_group", "Figure 7. Median gap by main group. Fresh and frozen produce, meat and dry commodities are priced furthest below the market.")
mg = T["maingroup"]
table(["Main group", "Articles", "Gap vs median", "Gap vs cheapest", "52-week sales"],
      [[tt(r.MainGroup), r.Articles, pc(r.Gap), pc(r.Gap_min), usd(r.Revenue_USD)] for r in mg.itertuples()],
      [.34, .12, .18, .18, .18], num_cols=(1, 2, 3, 4))
td = T["top_dear"]
if len(td):
    P(f"<b>Dearer than the market:</b> only {len(td)} article, {', '.join(tt(a) for a in td.Article)} "
      f"({pc(td['Gap_Med_%'].iloc[0])} vs the median), and almost all its competitor prices are other brands, so the like-for-like comparison rests on "
      f"few prices.")

# ------------------------------------------------------------------ 4 cheapest
h1("Who is the cheapest store")
P("For each article and survey, all stores' like-for-like prices plus Fresmart's were ranked. When stores tie for the lowest price the win is shared.")
fig("cheapest", f"Figure 8. Left: share of article-weeks in which each store is the cheapest. Fresmart wins {N['fm_cheapest_share']:.0f}%; no "
                f"competitor wins more than {cheapest_comp['Share_%']:.0f}%. Right: Fresmart's place among all the stores (0 = cheapest).")
P(f"Fresmart is the cheapest store more often than all 15 competitor stores together. Its average place is in the cheapest {N['fm_rank_pct_mean']:.0f}% "
  f"of stores, and it is the dearest store in only {N['dearest_mean']:.1f}% of article-weeks. Among competitors the cheapest are Africana Discount, "
  f"Angomart São Paulo and the two Shoprite stores; Maxi is the cheapest almost never.")
h2("How far apart competitors are")
P(f"On the same article the dearest competitor is a median {N['spread_median']:.0f}% above the cheapest, so 'the market price' is a wide band. "
  f"The widest bands are in bulk dry goods and condiments:")
sp = T["spread"]
table(["Code", "Article", "Dearest vs cheapest competitor"], [[r.Code, tt(r.Article), pc(r._2, 0)] for r in sp.itertuples()], [.12, .6, .28], num_cols=(2,))

# ------------------------------------------------------------------ 5 movement
h1("Price movement and inflation")
P("Price level = the average week-to-week change on the same articles in the same store, chained from 30 June = 100. It shows how much each chain "
  "raised its KVI prices, independent of which articles were surveyed that week.")
fig("inflation", f"Figure 9. KVI price level since 30 June. Competitors +{N['mkt_inflation']:.1f}%, Fresmart +{N['fm_inflation']:.1f}%. Africana and "
                 f"Shoprite rose the most; Angomart the least (only surveyed from October).")
fig("change_rate", "Figure 10. How often each store changes a KVI price between two surveys (red = rises, green = cuts).")
mv = T["moves"]
table(["Store", "Prices changing", "Rises", "Cuts", "Typical rise", "Typical cut"],
      [[tt(r.Store), p0(r._3), p0(r._4), p0(r._5), pc(r._6), pc(r._7)] for r in mv.itertuples()],
      [.32, .14, .1, .1, .17, .17], num_cols=(1, 2, 3, 4, 5))
P(f"Fresmart changes about {N['fm_change_rate']:.0f}% of its KVI prices from one survey to the next, as many rises as cuts, with a typical rise of "
  f"{N['fm_avg_rise']:+.1f}% and cut of {N['fm_avg_cut']:+.1f}%. Maxi, Shoprite Palanca and Africana change less often but in bigger steps "
  f"(10–14%). Arreiou moves often in small steps (3–4%).")
h2("Who moves first")
table(["After…", "the other side moves the same way in the next survey", "normally"], [
    [f"Fresmart raises a KVI 2%+ ({N['lead_fm_up']} times)", f"market median rises: {N['mk_up_after_fm_up']:.0f}%", f"{N['mk_up_base']:.0f}%"],
    [f"Fresmart cuts a KVI 2%+ ({N['lead_fm_down']} times)", f"market median falls: {N['mk_down_after_fm_down']:.0f}%", f"{N['mk_down_base']:.0f}%"],
    [f"Market median rises 2%+ ({N['mk_moves_up']} times)", f"Fresmart rises: {N['fm_up_after_mk_up']:.0f}%", f"{N['fm_up_base']:.0f}%"],
    [f"Market median falls 2%+ ({N['mk_moves_down']} times)", f"Fresmart falls: {N['fm_down_after_mk_down']:.0f}%", f"{N['fm_down_base']:.0f}%"],
], [.38, .44, .18], num_cols=(2,))
P("Competitors follow Fresmart's rises somewhat more often than chance; they do not follow its cuts. Fresmart's own changes are not driven by market "
  "moves in the week after. With 20 weeks this is a tendency, not proof, but it suggests Fresmart is a price setter on KVIs and that small rises are "
  "not punished by competitors cutting.")

# ------------------------------------------------------------------ 6 promo / other brand
h1("Promotions and other brands")
P(f"Only {N['promo']} competitor prices were marked as promotions in 20 weeks. They are concentrated in Kero Kilamba and Alimenta Angola Zango, which "
  f"together account for most of them; the typical promotion is {abs(N['promo_depth']):.0f}% below that store's usual price (Alimenta Zango marks "
  f"prices as PROMO that equal its usual price).")
pr = T["promo"]
table(["Store", "Promotions", "Articles", "Typical depth"], [[tt(r.Store), r.Promos, r.Articles, pc(r.Depth)] for r in pr.itertuples()],
      [.46, .18, .18, .18], num_cols=(1, 2, 3))
pa = T["promo_art"]
table(["Code", "Most promoted article", "Promotions", "Stores", "Depth"], [[r.Code, tt(short(r.Article, 48)), r.Promos, r.Stores, pc(r.Depth)] for r in pa.itertuples()],
      [.1, .5, .14, .12, .14], num_cols=(2, 3, 4))
h2("Cheapest other brand instead of the article")
P(f"For commodity KVIs the report's rule is to record the store's cheapest product of the category and write the brand in the 'M' column. "
  f"{N['ob_articles_mostly']} articles are recorded this way more than half the time. Where both exist, the cheapest other brand is a median "
  f"{abs(N['ob_saving']):.0f}% below the same article. Against that cheapest brand Fresmart's own label (Sanodia) flour, fuba, mayonnaise and ketchup "
  f"are level or cheaper, while imported chicken and rice are 13–23% dearer than the cheapest brand on the market:")
ob = T["ob"]
table(["Code", "Article", "Prices", "Other brand", "Brands seen", "Fresmart vs cheapest brand"],
      [[r.Code, tt(short(r.Article, 36)), r.Prices, p0(r._5), short(r.Brands, 34), pc(r._6)] for r in ob.itertuples()],
      [.09, .33, .08, .11, .26, .13], num_cols=(2, 3, 5))

# ------------------------------------------------------------------ 7 Fresmart
h1("Fresmart sales, margin and the price gap")
fig("sales_week", f"Figure 11. Fresmart sales and gross profit after IVA on the surveyed KVIs, all stores. {usd(N['kvi_sales_usd_period'])} sales and "
                  f"{usd(N['kvi_gp_usd_period'])} gross profit in {N['kvi_weeks_sales']} weeks; margin {N['kvi_margin_period']:.1f}%.")
P(f"Sales grew through the period (weekly average {usd(N['sales_first4'])} in the first 4 weeks, {usd(N['sales_last4'])} in the last 4) while margin "
  f"after IVA eased from {N['margin_first4']:.1f}% to {N['margin_last4']:.1f}%: Fresmart kept KVI prices low while costs and competitor prices rose.")
h2("Do sales react to the gap?")
fig("gap_units", "Figure 12. Left: units sold when an article's gap to the market is wider or narrower than its own usual gap (article average = 100). "
                 "Right: today's gap against how much each KVI sells.")
P(f"Within the same article, and after removing what changes every week for all articles (season, paydays), units fall by about "
  f"<b>{abs(N['gap_elast']) * 10:.0f}% for every 10%</b> Fresmart moves above the market (elasticity to the gap {N['gap_elast']:.2f} ± "
  f"{N['gap_elast_se']:.2f}, {N['gap_elast_n']:,} article-weeks, {N['gap_elast_arts']} articles). The response to Fresmart's own price alone is "
  f"stronger ({N['own_elast']:.2f} ± {N['own_elast_se']:.2f}). The left chart shows the same: when Fresmart is 6+ points cheaper than usual units are "
  f"~{T['gap_bins'].U.iloc[0] - 100:.0f}% higher; when it is 6+ points dearer they are ~{100 - T['gap_bins'].U.iloc[-1]:.0f}% lower. KVI shoppers "
  f"notice price, so the gap is worth protecting, but a few points do not lose many sales.")

h2("Where there is room to move")
fig("gap_margin", "Figure 13. Each KVI's gap to the market against its margin after IVA (last 4 weeks). Dotted line = 5% margin. "
                  "Green = cheaper than the market with a healthy margin; orange = cheaper with a thin margin.")
zs = T["zones"].set_index("Zone")["count"]
P(f"{zs.get('Cheaper, thin margin', 0)} articles are cheaper than the market <b>and</b> earn under 5% after IVA: these are the first candidates to "
  f"bring closer to the market. {zs.get('Cheaper, healthy margin', 0)} are cheaper with a healthy margin: keep them as the price image.")
P(f"<b>Below even the cheapest competitor.</b> On {N['below_min5']} articles (52-week sales {usd(N['below_min5_rev'])}) Fresmart is more than 5% "
  f"below the cheapest store surveyed. Fresmart would still be the cheapest in Luanda if it moved up to just under that store's price:", "body")
hr = T["headroom"].head(18)
table(["Code", "Article", "Fresmart, Kz", "Cheapest comp., Kz", "vs cheapest", "vs median", "Margin after IVA", "52w sales"],
      [[r.Code, tt(short(r.Article, 34)), kz(r.FM), kz(r.Mkt_Min), pc(r._7), pc(r._8), p0(r._9, 1), usd(r.Revenue_52w_USD)] for r in hr.itertuples()],
      [.08, .3, .1, .11, .1, .1, .11, .1], num_cols=(2, 3, 4, 5, 6, 7))

# ------------------------------------------------------------------ 8 notes
h1("Method notes and next steps", kicker="Appendix")
bullets([
    "<b>Like-for-like price</b> = the competitor's regular price of the same article: promotions, other-brand substitutes and outliers (below 1/3 or "
    "above 3× Fresmart's price) removed. Pack / per-kg prices (EMB, KG) kept.",
    "<b>Fresmart price</b> = the price in the report (Fresmart Cuca shelf, same pack and day as the competitors). Sales, cost and margin come from "
    "Fresmart's POS for all stores in the survey's week (Monday start), after IVA, in USD at 1,050 Kz.",
    "<b>Indices</b> are geometric means of price ratios on matched articles; the chain price is the median of its stores. The sales-weighted index uses "
    "Fresmart's sales of each article that week.",
    "<b>Price level</b> chains the average week-to-week change of the same article in the same store (changes capped at −50% / +100%).",
    "<b>Sales response</b>: ln units on ln(Fresmart ÷ market median) with article and week fixed effects, errors clustered by article; articles with "
    "8+ surveyed weeks. 20 weeks is short, so read it as a direction and size, not a precise number.",
    "<b>Leader / follower</b>: a move is a change of 2%+ between two consecutive surveys; 'normally' is the share of all article-weeks with such a "
    "move in the next survey.",
])
P("Suggested next steps", "h2")
bullets([
    "Decide whether other-brand prices count as competitor prices (commodity KVIs) or only the same article.",
    "Use this history on the studio's Competitor prices page, replacing the single 24 Nov benchmark, and as a guard-rail in the optimiser "
    "(stay below the cheapest competitor on KVIs).",
    f"Review the {zs.get('Cheaper, thin margin', 0)} thin-margin KVIs priced well below the market and the {N['below_min5']} articles more than 5% below the "
    "cheapest store.",
    "Ask the survey team to keep store names, the date row and the article list fixed in the template, record the pack size with other-brand prices, "
    "and resume Arreiou (dropped in November).",
    f"Fix the {N['articles'] - N['active']} non-ACTIVE articles in the KVI list (replace or drop).",
])
P("Data files: analysis/competitors/kvi_competitor_prices.xlsx (clean prices), report/kvi_eda/kvi_eda_tables.xlsx (every table in this report). "
  "Scripts: import_kvi_reports.py, kvi_eda_compute.py, kvi_eda_pdf.py.", "cap")

doc.build(story)
print(OUTF)
