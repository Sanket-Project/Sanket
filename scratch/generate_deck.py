import os
import sys
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

def create_deck(output_path):
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)  # 16:9 widescreen
    blank_layout = prs.slide_layouts[6]

    # Color Palette inspired by Etiquette Apparel + Sanket AI
    BG_DARK = RGBColor(15, 17, 23)        # Sleek Obsidian Dark
    BG_CARD = RGBColor(24, 27, 36)        # Card background
    BG_CARD_ALT = RGBColor(31, 35, 48)    # Highlighted card
    COLOR_PLUM = RGBColor(139, 92, 170)   # Etiquette signature plum
    COLOR_PLUM_DARK = RGBColor(73, 54, 87)# Etiquette primary brand plum
    COLOR_GOLD = RGBColor(228, 186, 115)  # Champagne Gold
    COLOR_MINT = RGBColor(52, 211, 153)   # High-converting Mint Green
    COLOR_CORAL = RGBColor(248, 113, 113) # Alert Coral
    TEXT_WHITE = RGBColor(255, 255, 255)  # Primary text
    TEXT_MUTED = RGBColor(160, 166, 185)  # Secondary text
    BORDER_COLOR = RGBColor(46, 52, 68)   # Subtle borders

    def set_slide_background(slide, color=BG_DARK):
        bg = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(13.333), Inches(7.5))
        bg.fill.solid()
        bg.fill.fore_color.rgb = color
        bg.line.fill.background()
        return bg

    def add_header(slide, kicker, title, subtitle=None):
        tb = slide.shapes.add_textbox(Inches(0.8), Inches(0.5), Inches(11.733), Inches(1.4))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0

        p_kicker = tf.paragraphs[0]
        p_kicker.text = kicker.upper()
        p_kicker.font.size = Pt(10)
        p_kicker.font.bold = True
        p_kicker.font.color.rgb = COLOR_GOLD
        p_kicker.font.name = "Montserrat"

        p_title = tf.add_paragraph()
        p_title.text = title
        p_title.font.size = Pt(24)
        p_title.font.bold = True
        p_title.font.color.rgb = TEXT_WHITE
        p_title.font.name = "Montserrat"
        p_title.space_before = Pt(4)

        if subtitle:
            p_sub = tf.add_paragraph()
            p_sub.text = subtitle
            p_sub.font.size = Pt(13)
            p_sub.font.color.rgb = TEXT_MUTED
            p_sub.font.name = "Montserrat"
            p_sub.space_before = Pt(5)

    def create_card(slide, left, top, width, height, bg_color=BG_CARD, border_color=BORDER_COLOR):
        shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
        shape.fill.solid()
        shape.fill.fore_color.rgb = bg_color
        if border_color:
            shape.line.color.rgb = border_color
            shape.line.width = Pt(1)
        else:
            shape.line.fill.background()
        return shape

    # -------------------------------------------------------------
    # SLIDE 1: Title Slide
    # -------------------------------------------------------------
    s1 = prs.slides.add_slide(blank_layout)
    set_slide_background(s1, BG_DARK)

    # Accent decorative banner
    accent_bar = s1.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.8), Inches(1.7), Inches(0.12), Inches(4.0))
    accent_bar.fill.solid()
    accent_bar.fill.fore_color.rgb = COLOR_GOLD
    accent_bar.line.fill.background()

    tb1 = s1.shapes.add_textbox(Inches(1.2), Inches(1.7), Inches(11.2), Inches(4.0))
    tf1 = tb1.text_frame
    tf1.word_wrap = True

    p = tf1.paragraphs[0]
    p.text = "SANKET  ×  ETIQUETTE APPAREL"
    p.font.size = Pt(14)
    p.font.bold = True
    p.font.color.rgb = COLOR_GOLD
    p.font.name = "Montserrat"

    p2 = tf1.add_paragraph()
    p2.text = "Scaling Profitably with AI Demand & Inventory Intelligence"
    p2.font.size = Pt(32)
    p2.font.bold = True
    p2.font.color.rgb = TEXT_WHITE
    p2.font.name = "Montserrat"
    p2.space_before = Pt(12)

    p3 = tf1.add_paragraph()
    p3.text = "How Etiquette Apparel can eliminate stockouts on best-selling Kurtas & Co-ord sets, optimize size curves, and unlock ₹15L–₹35L in trapped inventory capital."
    p3.font.size = Pt(16)
    p3.font.color.rgb = TEXT_MUTED
    p3.font.name = "Montserrat"
    p3.space_before = Pt(14)

    # Bottom Meta Bar
    create_card(s1, Inches(0.8), Inches(6.0), Inches(11.733), Inches(0.8), BG_CARD)
    tb_meta = s1.shapes.add_textbox(Inches(1.1), Inches(6.12), Inches(11.2), Inches(0.5))
    tf_m = tb_meta.text_frame
    p_m = tf_m.paragraphs[0]
    p_m.text = "Tailored for the Founder & Leadership Team of Etiquette Apparel  •  Shopify Direct Integration  •  October 2026"
    p_m.font.size = Pt(12)
    p_m.font.color.rgb = TEXT_MUTED
    p_m.font.name = "Montserrat"

    # -------------------------------------------------------------
    # SLIDE 2: Executive Summary & The Etiquette Opportunity
    # -------------------------------------------------------------
    s2 = prs.slides.add_slide(blank_layout)
    set_slide_background(s2)
    add_header(s2, "Executive Context", "Etiquette Apparel Has Hit Fast-Growth D2C Momentum", 
               "Your contemporary ethnic catalog is resonating strongly. But fashion inventory math gets exponentially harder as order volume climbs.")

    cards_data_s2 = [
        ("The Current Strength", "Modern Ethnic & Fusion Wear", 
         "• High-performing collections (Kurtas, Co-ords, Dresses, Festive edits).\n• Strong customer conversion powered by Shopify & GoKwik OCC.\n• Fast-moving seasonal drops and expanding product catalog.", COLOR_MINT),
        ("The D2C Bottleneck", "The Broken Size-Curve Trap", 
         "• High-velocity sizes (M, L, XL) stock out in 10-14 days.\n• Low-velocity sizes (XS, 3XL) tie up capital for 90+ days.\n• 'Sold Out' badges on hero SKUs cost 20-30% of potential daily GMV.", COLOR_CORAL),
        ("The Solution with Sanket", "AI-Powered Fashion Intelligence", 
         "• SKU-level & size-curve demand forecasting 90 days out.\n• Proactive stockout warnings 21 days before inventory hits zero.\n• 1-Click Shopify integration: live in 5 minutes without code.", COLOR_GOLD)
    ]

    for i, (kicker, title, bullets, acc_col) in enumerate(cards_data_s2):
        x = Inches(0.8 + i * 4.0)
        create_card(s2, x, Inches(2.2), Inches(3.733), Inches(4.5))
        tb = s2.shapes.add_textbox(x + Inches(0.3), Inches(2.5), Inches(3.133), Inches(3.9))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = kicker.upper()
        p1.font.size = Pt(10)
        p1.font.bold = True
        p1.font.color.rgb = acc_col
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = title
        p2.font.size = Pt(17)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(6)

        p3 = tf.add_paragraph()
        p3.text = bullets
        p3.font.size = Pt(12)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(14)

    # -------------------------------------------------------------
    # SLIDE 3: The 3 Costly Blindspots in Apparel D2C
    # -------------------------------------------------------------
    s3 = prs.slides.add_slide(blank_layout)
    set_slide_background(s3)
    add_header(s3, "The Industry Problem", "Why Standard Shopify Analytics Lead to Lost Revenue", 
               "Shopify tells you what happened yesterday. It cannot predict what to stitch or reorder tomorrow.")

    blindspots = [
        ("01", "The Stockout Mirage (Censored Demand)", 
         "When your Embroidered Kurta Set runs out of size L on Day 12, sales drop to 0. Basic dashboards assume demand dropped. In reality, customers visited and bounced. Reorders are consistently under-planned, repeating the stockout loop."),
        ("02", "Returns & RTO Distorting Reorder Math", 
         "In Indian women's fashion, returns and RTO average 20% to 30%. If procurement teams reorder based on gross Shopify orders rather than true net retained demand, you end up over-ordering returned styles and sitting on dead inventory."),
        ("03", "Supplier Lead Time vs. Viral Demand Spikes", 
         "Apparel manufacturing (fabric sourcing, printing, stitching) takes 21–35 days. By the time a founder spots a trending style on Meta ads, stock is already gone, and reorders arrive weeks after the festive surge has passed.")
    ]

    for i, (num, title, body) in enumerate(blindspots):
        y = Inches(2.2 + i * 1.55)
        create_card(s3, Inches(0.8), y, Inches(11.733), Inches(1.35))
        
        nb = s3.shapes.add_textbox(Inches(1.1), y + Inches(0.25), Inches(1.0), Inches(0.8))
        tf_n = nb.text_frame
        p_n = tf_n.paragraphs[0]
        p_n.text = num
        p_n.font.size = Pt(28)
        p_n.font.bold = True
        p_n.font.color.rgb = COLOR_PLUM
        p_n.font.name = "Montserrat"

        tb = s3.shapes.add_textbox(Inches(2.3), y + Inches(0.2), Inches(9.8), Inches(0.95))
        tf = tb.text_frame
        tf.word_wrap = True
        p_t = tf.paragraphs[0]
        p_t.text = title
        p_t.font.size = Pt(15)
        p_t.font.bold = True
        p_t.font.color.rgb = TEXT_WHITE
        p_t.font.name = "Montserrat"

        p_b = tf.add_paragraph()
        p_b.text = body
        p_b.font.size = Pt(11)
        p_b.font.color.rgb = TEXT_MUTED
        p_b.font.name = "Montserrat"
        p_b.space_before = Pt(4)

    # -------------------------------------------------------------
    # SLIDE 4: Introducing SANKET
    # -------------------------------------------------------------
    s4 = prs.slides.add_slide(blank_layout)
    set_slide_background(s4)
    add_header(s4, "The Product", "SANKET: Predictive Intelligence Built for Fashion Retail", 
               "An intelligent brain plugged directly into your Shopify store, orchestrating inventory, demand, and reorders.")

    pillars = [
        ("AI Demand Forecasting", "Per-SKU & Size Intelligence", 
         "Multi-model forecasting engine that models true consumer demand at the exact size and color level — not vague category aggregates.", COLOR_GOLD),
        ("Shortage & Stockout Radar", "21-Day Early Warning", 
         "Calculates daily days-of-cover. Alerts you weeks before high-margin kurtas run out so your production team can act in time.", COLOR_CORAL),
        ("Automated Decision Engine", "Actionable PO & Reorder Guidance", 
         "Translates forecasts directly into purchase orders with recommended quantities, accounting for MOQ and vendor lead times.", COLOR_MINT),
        ("Size-Curve Rebalancing", "Stop Over-Ordering XS / XXL", 
         "Optimizes your cutting ratio so every size in a production lot sells out synchronously, cutting post-season clearance markdowns.", COLOR_PLUM)
    ]

    for i, (kicker, title, desc, acc) in enumerate(pillars):
        col = i % 2
        row = i // 2
        x = Inches(0.8 + col * 6.0)
        y = Inches(2.2 + row * 2.4)
        create_card(s4, x, y, Inches(5.733), Inches(2.15))

        tb = s4.shapes.add_textbox(x + Inches(0.35), y + Inches(0.25), Inches(5.0), Inches(1.65))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = kicker.upper()
        p1.font.size = Pt(10)
        p1.font.bold = True
        p1.font.color.rgb = acc
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = title
        p2.font.size = Pt(16)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(4)

        p3 = tf.add_paragraph()
        p3.text = desc
        p3.font.size = Pt(11)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(8)

    # -------------------------------------------------------------
    # SLIDE 5: Deep Dive: Size-Curve & Returns-Adjusted Modeling
    # -------------------------------------------------------------
    s5 = prs.slides.add_slide(blank_layout)
    set_slide_background(s5)
    add_header(s5, "Core Capability #1", "Mastering the Size Curve & Net Retained Demand", 
               "How Sanket prevents the two biggest money pits in Indian apparel D2C.")

    # Left Box
    create_card(s5, Inches(0.8), Inches(2.2), Inches(5.733), Inches(4.5))
    tb_l = s5.shapes.add_textbox(Inches(1.15), Inches(2.45), Inches(5.0), Inches(4.0))
    tf_l = tb_l.text_frame
    tf_l.word_wrap = True

    p = tf_l.paragraphs[0]
    p.text = "THE FASHION SIZE-CURVE REALITY"
    p.font.size = Pt(11)
    p.font.bold = True
    p.font.color.rgb = COLOR_GOLD
    p.font.name = "Montserrat"

    p = tf_l.add_paragraph()
    p.text = "Why Standard Sizing Ratios Bleed Profit"
    p.font.size = Pt(17)
    p.font.bold = True
    p.font.color.rgb = TEXT_WHITE
    p.font.name = "Montserrat"
    p.space_before = Pt(4)

    p = tf_l.add_paragraph()
    p.text = "Traditional brands order in flat ratios (e.g. 1:2:2:1 for S:M:L:XL). But consumer demand is dynamic:\n\n" \
             "• A relaxed festive kurta sells 45% in L and XL.\n" \
             "• A western fusion dress sells 55% in S and M.\n\n" \
             "SANKET's Engine continuously learns size preferences by collection, fit, and region. It outputs the exact cutting ratio per design, preventing unsold fringe sizes while keeping top sizes in stock."
    p.font.size = Pt(12)
    p.font.color.rgb = TEXT_MUTED
    p.font.name = "Montserrat"
    p.space_before = Pt(12)

    # Right Box
    create_card(s5, Inches(6.8), Inches(2.2), Inches(5.733), Inches(4.5))
    tb_r = s5.shapes.add_textbox(Inches(7.15), Inches(2.45), Inches(5.0), Inches(4.0))
    tf_r = tb_r.text_frame
    tf_r.word_wrap = True

    p = tf_r.paragraphs[0]
    p.text = "NET RETAINED SALES MODELING"
    p.font.size = Pt(11)
    p.font.bold = True
    p.font.color.rgb = COLOR_MINT
    p.font.name = "Montserrat"

    p = tf_r.add_paragraph()
    p.text = "Cleansing Returns, Exchanges & RTO"
    p.font.size = Pt(17)
    p.font.bold = True
    p.font.color.rgb = TEXT_WHITE
    p.font.name = "Montserrat"
    p.space_before = Pt(4)

    p = tf_r.add_paragraph()
    p.text = "In D2C, an order does not equal cash in bank until it is delivered and retained:\n\n" \
             "• SANKET ingests order statuses, returns, and reverse logistics.\n" \
             "• It isolates fit-based returns from genuine repeat demand.\n" \
             "• Procurement forecasts reflect Net Cash Velocity, ensuring you never commit production capital to a style that customers frequently return."
    p.font.size = Pt(12)
    p.font.color.rgb = TEXT_MUTED
    p.font.name = "Montserrat"
    p.space_before = Pt(12)

    # -------------------------------------------------------------
    # SLIDE 6: Deep Dive: Shortage Radar & Reorder Automation
    # -------------------------------------------------------------
    s6 = prs.slides.add_slide(blank_layout)
    set_slide_background(s6)
    add_header(s6, "Core Capability #2", "From Spreadsheets to Automated Decision Intelligence", 
               "Sanket gives your team an everyday morning command center: what's at risk, and exactly what to do.")

    flow_steps = [
        ("Step 1 · Signal Ingestion", "Daily Sync with Shopify", 
         "Pulls new orders, inventory levels, cancellations, and product listings automatically every night.", COLOR_PLUM),
        ("Step 2 · Days-of-Cover Analysis", "Shortage Risk Detection", 
         "Identifies SKUs with <14 days of cover. Factors in vendor production lead times and shipping buffer.", COLOR_CORAL),
        ("Step 3 · Decision Engine", "Prescriptive Recommendations", 
         "Generates a concrete PO recommendation: 'Reorder 450 units of Anarkali Kurta (M: 200, L: 250) from Vendor A.'", COLOR_GOLD),
        ("Step 4 · Markdown Advisor", "Early Clearance Timing", 
         "Spots slow movers on Day 30 rather than Day 90. Recommends gentle 10% flash promos before you need 50% markdowns.", COLOR_MINT)
    ]

    for i, (kicker, title, desc, acc) in enumerate(flow_steps):
        x = Inches(0.8 + i * 3.0)
        create_card(s6, x, Inches(2.2), Inches(2.75), Inches(4.5))

        tb = s6.shapes.add_textbox(x + Inches(0.2), Inches(2.45), Inches(2.35), Inches(4.0))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = kicker.upper()
        p1.font.size = Pt(9)
        p1.font.bold = True
        p1.font.color.rgb = acc
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = title
        p2.font.size = Pt(15)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(6)

        p3 = tf.add_paragraph()
        p3.text = desc
        p3.font.size = Pt(11)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(12)

    # -------------------------------------------------------------
    # SLIDE 7: Quantified ROI for Etiquette Apparel
    # -------------------------------------------------------------
    s7 = prs.slides.add_slide(blank_layout)
    set_slide_background(s7)
    add_header(s7, "Business Value", "The Direct Financial Impact for Etiquette Apparel", 
               "Conservative, model-driven projections based on apparel D2C brands scaling in India.")

    roi_metrics = [
        ("₹15L – ₹35L+", "Working Capital Freed", 
         "Eliminating over-stock in slow sizes (XS/3XL) and dead colorways cuts carrying costs by 15–20%."),
        ("12% – 18%", "Revenue Uplift", 
         "Preventing stockouts on top-selling M and L sizes captures high-intent traffic that currently bounces."),
        ("3% – 5%", "Gross Margin Expansion", 
         "Early demand rebalancing eliminates desperate end-of-season clearance fire-sales at 50% off."),
        ("10x", "Return on Investment", 
         "Platform cost is recovered within the first 60 days from a single prevented stockout on a hero festive drop.")
    ]

    for i, (stat, label, detail) in enumerate(roi_metrics):
        x = Inches(0.8 + i * 3.0)
        create_card(s7, x, Inches(2.2), Inches(2.75), Inches(4.5))
        
        tb = s7.shapes.add_textbox(x + Inches(0.2), Inches(2.6), Inches(2.35), Inches(3.7))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = stat
        p1.font.size = Pt(24)
        p1.font.bold = True
        p1.font.color.rgb = COLOR_GOLD
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = label
        p2.font.size = Pt(14)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(8)

        p3 = tf.add_paragraph()
        p3.text = detail
        p3.font.size = Pt(11)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(12)

    # -------------------------------------------------------------
    # SLIDE 8: Native Shopify Integration — Zero Tech Burden
    # -------------------------------------------------------------
    s8 = prs.slides.add_slide(blank_layout)
    set_slide_background(s8)
    add_header(s8, "Implementation", "Live in 5 Minutes: Zero IT Burden for Etiquette", 
               "Sanket connects directly to your Shopify store without custom coding, server setups, or workflow disruption.")

    steps = [
        ("Step 1", "Authorize Shopify App", "Click 'Connect Shopify' in Sanket. Grants read-only access to catalog, historical orders, and inventory.", "5 Minutes"),
        ("Step 2", "Automatic Data Sync", "Sanket automatically ingests your past 12-24 months of order history, variant breakdown, and stock positions.", "24 Hours"),
        ("Step 3", "AI Model Zoo Tuning", "Sanket tests 11 machine learning models against your specific data to identify the most accurate fit.", "Automatic"),
        ("Step 4", "Day 1 Insights Live", "Review your immediate shortage warnings, size-curve health, and upcoming reorder recommendations.", "Day 1 Value")
    ]

    for i, (st, title, desc, tag) in enumerate(steps):
        x = Inches(0.8 + i * 3.0)
        create_card(s8, x, Inches(2.2), Inches(2.75), Inches(4.5))

        tb = s8.shapes.add_textbox(x + Inches(0.25), Inches(2.45), Inches(2.25), Inches(4.0))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = st.upper()
        p1.font.size = Pt(10)
        p1.font.bold = True
        p1.font.color.rgb = COLOR_PLUM
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = title
        p2.font.size = Pt(16)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(4)

        p3 = tf.add_paragraph()
        p3.text = desc
        p3.font.size = Pt(11)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(10)

        p4 = tf.add_paragraph()
        p4.text = f"TIMELINE: {tag}"
        p4.font.size = Pt(9)
        p4.font.bold = True
        p4.font.color.rgb = COLOR_MINT
        p4.font.name = "Montserrat"
        p4.space_before = Pt(16)

    # -------------------------------------------------------------
    # SLIDE 9: Professional Styled Comparison Table
    # -------------------------------------------------------------
    s9 = prs.slides.add_slide(blank_layout)
    set_slide_background(s9)
    add_header(s9, "Competitive Comparison", "Built Specifically for Modern Apparel Retail", 
               "How Sanket compares against manual spreadsheets and generic Shopify inventory apps.")

    # Native PPTX Table
    rows = 6
    cols = 4
    left = Inches(0.8)
    top = Inches(2.2)
    width = Inches(11.733)
    height = Inches(4.5)

    table_shape = s9.shapes.add_table(rows, cols, left, top, width, height)
    table = table_shape.table
    table.columns[0].width = Inches(3.2)
    table.columns[1].width = Inches(2.7)
    table.columns[2].width = Inches(2.7)
    table.columns[3].width = Inches(3.133)

    headers = ["CAPABILITY", "MANUAL SPREADSHEETS", "GENERIC SHOPIFY APPS", "SANKET AI PLATFORM"]
    for c_idx, h_text in enumerate(headers):
        cell = table.cell(0, c_idx)
        cell.text = h_text
        cell.fill.solid()
        cell.fill.fore_color.rgb = BG_CARD_ALT
        p = cell.text_frame.paragraphs[0]
        p.font.name = "Montserrat"
        p.font.size = Pt(11)
        p.font.bold = True
        p.font.color.rgb = COLOR_GOLD if c_idx == 3 else TEXT_WHITE

    row_data = [
        ("Size-Curve Intelligence", "Rough manual guesswork", "Style-level only (ignores sizes)", "Dynamic per-collection size curves"),
        ("Stockout Demand Correction", "Fails — counts 0 stock as 0 demand", "Fails — repeats stockout loop", "Censored demand correction recovers true sales"),
        ("Returns & RTO Filtering", "Manual spreadsheet formulas", "Blends gross sales with returns", "Cleansed Net Retained Demand modeling"),
        ("Decision Automation", "Manual PO math taking hours weekly", "Basic static reorder points", "Prescriptive PO guidance with vendor lead time"),
        ("Model Sophistication", "Moving averages / intuition", "Single basic algorithm", "Ensemble of 11 AI models with backtested accuracy")
    ]

    for r_idx, r_vals in enumerate(row_data):
        for c_idx, val in enumerate(r_vals):
            cell = table.cell(r_idx + 1, c_idx)
            cell.text = val
            cell.fill.solid()
            cell.fill.fore_color.rgb = BG_CARD if (r_idx % 2 == 0) else BG_CARD_ALT
            p = cell.text_frame.paragraphs[0]
            p.font.name = "Montserrat"
            p.font.size = Pt(10)
            if c_idx == 3:
                p.font.bold = True
                p.font.color.rgb = COLOR_MINT
            elif c_idx == 0:
                p.font.bold = True
                p.font.color.rgb = TEXT_WHITE
            else:
                p.font.color.rgb = TEXT_MUTED

    # -------------------------------------------------------------
    # SLIDE 10: Proposed Pilot / Next Steps
    # -------------------------------------------------------------
    s10 = prs.slides.add_slide(blank_layout)
    set_slide_background(s10)
    add_header(s10, "Next Steps", "A 14-Day Zero-Risk Pilot on Etiquette's Data", 
               "Don't take our word for it. Let's prove the numbers on your actual Shopify history before you commit a single Rupee.")

    pilot_cards = [
        ("Phase 1: Connect", "Day 1: Instant Setup", 
         "• 5-minute read-only Shopify connection.\n• Zero disruption to live store or operations.\n• Safe PostgreSQL tenant isolation.", COLOR_MINT),
        ("Phase 2: Discovery", "Day 3–7: Historical Backtest", 
         "• Sanket benchmarks accuracy across all 11 models on your historical data.\n• Audits your current size-curve and identifies trapped capital in slow-moving sizes.\n• Flags top 5 hero SKUs at immediate risk of stocking out.", COLOR_GOLD),
        ("Phase 3: Executive Review", "Day 10: Founder Briefing", 
         "• Present a custom 20-minute executive report on Etiquette's inventory health.\n• Review exact reorder suggestions for upcoming collections.\n• Quantify expected working capital savings and margin gains.", COLOR_PLUM)
    ]

    for i, (kicker, title, bullets, acc) in enumerate(pilot_cards):
        x = Inches(0.8 + i * 4.0)
        create_card(s10, x, Inches(2.2), Inches(3.733), Inches(4.5))

        tb = s10.shapes.add_textbox(x + Inches(0.3), Inches(2.5), Inches(3.133), Inches(3.9))
        tf = tb.text_frame
        tf.word_wrap = True

        p1 = tf.paragraphs[0]
        p1.text = kicker.upper()
        p1.font.size = Pt(10)
        p1.font.bold = True
        p1.font.color.rgb = acc
        p1.font.name = "Montserrat"

        p2 = tf.add_paragraph()
        p2.text = title
        p2.font.size = Pt(17)
        p2.font.bold = True
        p2.font.color.rgb = TEXT_WHITE
        p2.font.name = "Montserrat"
        p2.space_before = Pt(6)

        p3 = tf.add_paragraph()
        p3.text = bullets
        p3.font.size = Pt(12)
        p3.font.color.rgb = TEXT_MUTED
        p3.font.name = "Montserrat"
        p3.space_before = Pt(14)

    prs.save(output_path)
    print(f"Refined presentation saved successfully to: {output_path}")

if __name__ == "__main__":
    out_dir = r"c:\Users\admin\Desktop\Prisma"
    out_file = os.path.join(out_dir, "Sanket_x_Etiquette_Apparel_Pitch_Deck.pptx")
    create_deck(out_file)
