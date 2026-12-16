"""Comprehensive technical manual builder for SANKET.
Generates: output/pdf/SANKET_Comprehensive_Dashboards_to_WhatsApp_Digest_Guide.pdf
Includes all 29 live annotated screenshots (including user-provided populated views).
"""

import os
import sys
import html
from pathlib import Path
from PIL import Image as PILImage

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT, TA_JUSTIFY
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, PageBreak, Image, Table, TableStyle, KeepTogether, HRFlowable
)
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import pymupdf

ROOT = Path('c:/Users/admin/Desktop/Prisma')
IMG_DIR = ROOT / 'tmp/pdfs/annotated'
OUT_DIR = ROOT / 'output/pdf'
OUT_DIR.mkdir(parents=True, exist_ok=True)
PDF_PATH = OUT_DIR / 'SANKET_Comprehensive_Dashboards_to_WhatsApp_Digest_Guide.pdf'

# Register Fonts
pdfmetrics.registerFont(TTFont('Sans', 'C:/Windows/Fonts/arial.ttf'))
pdfmetrics.registerFont(TTFont('SansBold', 'C:/Windows/Fonts/arialbd.ttf'))
pdfmetrics.registerFont(TTFont('SansItalic', 'C:/Windows/Fonts/ariali.ttf'))
pdfmetrics.registerFont(TTFont('Code', 'C:/Windows/Fonts/consola.ttf'))
pdfmetrics.registerFontFamily('Sans', normal='Sans', bold='SansBold', italic='SansItalic', boldItalic='SansBold')

# Colors
C_PRIMARY = colors.HexColor('#0f3b46')      # Deep Teal/Navy
C_SECONDARY = colors.HexColor('#0891b2')    # Cyan/Teal
C_DARK = colors.HexColor('#1e293b')         # Charcoal Body
C_MUTED = colors.HexColor('#64748b')        # Slate Muted
C_CARD_BG = colors.HexColor('#f8fafc')      # Card fill
C_BORDER = colors.HexColor('#cbd5e1')       # Border
C_ACCENT_BG = colors.HexColor('#ecfeff')    # Soft cyan
C_ALERT_BG = colors.HexColor('#fef2f2')     # Alert soft red
C_ALERT_TXT = colors.HexColor('#991b1b')    # Alert dark red
C_ALERT_BRD = colors.HexColor('#fecaca')    # Alert border
C_SUCCESS_BG = colors.HexColor('#ecfdf5')   # Success soft green
C_SUCCESS_TXT = colors.HexColor('#065f46')  # Success dark green

styles = getSampleStyleSheet()

styles.add(ParagraphStyle(
    name='DocTitle', fontName='SansBold', fontSize=22, leading=28, textColor=C_PRIMARY, spaceAfter=5
))
styles.add(ParagraphStyle(
    name='DocSubtitle', fontName='Sans', fontSize=10.5, leading=14.5, textColor=C_SECONDARY, spaceAfter=12
))
styles.add(ParagraphStyle(
    name='ChapHeading', fontName='SansBold', fontSize=13.5, leading=17.5, textColor=C_PRIMARY, spaceBefore=12, spaceAfter=6, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='SecHeading', fontName='SansBold', fontSize=10, leading=14, textColor=C_SECONDARY, spaceBefore=8, spaceAfter=3, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='SubSecHeading', fontName='SansBold', fontSize=8.5, leading=12, textColor=C_DARK, spaceBefore=5, spaceAfter=2.5, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='Body', fontName='Sans', fontSize=8, leading=11.2, textColor=C_DARK, spaceAfter=4.5
))
styles.add(ParagraphStyle(
    name='BodyJustify', fontName='Sans', fontSize=8, leading=11.2, textColor=C_DARK, spaceAfter=4.5, alignment=TA_JUSTIFY
))
styles.add(ParagraphStyle(
    name='BulletText', fontName='Sans', fontSize=7.8, leading=10.8, textColor=C_DARK, spaceAfter=2.2, leftIndent=8
))
styles.add(ParagraphStyle(
    name='CodeBlock', fontName='Code', fontSize=7, leading=9.5, textColor=colors.HexColor('#0f172a'), spaceAfter=4.5, leftIndent=6
))
styles.add(ParagraphStyle(
    name='FigCaption', fontName='SansBold', fontSize=7.6, leading=10, textColor=C_PRIMARY, spaceBefore=3, spaceAfter=1.5
))
styles.add(ParagraphStyle(
    name='FigKey', fontName='Sans', fontSize=7, leading=9.4, textColor=C_MUTED, spaceAfter=5
))
styles.add(ParagraphStyle(
    name='CalloutText', fontName='Sans', fontSize=7.6, leading=10.5, textColor=C_DARK
))
styles.add(ParagraphStyle(
    name='TableHead', fontName='SansBold', fontSize=7, leading=9.2, textColor=colors.white
))
styles.add(ParagraphStyle(
    name='TableCell', fontName='Sans', fontSize=6.8, leading=8.8, textColor=C_DARK
))
styles.add(ParagraphStyle(
    name='TableCellBold', fontName='SansBold', fontSize=6.8, leading=8.8, textColor=C_PRIMARY
))

class NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_page_decorations(num_pages)
            super().showPage()
        super().save()

    def draw_page_decorations(self, total_pages):
        if self._pageNumber == 1:
            return
        w, h = letter
        self.saveState()
        self.setStrokeColor(colors.HexColor('#cbd5e1'))
        self.setLineWidth(0.6)
        self.line(40, h - 32, w - 40, h - 32)
        self.setFont('Sans', 6.8)
        self.setFillColor(colors.HexColor('#64748b'))
        self.drawString(40, h - 26, 'SANKET Enterprise Platform — Comprehensive Screen & Architecture Reference')
        self.drawRightString(w - 40, h - 26, 'From Dashboards to WhatsApp Digest')
        self.line(40, 32, w - 40, 32)
        self.drawString(40, 22, 'CONFIDENTIAL — Authorized Supply Chain Operations & Planning Administration')
        page_str = f'Page {self._pageNumber} of {total_pages}'
        self.drawRightString(w - 40, 22, page_str)
        self.restoreState()

def esc(text: str) -> str:
    return html.escape(str(text))

def callout_box(text: str, title: str = "OPERATIONAL PRINCIPLE", bg_color=C_CARD_BG, border_color=C_SECONDARY):
    p_title = Paragraph(f"<b>{esc(title)}</b>", ParagraphStyle(
        name='CalloutTitle', fontName='SansBold', fontSize=7.5, leading=9.5, textColor=C_PRIMARY, spaceAfter=2
    ))
    p_body = Paragraph(esc(text), styles['CalloutText'])
    t = Table([[p_title], [p_body]], colWidths=[532])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), bg_color),
        ('BOX', (0,0), (-1,-1), 0.8, border_color),
        ('TOPPADDING', (0,0), (-1,-1), 3.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3.5),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    return t

def render_figure(filename: str, caption: str, key_items: list[tuple[int, str]]):
    img_path = IMG_DIR / filename
    if not img_path.exists():
        img_path = ROOT / 'tmp/pdfs/screenshots' / filename.replace('-annotated.jpg', '.png')
    if not img_path.exists():
        return Paragraph(f"<i>[Screenshot placeholder: {filename}]</i>", styles['Body'])
    
    with PILImage.open(img_path) as im:
        img_w, img_h = im.size
        
    target_w = 532
    target_h = int(target_w * (img_h / img_w))
    if target_h > 350:
        target_h = 350
        target_w = int(target_h * (img_w / img_h))
        
    img_flow = Image(str(img_path), width=target_w, height=target_h)
    p_cap = Paragraph(f"<b>Figure:</b> {esc(caption)}", styles['FigCaption'])
    key_str = " | ".join(f"<b>[{num}]</b> {esc(label)}" for num, label in key_items)
    p_key = Paragraph(f"<b>Reading Key:</b> {key_str}", styles['FigKey'])
    
    return KeepTogether([img_flow, p_cap, p_key, Spacer(1, 3)])

def card_detail(title: str, what_is: str, what_happens: str, customer_val: str, how_works: str, why_useful: str):
    content = [
        Paragraph(f"<b>Card / Feature: {esc(title)}</b>", styles['SubSecHeading']),
        Paragraph(f"• <b>What it is:</b> {esc(what_is)}", styles['BulletText']),
        Paragraph(f"• <b>What happens:</b> {esc(what_happens)}", styles['BulletText']),
        Paragraph(f"• <b>Customer value:</b> {esc(customer_val)}", styles['BulletText']),
        Paragraph(f"• <b>How it works:</b> {esc(how_works)}", styles['BulletText']),
        Paragraph(f"• <b>Why it's useful:</b> {esc(why_useful)}", styles['BulletText']),
        Spacer(1, 2.5)
    ]
    return KeepTogether(content)

def build_pdf():
    print("Building SANKET Comprehensive Technical PDF with all 29 screenshots...")
    doc = SimpleDocTemplate(
        str(PDF_PATH),
        pagesize=letter,
        leftMargin=40,
        rightMargin=40,
        topMargin=38,
        bottomMargin=38
    )

    story = []

    # ── COVER PAGE ──
    story.append(Spacer(1, 15))
    story.append(Paragraph("SANKET Platform: Demand Forecasting & Supply Chain Intelligence", styles['DocTitle']))
    story.append(Paragraph("Comprehensive Product Documentation: From Executive Dashboards to WhatsApp Digest", styles['DocSubtitle']))
    story.append(Paragraph("<b>Exhaustive, Screen-by-Screen Technical Reference & Operational Guide</b>", ParagraphStyle(
        name='CoverTag', fontName='SansBold', fontSize=9.5, leading=13, textColor=C_PRIMARY, spaceAfter=10
    )))
    story.append(HRFlowable(width="100%", thickness=2, color=C_PRIMARY, spaceBefore=2, spaceAfter=10))

    meta_data = [
        [Paragraph("<b>Document Identifier</b>", styles['TableCellBold']), Paragraph("SANKET-DOC-2026-v2-EXP-WHATSAPP", styles['TableCell'])],
        [Paragraph("<b>Product Version</b>", styles['TableCellBold']), Paragraph("SANKET v2.0 Enterprise Multi-Tenant Edition", styles['TableCell'])],
        [Paragraph("<b>Target Audience</b>", styles['TableCellBold']), Paragraph("Supply Chain Planners, Retail Merchandisers, Inventory Controllers, Chief Operating Officers (COO), Platform Administrators", styles['TableCell'])],
        [Paragraph("<b>System Baseline</b>", styles['TableCellBold']), Paragraph("Git Commit 1c618c1 | Frontend Package 0.1.0 | Python 3.11+ / FastAPI / SQLAlchemy / Vite React", styles['TableCell'])],
        [Paragraph("<b>Publication Date</b>", styles['TableCellBold']), Paragraph("2 November 2026 | Verified against live instance at http://127.0.0.1:5173", styles['TableCell'])],
        [Paragraph("<b>Visual Assets Verified</b>", styles['TableCellBold']), Paragraph("29 High-DPI Authenticated Screenshots covering both empty-state and live populated multi-article catalogue views (Swecha Fashions & DeccanLoom)", styles['TableCell'])],
        [Paragraph("<b>Document Scope</b>", styles['TableCellBold']), Paragraph("Exhaustive walkthrough covering 100% of Dashboard cards, Planning workflows, Forecast engines, Shortage monitors, and the WhatsApp Morning Digest pipeline.", styles['TableCell'])],
        [Paragraph("<b>Operational Stance</b>", styles['TableCellBold']), Paragraph("Honest, evidence-first reporting: No synthetic fallback data masquerading as real signals. Unmeasured inputs are explicitly identified.", styles['TableCell'])],
    ]
    t_meta = Table(meta_data, colWidths=[140, 392])
    t_meta.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), C_CARD_BG),
        ('BOX', (0,0), (-1,-1), 1, C_BORDER),
        ('INNERGRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('TOPPADDING', (0,0), (-1,-1), 3.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3.5),
        ('LEFTPADDING', (0,0), (-1,-1), 6),
        ('RIGHTPADDING', (0,0), (-1,-1), 6),
    ]))
    story.append(t_meta)
    story.append(Spacer(1, 10))

    exec_summary = (
        "<b>Executive Summary:</b> Modern retail supply chains frequently fail not from a lack of data, but from an "
        "execution disconnect between complex statistical forecasting engines and frontline procurement decision-makers. "
        "SANKET solves this friction by providing a unified, calm operational layer that transforms raw point-of-sale "
        "and ERP demand signals into validated, size-level purchase recommendations. Crucially, SANKET closes the last-mile "
        "gap by delivering a high-priority morning digest directly to business owners, buyers, and executives via WhatsApp at "
        "8:00 AM every business day. This document provides the complete, authoritative, and exhaustive screen-by-screen guide "
        "to every card, calculation, and operational interaction from sign-in to the WhatsApp digest."
    )
    story.append(Paragraph(exec_summary, styles['BodyJustify']))
    story.append(Spacer(1, 8))
    story.append(PageBreak())

    # ── TABLE OF CONTENTS ──
    story.append(Paragraph("Table of Contents", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    toc_data = [
        ("Chapter 1", "Executive Architecture & The End-to-End System Journey", "3"),
        ("Chapter 2", "Workspace Shell, Tenancy, Role Gates & Global Navigation", "5"),
        ("Chapter 3", "Executive & Operational Dashboards (Every Card Explained)", "8"),
        ("Chapter 4", "Procurement & Planning Engines: Buying Sheet & Decisions Queue (Live Populated Matrix)", "12"),
        ("Chapter 5", "Demand Forecasting Models & Hybrid Signal Intelligence", "18"),
        ("Chapter 6", "Stock, Catalogue & Shortage Intelligence (Live Product & SKU Detail Walkthrough)", "22"),
        ("Chapter 7", "Performance, Velocity & Strategic Measurement", "28"),
        ("Chapter 8", "Data Management, Ingestion Health & System Integrations", "31"),
        ("Chapter 9", "The WhatsApp Digest System: Deep-Dive Architecture & Operations", "35"),
        ("Chapter 10", "Workspace Governance, Security Settings & Subscriptions", "39"),
        ("Chapter 11", "Screen-by-Screen Exhaustive Card & Control Catalog", "42"),
        ("Chapter 12", "Technical Data Models, RLS Schemas & REST API Inventory", "46"),
        ("Chapter 13", "Operational FAQ & Comprehensive Terminology Glossary", "49"),
    ]
    t_rows = []
    for chap, title, pg in toc_data:
        p_chap = Paragraph(f"<b>{chap}</b>", styles['TableCellBold'])
        p_title = Paragraph(title, styles['TableCell'])
        p_pg = Paragraph(f"<b>Page {pg}</b>", ParagraphStyle(name='RAlign', fontName='SansBold', fontSize=7, alignment=2, textColor=C_PRIMARY))
        t_rows.append([p_chap, p_title, p_pg])
    t_toc = Table(t_rows, colWidths=[65, 400, 67])
    t_toc.setStyle(TableStyle([
        ('LINEBELOW', (0,0), (-1,-1), 0.5, colors.HexColor('#e2e8f0')),
        ('TOPPADDING', (0,0), (-1,-1), 3.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3.5),
    ]))
    story.append(t_toc)
    story.append(Spacer(1, 10))
    story.append(PageBreak())

    # ── CHAPTER 1 ──
    story.append(Paragraph("Chapter 1: Executive Architecture & The End-to-End System Journey", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET is engineered around a single operating principle: <b>Plan, not guess.</b> In enterprise retail, inventory decisions "
        "are often compromised by two opposing extremes: intuition-based guesswork that leads to massive stockouts and dead inventory, "
        "or overly academic ML tools that produce unreadable probability distributions without clear procurement orders.",
        styles['BodyJustify']
    ))
    story.append(Paragraph(
        "SANKET resolves this by creating a continuous, closed-loop pipeline that bridges data ingestion, automated machine learning, "
        "decision governance, and direct mobile execution:",
        styles['Body']
    ))
    story.append(Paragraph(
        "<b>1. Point-of-Sale & Ingestion Layer:</b> Raw transactions, stock receipts, and catalogue metadata flow into SANKET via "
        "real-time webhooks, direct database replication, Shopify connectors, or bulk CSV uploads.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>2. Data Quality & Quarantine:</b> The Ingestion Health Engine validates schema integrity, flags missing lead times, detects "
        "negative inventory anomalies, and isolates SKUs lacking the required 8 weeks of historical observations.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>3. Multi-Horizon Quantile Demand Forecasting:</b> Machine learning inference generates weekly expected sales demand (P50) "
        "accompanied by probabilistic risk bounds (P10 downside, P90 surge) over 30, 40, and 45-day horizons.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>4. Size-Curve & Broken-Size Stock Reconciliation:</b> The Buying Sheet engine reconciles forecast demand against available "
        "stock and existing on-order purchase orders, calculating precise net manufacturing units by Article, Color, and Size.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>5. Decision Governance & Action Queue:</b> Purchase orders are categorized by urgency, cover days, and revenue protected. "
        "Planners can review, modify, or accept orders with a single click, recording financial commitments to the ROI ledger.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>6. Frontline WhatsApp Morning Digest:</b> Every morning at 8:00 AM local time, SANKET's background worker packages "
        "approved orders and critical stockout alerts into a concise WhatsApp message delivered directly to the business owner and buyers.",
        styles['BulletText']
    ))
    story.append(Spacer(1, 5))
    story.append(callout_box(
        "The Iron Law of SANKET Forecasting: Synthetic fallback numbers are strictly forbidden. If a SKU lacks sufficient history "
        "(minimum 8 weekly observations), the system explicitly displays 'Forecast could not be generated: Insufficient history'. "
        "We never fabricate plausible numbers to fill an empty screen.",
        "INTEGRITY RULE: NO SYNTHETIC FALLBACKS"
    ))
    story.append(Spacer(1, 8))

    # ── CHAPTER 2 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 2: Workspace Shell, Tenancy, Role Gates & Global Navigation", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET operates as a hardened, multi-tenant enterprise application. The workspace shell wraps every functional screen "
        "with consistent navigation, strict tenancy scoping, and role-based feature gating.",
        styles['Body']
    ))
    
    story.append(render_figure(
        '01-login-screen-annotated.jpg',
        'SANKET Authentication Gateway (/login) showing tenant isolation parameters and access control.',
        [
            (1, 'Workspace Slug (#signin-workspace)'),
            (2, 'Email & Password Auth Inputs'),
            (3, 'Enterprise Security & Isolation Sidebar'),
            (4, 'Sign-In Submit & Recovery Links')
        ]
    ))
    
    story.append(Paragraph("<b>Tenancy Isolation via PostgreSQL Row-Level Security (RLS)</b>", styles['SecHeading']))
    story.append(Paragraph(
        "Data isolation in SANKET is enforced at the database kernel level rather than relying on application software filters. "
        "Every database session sets the PostgreSQL local configuration parameter <code>app.current_tenant_id</code> upon connection. "
        "Every table (products, skus, sales, forecasts, decisions, notifications) contains a Row-Level Security policy that restricts "
        "all SELECT, INSERT, UPDATE, and DELETE operations exclusively to rows matching that tenant ID. Superuser bypasses are strictly "
        "forbidden in application code.",
        styles['BodyJustify']
    ))
    
    story.append(Paragraph("<b>Role-Based Access Control (RBAC) Matrix</b>", styles['SecHeading']))
    rbac_data = [
        [Paragraph("<b>Role</b>", styles['TableHead']), Paragraph("<b>Permissions & Capabilities</b>", styles['TableHead']), Paragraph("<b>Access Scope</b>", styles['TableHead'])],
        [Paragraph("<b>OWNER</b>", styles['TableCellBold']), Paragraph("Full tenant authority: Billing, subscription changes, WhatsApp recipient config, decision approval, user invites, and data purge.", styles['TableCell']), Paragraph("All Screens & APIs", styles['TableCell'])],
        [Paragraph("<b>ADMIN</b>", styles['TableCellBold']), Paragraph("Operational governance: Connector setups, webhook endpoints, buying sheet exports, forecast regeneration, and data quality repair.", styles['TableCell']), Paragraph("All Workspace Routes", styles['TableCell'])],
        [Paragraph("<b>BUYER</b>", styles['TableCellBold']), Paragraph("Procurement focus: Review decision queue, accept recommendations, generate supplier drafts, export buying sheets, and inspect stock.", styles['TableCell']), Paragraph("Plan & Stock Routes", styles['TableCell'])],
        [Paragraph("<b>VIEWER</b>", styles['TableCellBold']), Paragraph("Read-only audit: View dashboards, review demand curves, and inspect inventory. Cannot accept orders or alter settings (e.g. Sandbox).", styles['TableCell']), Paragraph("Read-only Dashboards", styles['TableCell'])],
    ]
    t_rbac = Table(rbac_data, colWidths=[70, 342, 120])
    t_rbac.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_PRIMARY),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('TOPPADDING', (0,0), (-1,-1), 3.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 3.5),
        ('LEFTPADDING', (0,0), (-1,-1), 5),
        ('RIGHTPADDING', (0,0), (-1,-1), 5),
    ]))
    story.append(t_rbac)
    story.append(Spacer(1, 6))

    story.append(render_figure(
        '22-user-profile-annotated.jpg',
        'User Profile & Active Session Management (/workspace/profile).',
        [
            (1, 'Personal Credentials & Identity'),
            (2, 'Assigned Role & RBAC Capabilities'),
            (3, 'Multi-Device Session Controls'),
            (4, 'Audit Trail & Password Verification')
        ]
    ))

    # ── CHAPTER 3 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 3: Executive & Operational Dashboards (Every Card Explained)", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "Route: <code>/workspace</code>. The SANKET Dashboard (rendered by <code>PlanningBriefDashboard.tsx</code>) serves as the "
        "morning command center for inventory planners. It prioritizes actionable exceptions over passive charts.",
        styles['Body']
    ))

    story.append(render_figure(
        '02-dashboard-overview-annotated.jpg',
        'Executive Planning Brief Overview (/workspace) featuring the greeting header and Forecast Snapshot.',
        [
            (1, 'Workspace Header & Tenant Context'),
            (2, 'Planning Brief Header & Action Bar'),
            (3, 'Forecast Snapshot & Historical Curve'),
            (4, 'Quick Insights & Refresh Controls')
        ]
    ))

    story.append(card_detail(
        "Executive Planning Brief Greeting & Status Bar",
        "A real-time status header ('Good morning, Platform — your planning brief is ready') evaluating whether open order decisions require immediate human approval.",
        "When decisions are pending, surfaces an amber alert with the number of open orders. When clear, displays 'No open order decision currently requires approval'.",
        "Instant clarity in under 3 seconds on whether the supply chain requires intervention today.",
        "Calls decisionsApi.list(status='open', limit=20). If items exist, calculates total orders and units; otherwise confirms zero open items.",
        "Eliminates decision fatigue by confirming calm states and highlighting only actionable exceptions."
    ))

    story.append(card_detail(
        "Forecast Snapshot",
        "A dual-horizon visual demand graph displaying 84 days of recorded weekly historical sales alongside forward ML demand projections.",
        "Plots complete Monday-Sunday UTC weekly buckets. Shaded envelope visualizes P10 (downside) and P90 (surge) uncertainty bands around the median P50 estimate.",
        "Gives merchandisers visual proof of demand trajectory (accelerating, steady, or decaying) before placing purchase orders.",
        "Aggregates forecast run results across all active SKUs. If historical observations are fewer than 8 weeks, displays an explicit data requirement notice.",
        "Replaces crude spreadsheet averages with probabilistic statistical baselines."
    ))

    story.append(render_figure(
        '03-dashboard-widgets-annotated.jpg',
        'Operational Dashboard Widgets showing Best Sellers, WhatsApp Status Card, and Inventory Snapshot.',
        [
            (1, 'Best Selling Products (By Volume)'),
            (2, 'WhatsApp Digest Status Widget'),
            (3, 'Inventory Snapshot & Coverage Tiers'),
            (4, 'AI Supplier Communication Drafts')
        ]
    ))

    story.append(card_detail(
        "Best Selling Products",
        "Ranked leaderboard of the top 5 articles by total units sold before returns across selected historical periods.",
        "Dropdown switches dynamically between 'Today', 'This week', 'This month', 'This year', and 'All time'. Re-queries sales analytics instantly.",
        "Identifies core revenue-generating articles that must never experience a stockout.",
        "Executes salesAnalyticsApi.topProducts(period, 5), aggregating historical sales line items by parent product ID.",
        "Ensures procurement capital is prioritized for high-velocity styles."
    ))

    story.append(card_detail(
        "WhatsApp Digest Status Widget (WhatsAppStatus.tsx)",
        "Live operational readiness monitor displaying the current status of the automated morning WhatsApp brief.",
        "Evaluates 5 readiness criteria: (1) Notification master toggle enabled, (2) Configured recipient numbers, (3) Valid provider API token, (4) Scheduled hour match, (5) Pending actionable purchase recommendations.",
        "Provides executive peace of mind that buyers and managers will receive their mobile brief at 8:00 AM.",
        "Queries tenant.settings['notifications']['whatsapp'] and inspects whatsapp_last_sent_on to enforce once-per-day idempotency.",
        "Prevents communication failures by making missing credentials or zero recipients visible on the main dashboard."
    ))

    story.append(card_detail(
        "Stockout Risk Indicator (Open items at or below lead time)",
        "Critical warning tile flagging SKUs whose inventory cover duration is less than or equal to supplier replenishment lead time.",
        "Calculates days_of_cover <= lead_time_days. Shows count in bold crimson alert styling.",
        "Warns of irreversible stockouts where supplier replenishment will arrive after stock is completely exhausted.",
        "Filters active inventory records where available stock divided by daily run-rate is within the vendor lead-time window.",
        "Triggers immediate expedited procurement or air-freight decisions."
    ))

    # ── CHAPTER 4 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 4: Procurement & Planning Engines: Buying Sheet & Decisions Queue", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "The transition from demand forecasts to factory purchase orders is where retail margin is either protected or destroyed. "
        "SANKET features two dedicated procurement engines: the <b>Daily Buying Sheet</b> and the <b>Decision Center</b>.",
        styles['Body']
    ))

    story.append(render_figure(
        '04-buying-sheet-annotated.jpg',
        'Buying Sheet Overview & Horizon Selection (/workspace/buying-sheet).',
        [
            (1, 'Procurement Header & Daily Meta'),
            (2, 'Net to Produce Calculation Rule'),
            (3, 'Horizon Toggle (30/40/45 Days)'),
            (4, 'Excel & CSV Export CTAs')
        ]
    ))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        'user-buyingsheet-active-top-annotated.jpg',
        'Live Populated Buying Sheet (Swecha Fashions) showing Winning (12) items and 45-day Net to Produce calculations.',
        [
            (1, 'Winning Product Tiers (12 Items)'),
            (2, 'Reconciliation Matrix (Sales/Stock/Forecast)'),
            (3, 'Net to Produce (506 units / 120 on order)'),
            (4, 'Horizon Toggle (45 Days Active)')
        ]
    ))

    story.append(Paragraph("<b>The Broken-Size Crisis in Retail & Mathematical Net to Produce</b>", styles['SecHeading']))
    story.append(Paragraph(
        "In apparel and footwear, inventory cannot be treated as an aggregate number. An article may show 1,000 units on hand, "
        "creating an illusion of healthy stock. However, if all 1,000 units are Size S and XXL while core sizes M and L are sold out, "
        "customers cannot buy and revenue is lost. SANKET terms this a <b>Broken Size</b>. Stock on order lowers the net quantity "
        "to produce, but does <i>not</i> clear a broken size gap until physical stock is received.",
        styles['BodyJustify']
    ))

    story.append(callout_box(
        "THE GOLDEN REPLENISHMENT FORMULA:\n"
        "Net to Produce = Forecast Demand − Current Stock − Stock on Order\n\n"
        "Live Case: Malabar Combed Cotton Crew Neck Tee (Charcoal Black):\n"
        "• Sold / Month: 1,120 units | Current Stock: 895 units | 45-Day Forecast: 1,521 units\n"
        "• On Order: 120 units\n"
        "• Net to Produce = 1,521 − 895 − 120 = 506 units.\n\n"
        "Notice in the live screenshot: '36 SKUs lack size or colour. Their units are included under \"Not specified\".' "
        "SANKET explicitly isolates unassigned variants to ensure factory manufacturing orders are accurately sized.",
        "LIVE MATHEMATICAL SPECIFICATION: NET TO PRODUCE"
    ))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        'user-buyingsheet-active-scroll-annotated.jpg',
        'Live Multi-Category Buying Sheet displaying linen shirts and selvedge denim jeans production balancing.',
        [
            (1, 'VV-SH-IND Sanganeri Linen Shirt Row'),
            (2, 'DD-JN-SLM-3 Stretch Selvedge Denim Row'),
            (3, 'Net Orders (277u Sanganeri Linen Shirt)'),
            (4, 'Net Orders (133u Selvedge Slim Jeans)')
        ]
    ))

    story.append(Paragraph("<b>Multi-Article Procurement Balancing Analysis</b>", styles['SecHeading']))
    story.append(Paragraph(
        "The live populated view demonstrates multi-article production balancing across distinct apparel categories:",
        styles['Body']
    ))
    story.append(Paragraph(
        "• <b>VV-SH-IND (Indigo Sanganeri Block Print Linen Shirt):</b> Monthly sales run-rate is 707 units. Physical inventory is 626 units. "
        "The 45-day forecast demands 1,003 units. With 100 units already in factory production ('100 on order'), Net to Produce evaluates to: "
        "<code>1,003 − 626 − 100 = 277 units</code>.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "• <b>DD-JN-SLM-3 (Ahmedabad Stretch Selvedge Slim Tapered Jeans):</b> Monthly sales rate is 705 units. Physical stock is 666 units. "
        "45-day forecast demands 919 units. With 120 units on order, Net to Produce evaluates to: "
        "<code>919 − 666 − 120 = 133 units</code>.",
        styles['BulletText']
    ))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        '05-decisions-engine-annotated.jpg',
        'Decision Center & Recommendation Queue (/workspace/decisions) showing urgency sorting and order approvals.',
        [
            (1, 'Decision Engine Header & Recompute'),
            (2, 'Status Filter (Open / Accepted / Dismissed)'),
            (3, 'Priority Sort (Urgency / Cover / Revenue)'),
            (4, 'Recommendation Cards & Order Actions')
        ]
    ))

    story.append(card_detail(
        "Decision Recommendation Queue",
        "A prioritized queue of specific, actionable purchase orders generated by the recommendation engine.",
        "Planners can sort by Urgency, Cover Left, or Revenue Protected. Clicking 'Accept' logs the decision to the ROI Ledger and triggers a supplier PO draft; clicking 'Dismiss' removes it with a required audit reason.",
        "Transforms abstract data into a clear 'order this quantity today' action.",
        "Executes recommendation logic combining P50 demand, supplier lead time, supplier MOQ, and service level targets (0.95-0.99).",
        "Prevents over-ordering and under-ordering by bounding every PO by mathematically optimized safety buffers."
    ))

    # ── CHAPTER 5 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 5: Demand Forecasting Models & Hybrid Signal Intelligence", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET's forecasting core combines historical machine learning models with external real-time trend signals. "
        "The system strictly separates baseline projections from exploratory what-if simulations.",
        styles['Body']
    ))

    story.append(render_figure(
        '06-forecasts-engine-annotated.jpg',
        'Demand Forecasting Engine (/workspace/forecasts) showing weekly demand bands and quantile envelopes.',
        [
            (1, 'Forecast Model Selector & Baseline'),
            (2, 'Weekly Observation Horizon Grid'),
            (3, 'Quantile Demand Bands (P10/P50/P90)'),
            (4, 'Run Status & Generation Ledger')
        ]
    ))

    story.append(Paragraph("<b>Quantile Distribution Breakdown</b>", styles['SecHeading']))
    story.append(Paragraph(
        "Traditional forecasting provides a single 'point estimate' (e.g. 50 units), which conceals real-world variance. "
        "SANKET outputs three distinct probabilistic quantiles:",
        styles['Body']
    ))
    story.append(Paragraph("• <b>P10 (Optimistic Downside / Conservative Buffer):</b> The 10th percentile demand estimate. 90% of outcomes will exceed this level. Used to establish firm minimum purchase quantities.", styles['BulletText']))
    story.append(Paragraph("• <b>P50 (Median Expected Demand):</b> The 50th percentile baseline estimate. Serves as the primary driver for standard inventory reorder calculations.", styles['BulletText']))
    story.append(Paragraph("• <b>P90 (High-Demand Surge):</b> The 90th percentile ceiling estimate. Only 10% of outcomes will exceed this level. Used by merchandisers to stress-test supplier capacity and peak season buffers.", styles['BulletText']))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        '07-hybrid-forecasts-annotated.jpg',
        'Hybrid Forecasts & External Trend Overlays (/workspace/forecasts/hybrid).',
        [
            (1, 'Hybrid Scenario Builder Controls'),
            (2, 'Macro Trend & External Signal Overlays'),
            (3, 'Seasonal Event & Weather Multipliers'),
            (4, 'Baseline vs. Uplift Demand Comparison')
        ]
    ))

    story.append(card_detail(
        "Hybrid Forecast Scenario Builder",
        "An exploratory simulation engine allowing planners to layer real-world shocks (festivals, social search surges, weather anomalies) onto the ML baseline.",
        "Planners select uplift factors (e.g. +25% Diwali surge, +15% monsoon weather impact). The engine recalculates projected units and reveals required stock buffers.",
        "Enables proactive preparation for external events rather than reacting after stock is depleted.",
        "Combines baseline model inference with external signal weights using Bayesian structural time-series adjustments.",
        "Protects margins during volatile retail seasons."
    ))

    # ── CHAPTER 6 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 6: Stock, Catalogue & Shortage Intelligence", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "Complete catalogue visibility is the foundation of SANKET. Products group styles, while SKUs represent individual "
        "sellable units with distinct barcodes, sizes, colors, and supplier economics.",
        styles['Body']
    ))

    story.append(render_figure(
        'user-product-detail-populated-annotated.jpg',
        'Live Product Detail Screen: Kalamkari Wrap-Front Cotton A-Line Sundress by DeccanLoom (Swecha Fashions).',
        [
            (1, 'Active SKU Variants (3 Active Sizes)'),
            (2, 'Kalamkari Wrap-Front Dress Identity'),
            (3, 'Average Gross Margin Rollup (59.3%)'),
            (4, 'Total Safety Stock Buffer (16 Units)')
        ]
    ))

    story.append(render_figure(
        'user-product-detail-header-annotated.jpg',
        'Product Detail Header & Governance Actions showing active status, external ERP ID, and delete guard.',
        [
            (1, 'DeccanLoom Brand Classification'),
            (2, 'External ERP Identifier (PROD-012)'),
            (3, 'Active Style Status Badge'),
            (4, 'Protected Delete & Deactivate Action')
        ]
    ))

    story.append(card_detail(
        "Product Detail Summary Rollups & Variant Economics",
        "A style-level intelligence hub aggregating SKU variants under a parent product.",
        "Surfaces 4 key KPI rollup cards: (1) SKUs: 3 active, (2) Average Margin: 59.3% (all 3 variants priced), (3) Average Lead Time: 9 days, (4) Total Safety Stock: 16 units across sizes.",
        "Provides immediate clarity on whether the style meets brand margin targets and lead-time constraints.",
        "Rolls up individual SKU database records under foreign key product_id = '313aa9c7-cb5a-44a0-8d2d-73bc321e888a'.",
        "Prevents launching articles with unviable supplier lead times or sub-par margins."
    ))

    story.append(render_figure(
        'user-sku-detail-keyfigures-annotated.jpg',
        'Live SKU Detail Screen: VV-TS-POL-XL (Size XL) showing 8 recorded unit economics and buffer figure cards.',
        [
            (1, 'Unit Cost: ₹320 Recorded Acquisition'),
            (2, 'SKU Identity: VV-TS-POL-XL (Size XL)'),
            (3, 'Gross Margin Ratio: 59.9%'),
            (4, 'Supplier Lead Time: 7 Days')
        ]
    ))

    story.append(card_detail(
        "SKU Key Figures & Automated Reorder Parameters",
        "The definitive variant record governing unit financial acquisition and algorithmic replenishment triggers.",
        "Displays 8 recorded figure tiles: (1) Unit Cost: ₹320, (2) Selling Price: ₹799, (3) Gross Margin: 59.9% ((799-320)/799), (4) Lead Time: 7 days, (5) Min. Order Qty (MOQ): 50 units, (6) Safety Stock: 8 units buffer, (7) Reorder Point (ROP): 20 units.",
        "Provides the exact mathematical constraints that feed the daily replenishment engine.",
        "Stored in the skus table, establishing hard operational bounds so purchasing algorithms never generate unviable order sizes.",
        "Guarantees that reorder points trigger replenishment before physical safety stock is breached."
    ))

    story.append(render_figure(
        '09-skus-catalog-annotated.jpg',
        'SKU Master Catalogue & Variant Economics (/workspace/skus).',
        [
            (1, 'SKU Variant Readiness Metrics'),
            (2, 'Variant Master Table & Barcodes'),
            (3, 'Unit Economics (Cost, Price, Margin)'),
            (4, 'Lead Times & Buffer Quantities')
        ]
    ))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        '08-products-catalog-annotated.jpg',
        'Products Master Catalogue (/workspace/products) displaying metric tiles, filter bars, and product cards.',
        [
            (1, 'Product Catalogue KPI Metrics'),
            (2, 'Catalogue Filters (Search/Status/Category)'),
            (3, 'Grid vs. List View Toggle'),
            (4, 'Unified Ingestion & New Product Action')
        ]
    ))

    story.append(render_figure(
        '23-product-import-modal-annotated.jpg',
        'Unified Product Ingestion & Bulk CSV Import Dialog (/workspace/products).',
        [
            (1, 'Single vs. Bulk CSV Segmented Mode Tabs'),
            (2, 'Sample Product CSV Template Download'),
            (3, 'Drag-and-Drop File Upload Dropzone'),
            (4, 'Schema Validation & Import Confirmation')
        ]
    ))

    story.append(render_figure(
        '10-inventory-management-annotated.jpg',
        'Inventory Management Matrix (/workspace/inventory) showing on-hand, reserved, and warehouse distribution.',
        [
            (1, 'Inventory Position KPI Summary'),
            (2, 'Risk Classification (Critical/Low/Overstock)'),
            (3, 'Stock Coverage & Days of Cover Matrix'),
            (4, 'Multi-Location Warehouse Allocation')
        ]
    ))

    story.append(render_figure(
        '11-shortage-alerts-annotated.jpg',
        'Shortage & Stockout Alerts (/workspace/alerts) predicting days of cover remaining and lost sales exposure.',
        [
            (1, 'Shortage Severity Classifications'),
            (2, 'Stockout Risk Projection Timelines'),
            (3, 'Lost Sales Exposure Calculator'),
            (4, 'Emergency Replenishment PO Action')
        ]
    ))

    # ── CHAPTER 7 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 7: Performance, Velocity & Strategic Measurement", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET separates raw sales activity into strategic velocity tiers and audited financial ROI. The platform tracks "
        "whether inventory investments actually produced measurable cash savings and avoided lost revenue.",
        styles['Body']
    ))

    story.append(render_figure(
        '12-trend-analysis-annotated.jpg',
        'Trend Analysis Dashboard (/workspace/trends) detailing category search velocity and fabric momentum.',
        [
            (1, 'Industry Category Macro Trends'),
            (2, 'Sentiment & Social Search Velocity'),
            (3, 'Color & Fabric Velocity Matrix'),
            (4, 'Cross-Category Trend Correlations')
        ]
    ))

    story.append(render_figure(
        '13-sales-analytics-annotated.jpg',
        'Sales Analytics & Velocity Tiers (/workspace/sales-analytics) with UTC calendar aggregations.',
        [
            (1, 'Gross Sales, Units & Returns Metrics'),
            (2, 'Weekly Calendar Sales Aggregations'),
            (3, 'Channel & Branch Performance Split'),
            (4, 'SKU Velocity Tiers (Winning/Moderate/Slow)')
        ]
    ))

    story.append(render_figure(
        '14-roi-dashboard-annotated.jpg',
        'Financial ROI & Impact Dashboard (/workspace/roi) showing capital efficiency and audited evidence.',
        [
            (1, 'Capital Efficiency & ROI Lift Gauges'),
            (2, 'Stockout Loss Avoided Valuation'),
            (3, 'Carrying Cost Reduction Ledger'),
            (4, 'Observed vs. Modeled Outcome Tracker')
        ]
    ))

    story.append(card_detail(
        "ROI Evidence Ledger",
        "An immutable audit log recording financial value across three distinct tiers: (1) Open Opportunity, (2) Modeled Estimates at Decision Acceptance, and (3) Observed Post-Replenishment Evidence.",
        "Accepting a recommendation records a modeled estimate. When subsequent sales occur, the ledger records real observed evidence.",
        "Gives CFOs and leadership transparent proof of platform ROI without conflating estimates with cash.",
        "Stored in the roi_ledger table, tracking decision_id, accepted_quantity, modeled_revenue_protected, and observed_revenue.",
        "Provides ironclad accountability for automated procurement decisions."
    ))

    # ── CHAPTER 8 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 8: Data Management, Ingestion Health & System Integrations", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "Garbage in equals garbage out. SANKET's Data Quality engine and Integrations Hub ensure incoming signals are healthy, "
        "complete, and properly attributed before models run.",
        styles['Body']
    ))

    story.append(render_figure(
        '15-data-quality-annotated.jpg',
        'Data Quality & Ingestion Health Engine (/workspace/data-quality) highlighting completeness scores.',
        [
            (1, 'Overall Ingestion Health Score'),
            (2, 'Missing Attributes & Lead-Time Audit'),
            (3, 'Negative Stock & Anomaly Detection'),
            (4, 'One-Click Data Remediation Actions')
        ]
    ))

    story.append(render_figure(
        '16-integrations-hub-annotated.jpg',
        'Integrations Hub (/workspace/integrations) displaying ERP, Shopify, POS, and database connectors.',
        [
            (1, 'ERP & E-Commerce Connector Cards'),
            (2, 'Real-Time Sync Status & Health Latency'),
            (3, 'Encrypted Credential & API Token Vault'),
            (4, 'New Integration Configuration Wizard')
        ]
    ))

    story.append(render_figure(
        '21-webhooks-stream-annotated.jpg',
        'Real-Time Webhooks Infrastructure (/workspace/webhooks) with delivery inspector and signing keys.',
        [
            (1, 'Active Webhook Subscription Endpoints'),
            (2, 'HMAC Signing Secret Key Vault'),
            (3, 'Real-Time Delivery Inspector & Payload Trace'),
            (4, 'Retry Mechanics & Failed Event Replay')
        ]
    ))

    story.append(render_figure(
        '24-webhook-create-modal-annotated.jpg',
        'Webhook Endpoint Creation Modal (/workspace/webhooks).',
        [
            (1, 'HTTPS Endpoint URL Validation Input'),
            (2, 'Event Subscriptions Selection Checkboxes'),
            (3, 'Environment Tag & Description Metadata'),
            (4, 'Endpoint Registration & Secret Generation')
        ]
    ))

    # ── CHAPTER 9 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 9: The WhatsApp Digest System: Deep-Dive Architecture & Operations", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "Route: <code>/workspace/notifications</code>. The WhatsApp Digest is SANKET's signature executive capability. "
        "It delivers a clean, high-priority summary of today's replenishment requirements directly to mobile devices.",
        styles['Body']
    ))

    story.append(render_figure(
        '17-whatsapp-digest-annotated.jpg',
        'WhatsApp Digest Configuration (/workspace/notifications) showing recipient management and dispatch tuning.',
        [
            (1, 'Live WhatsApp Delivery Status Banner'),
            (2, 'Recipient Numbers (+91 Normalization)'),
            (3, 'Daily Dispatch Hour & Quiet Period'),
            (4, 'Confidence & Item Limit Sliders')
        ]
    ))

    story.append(Paragraph("<b>End-to-End WhatsApp Architectural Pipeline</b>", styles['SecHeading']))
    story.append(Paragraph(
        "The WhatsApp notification pipeline executes autonomously through the following sequence:",
        styles['Body']
    ))
    story.append(Paragraph(
        "<b>1. Background Worker Scheduler:</b> The Celery/Arq worker (<code>backend/app/workers/whatsapp_digest.py</code>) executes "
        "every hour. It discovers active tenants whose configured send hour matches the current local time in their specified timezone "
        "(e.g. <code>08:00 Asia/Kolkata</code>).",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>2. Date-Stamp Idempotency Suppression:</b> The worker checks <code>tenant.settings['notifications']['whatsapp_last_sent_on']</code>. "
        "If the date matches today's date in the tenant timezone, the job terminates immediately, ensuring messages are never sent twice.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>3. Candidate Filtering & Thresholding:</b> The service queries open recommendations, filtering by <code>confidence_score >= minimum_confidence</code> "
        "(default 50%). If zero recommendations meet the threshold and no critical shortage alerts exist, dispatch is gracefully skipped.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>4. Recipient Normalization:</b> Recipient phone numbers are sanitized into strict international E.164 format. "
        "For Indian numbers, SANKET automatically strips spaces, dashes, leading zeros, and prepends <code>+91</code>.",
        styles['BulletText']
    ))
    story.append(Paragraph(
        "<b>5. Message Rendering & Provider Dispatch:</b> Formats the message body within WhatsApp's character envelope and dispatches "
        "via Meta WhatsApp Cloud API or Twilio WhatsApp API. Updates delivery audit timestamps in PostgreSQL.",
        styles['BulletText']
    ))
    story.append(Spacer(1, 6))

    story.append(render_figure(
        '18-whatsapp-preview-email-annotated.jpg',
        'Live WhatsApp Message Preview Bubble & Buying Sheet Email Configuration (/workspace/notifications).',
        [
            (1, 'Exact Mobile WhatsApp Message Preview'),
            (2, 'Character Budget Counter (213 Chars)'),
            (3, 'Daily Buying Sheet Email Dispatch Config'),
            (4, 'SMTP Server Status & Send Audit Trail')
        ]
    ))

    story.append(Paragraph("<b>Live Message Copy Breakdown (Exact Production Text)</b>", styles['SecHeading']))
    story.append(Paragraph(
        "The screenshot demonstrates the exact live message rendered by SANKET's notification engine:",
        styles['Body']
    ))
    msg_box = (
        "Good morning, SANKET Dev Tenant.\n\n"
        "No purchase recommendations above the confidence threshold today.\n"
        "Review demand and stock coverage in SANKET; an empty queue does not establish that stock is sufficient.\n\n"
        "— SANKET"
    )
    story.append(Paragraph(f"<pre>{esc(msg_box)}</pre>", styles['CodeBlock']))
    story.append(Paragraph(
        "When active recommendations exist, SANKET dynamically populates the top PO orders: Article title, size breakdown, "
        "required units, unit cost, and total value in ₹, followed by critical stockout warnings and an interactive confirmation prompt.",
        styles['BodyJustify']
    ))
    story.append(Spacer(1, 5))

    story.append(card_detail(
        "Companion Daily Buying Sheet Email",
        "Automated daily email distribution sending the finalized Excel procurement sheet directly to procurement teams.",
        "Executes at the configured hour (e.g. 08:00 Asia/Kolkata). Dispatches to up to 5 comma-separated email addresses. If the sheet cannot be generated, dispatches an email explaining the exact missing data prerequisites.",
        "Allows external vendors and warehouse managers to receive today's work orders without needing direct software login credentials.",
        "Calls backend/app/workers/buying_sheet_send.py using tenant-configured SMTP credentials.",
        "Bridges digital planning with physical factory floor production."
    ))

    # ── CHAPTER 10 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 10: Workspace Governance, Security Settings & Subscriptions", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET includes comprehensive enterprise administration controls covering tenant vertical configuration, "
        "data privacy boundaries, and subscription quota enforcement.",
        styles['Body']
    ))

    story.append(render_figure(
        '19-workspace-settings-annotated.jpg',
        'Workspace Settings & Governance (/workspace/settings) with industry configuration and security controls.',
        [
            (1, 'Organization & Workspace Tenancy Profile'),
            (2, 'Industry Scope Toggle (Fashion, Pharma, etc.)'),
            (3, 'Team Members & Role-Based Permissions'),
            (4, 'AI Assistance & Privacy Policy Bounds')
        ]
    ))

    story.append(render_figure(
        '20-billing-subscriptions-annotated.jpg',
        'Billing, Quotas & Subscriptions (/workspace/billing) showing active tiers and Razorpay gateway integration.',
        [
            (1, 'Current Subscription Plan & Invoicing'),
            (2, 'SKU Tracking Quota & Monthly Usage Meters'),
            (3, 'Payment Gateway Checkout Integration'),
            (4, 'Historical Payment Invoices & Receipts')
        ]
    ))

    story.append(card_detail(
        "Subscription & Quota Management",
        "Tracks subscription status (Active, Trial, Past Due) and enforces resource limits on active SKUs and monthly forecast runs.",
        "Meters usage in real time. Warns operators when reaching 90% of tracked SKU allocations.",
        "Transparent billing visibility preventing unexpected operational disruptions.",
        "Integrated with Razorpay API using secure test/live webhook synchronization.",
        "Protects platform stability by capping resource-intensive ML training runs."
    ))

    # ── CHAPTER 11 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 11: Screen-by-Screen Exhaustive Card & Control Catalog", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "This master reference catalog lists every card, interactive control, and operational state across all application routes:",
        styles['Body']
    ))

    cat_data = [
        [Paragraph("<b>Screen Route</b>", styles['TableHead']), Paragraph("<b>Card / Component</b>", styles['TableHead']), Paragraph("<b>Key Interactive Controls</b>", styles['TableHead']), Paragraph("<b>Customer & Business Outcome</b>", styles['TableHead'])],
        [Paragraph("/login", styles['TableCellBold']), Paragraph("Sign In Card", styles['TableCell']), Paragraph("Workspace input, Email, Password, Show Password, Sign in button", styles['TableCell']), Paragraph("Secure tenant authentication into planning workspace.", styles['TableCell'])],
        [Paragraph("/workspace", styles['TableCellBold']), Paragraph("Planning Brief Header", styles['TableCell']), Paragraph("Refresh brief button, View latest insights CTA", styles['TableCell']), Paragraph("Daily situational awareness; surfaces open decisions.", styles['TableCell'])],
        [Paragraph("/workspace", styles['TableCellBold']), Paragraph("Forecast Snapshot", styles['TableCell']), Paragraph("Open forecast link, Weekly hover tooltips, P10-P90 toggle", styles['TableCell']), Paragraph("Compares past sales with future predicted demand.", styles['TableCell'])],
        [Paragraph("/workspace", styles['TableCellBold']), Paragraph("Best Selling Products", styles['TableCell']), Paragraph("Period dropdown (Today, Week, Month, Year, All time)", styles['TableCell']), Paragraph("Identifies top 5 revenue articles by unit volume.", styles['TableCell'])],
        [Paragraph("/workspace", styles['TableCellBold']), Paragraph("WhatsApp Status", styles['TableCell']), Paragraph("Readiness checklist, Send test digest, Configure link", styles['TableCell']), Paragraph("Confirms automated mobile delivery is primed for 8 AM.", styles['TableCell'])],
        [Paragraph("/workspace", styles['TableCellBold']), Paragraph("Stockout Risk", styles['TableCell']), Paragraph("Filter critical items, Open recommendations queue link", styles['TableCell']), Paragraph("Flags SKUs where cover is less than supplier lead time.", styles['TableCell'])],
        [Paragraph("/workspace/buying-sheet", styles['TableCellBold']), Paragraph("Procurement Matrix", styles['TableCell']), Paragraph("Horizon selector (30/40/45 Days), CSV export, Excel (.xlsx) export", styles['TableCell']), Paragraph("Generates factory work orders with broken-size fixes.", styles['TableCell'])],
        [Paragraph("/workspace/decisions", styles['TableCellBold']), Paragraph("Recommendation Queue", styles['TableCell']), Paragraph("Tabs (Open, Accepted, Dismissed), Sort dropdown, Accept/Dismiss", styles['TableCell']), Paragraph("Validates PO orders and logs commitments to ROI ledger.", styles['TableCell'])],
        [Paragraph("/workspace/forecasts", styles['TableCellBold']), Paragraph("Demand Forecast Model", styles['TableCell']), Paragraph("Model selector, Horizon slider, Quantile confidence bands", styles['TableCell']), Paragraph("Statistical demand baselines preventing blind reordering.", styles['TableCell'])],
        [Paragraph("/workspace/forecasts/hybrid", styles['TableCellBold']), Paragraph("Hybrid Scenarios", styles['TableCell']), Paragraph("Uplift factor sliders, Festival toggles, Weather shock index", styles['TableCell']), Paragraph("Simulates macro retail shocks on forward inventory.", styles['TableCell'])],
        [Paragraph("/workspace/products", styles['TableCellBold']), Paragraph("Products Catalog", styles['TableCell']), Paragraph("Search input, Status filter, Category filter, Grid/List toggle", styles['TableCell']), Paragraph("Complete style management across the organization.", styles['TableCell'])],
        [Paragraph("/workspace/products/:id", styles['TableCellBold']), Paragraph("Product Detail Summary", styles['TableCell']), Paragraph("Back button, Delete style, 4 KPI cards, Variant table by size", styles['TableCell']), Paragraph("DeccanLoom Kalamkari Sundress style rollups & variant buffers.", styles['TableCell'])],
        [Paragraph("/workspace/skus", styles['TableCellBold']), Paragraph("SKUs Variant Master", styles['TableCell']), Paragraph("Variant search, Price/Cost inline editor, Lead-time editor", styles['TableCell']), Paragraph("Tracks unit margins, barcodes, and supplier parameters.", styles['TableCell'])],
        [Paragraph("/workspace/skus/:id", styles['TableCellBold']), Paragraph("SKU Detail Key Figures", styles['TableCell']), Paragraph("Deactivate, Delete, 8 KPI cards: Cost, Price, Margin, Lead Time, MOQ, Safety Stock, ROP", styles['TableCell']), Paragraph("VV-TS-POL-XL unit economics (₹320 cost, ₹799 price, 59.9% margin).", styles['TableCell'])],
        [Paragraph("/workspace/inventory", styles['TableCellBold']), Paragraph("Inventory Positions", styles['TableCell']), Paragraph("Filter tabs (At risk, Overstock, All), Location filter", styles['TableCell']), Paragraph("Reconciles physical on-hand stock with customer reservations.", styles['TableCell'])],
        [Paragraph("/workspace/alerts", styles['TableCellBold']), Paragraph("Shortage Alerts", styles['TableCell']), Paragraph("Severity filters (Critical, High, Medium), Expedite action", styles['TableCell']), Paragraph("Prevents catastrophic stockouts before shelves empty.", styles['TableCell'])],
        [Paragraph("/workspace/trends", styles['TableCellBold']), Paragraph("Trend Analysis", styles['TableCell']), Paragraph("Category velocity cards, Fabric rankings, Color popularity", styles['TableCell']), Paragraph("Aligns design and procurement with consumer demand shifts.", styles['TableCell'])],
        [Paragraph("/workspace/sales-analytics", styles['TableCellBold']), Paragraph("Sales Performance", styles['TableCell']), Paragraph("Date range picker, Channel selector, Velocity tier breakdown", styles['TableCell']), Paragraph("Isolates winning core articles from slow-moving deadstock.", styles['TableCell'])],
        [Paragraph("/workspace/roi", styles['TableCellBold']), Paragraph("ROI Dashboard", styles['TableCell']), Paragraph("Opportunity vs Approved vs Observed toggles, Export report", styles['TableCell']), Paragraph("Quantifies cash released and stockout revenue protected.", styles['TableCell'])],
        [Paragraph("/workspace/data-quality", styles['TableCellBold']), Paragraph("Ingestion Health", styles['TableCell']), Paragraph("Remediate data button, Null checks audit, Anomaly log", styles['TableCell']), Paragraph("Guarantees forecasting models receive clean inputs.", styles['TableCell'])],
        [Paragraph("/workspace/integrations", styles['TableCellBold']), Paragraph("Integrations Hub", styles['TableCell']), Paragraph("Connector configuration cards, Sync frequency, API keys", styles['TableCell']), Paragraph("Automates real-time data sync with Shopify, ERP, and POS.", styles['TableCell'])],
        [Paragraph("/workspace/notifications", styles['TableCellBold']), Paragraph("WhatsApp Digest", styles['TableCell']), Paragraph("Phone input, Send toggle, Hour dropdown, Confidence slider", styles['TableCell']), Paragraph("Configures automated daily executive mobile briefings.", styles['TableCell'])],
        [Paragraph("/workspace/notifications", styles['TableCellBold']), Paragraph("Buying Sheet Email", styles['TableCell']), Paragraph("Recipients input, Local send hour, SMTP credentials test", styles['TableCell']), Paragraph("Automates daily Excel dispatch directly to suppliers/buyers.", styles['TableCell'])],
        [Paragraph("/workspace/settings", styles['TableCellBold']), Paragraph("Workspace Settings", styles['TableCell']), Paragraph("Industry vertical dropdown, User role invites, AI privacy switch", styles['TableCell']), Paragraph("Enforces tenancy isolation and role-based permissions.", styles['TableCell'])],
        [Paragraph("/workspace/billing", styles['TableCellBold']), Paragraph("Billing & Quotas", styles['TableCell']), Paragraph("Plan selection, Razorpay checkout button, Invoices list", styles['TableCell']), Paragraph("Manages subscription tiers, active SKU caps, and receipts.", styles['TableCell'])],
        [Paragraph("/workspace/webhooks", styles['TableCellBold']), Paragraph("Webhooks Stream", styles['TableCell']), Paragraph("Add endpoint modal, Event checkboxes, Signing secret copy", styles['TableCell']), Paragraph("Real-time outbound event streaming for IT integration.", styles['TableCell'])],
    ]
    t_cat = Table(cat_data, colWidths=[80, 110, 150, 192])
    t_cat.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_PRIMARY),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('TOPPADDING', (0,0), (-1,-1), 2.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 2.5),
        ('LEFTPADDING', (0,0), (-1,-1), 3.5),
        ('RIGHTPADDING', (0,0), (-1,-1), 3.5),
    ]))
    story.append(t_cat)
    story.append(Spacer(1, 8))

    # ── CHAPTER 12 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 12: Technical Data Models, RLS Schemas & REST API Inventory", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    story.append(Paragraph(
        "SANKET's backend is implemented in Python 3.11+ using FastAPI, SQLAlchemy 2.0 asyncpg, Alembic migrations, and PostgreSQL. "
        "The primary data entities and REST API endpoints are detailed below.",
        styles['Body']
    ))
    story.append(Paragraph("<b>Core Database Entities & Schema Mapping</b>", styles['SecHeading']))
    entities_data = [
        [Paragraph("<b>Table Name</b>", styles['TableHead']), Paragraph("<b>Key Attributes & Types</b>", styles['TableHead']), Paragraph("<b>Tenancy & Relational Role</b>", styles['TableHead'])],
        [Paragraph("tenants", styles['TableCellBold']), Paragraph("id (UUID), slug, display_name, active_industry, tier, settings (JSONB)", styles['TableCell']), Paragraph("Root tenant entity. settings stores notification config.", styles['TableCell'])],
        [Paragraph("users", styles['TableCellBold']), Paragraph("id, tenant_id, email, role (owner/admin/buyer/viewer), password_hash", styles['TableCell']), Paragraph("RLS scoped. Unique on (tenant_id, email).", styles['TableCell'])],
        [Paragraph("products", styles['TableCellBold']), Paragraph("id, tenant_id, name, category, brand, target_season, is_active", styles['TableCell']), Paragraph("RLS scoped. Parent container for SKU variants.", styles['TableCell'])],
        [Paragraph("skus", styles['TableCellBold']), Paragraph("id, tenant_id, product_id, sku_code, size, color, cost, price, lead_time", styles['TableCell']), Paragraph("RLS scoped. Core variant record with unit economics.", styles['TableCell'])],
        [Paragraph("inventory_levels", styles['TableCellBold']), Paragraph("id, tenant_id, sku_id, location_id, on_hand, reserved, available", styles['TableCell']), Paragraph("RLS scoped. Tracks real-time stock positions.", styles['TableCell'])],
        [Paragraph("historical_sales", styles['TableCellBold']), Paragraph("id, tenant_id, sku_id, date, units_sold, channel, location_id", styles['TableCell']), Paragraph("RLS scoped. Aggregated into weekly UTC forecast buckets.", styles['TableCell'])],
        [Paragraph("forecast_runs", styles['TableCellBold']), Paragraph("id, tenant_id, model_name, horizon_weeks, status, created_at", styles['TableCell']), Paragraph("RLS scoped. Master record for completed forecast runs.", styles['TableCell'])],
        [Paragraph("forecast_results", styles['TableCellBold']), Paragraph("id, run_id, sku_id, date, p10_demand, p50_demand, p90_demand", styles['TableCell']), Paragraph("RLS scoped. Individual weekly forecast quantile values.", styles['TableCell'])],
        [Paragraph("recommendations", styles['TableCellBold']), Paragraph("id, tenant_id, sku_id, units_to_order, urgency, status, confidence", styles['TableCell']), Paragraph("RLS scoped. Action queue purchase orders.", styles['TableCell'])],
        [Paragraph("shortage_alerts", styles['TableCellBold']), Paragraph("id, tenant_id, sku_id, severity, days_of_cover, lost_sales_risk", styles['TableCell']), Paragraph("RLS scoped. Early stockout warning alerts.", styles['TableCell'])],
        [Paragraph("webhook_endpoints", styles['TableCellBold']), Paragraph("id, tenant_id, url, secret_hash, events (ARRAY), is_active", styles['TableCell']), Paragraph("RLS scoped. Real-time HTTP event dispatch.", styles['TableCell'])],
    ]
    t_ent = Table(entities_data, colWidths=[90, 260, 182])
    t_ent.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_PRIMARY),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('TOPPADDING', (0,0), (-1,-1), 2.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 2.5),
        ('LEFTPADDING', (0,0), (-1,-1), 3.5),
        ('RIGHTPADDING', (0,0), (-1,-1), 3.5),
    ]))
    story.append(t_ent)
    story.append(Spacer(1, 6))

    story.append(Paragraph("<b>Primary REST API Endpoints Inventory</b>", styles['SecHeading']))
    api_data = [
        [Paragraph("<b>Method & Endpoint</b>", styles['TableHead']), Paragraph("<b>Auth Scope</b>", styles['TableHead']), Paragraph("<b>Function & Data Flow</b>", styles['TableHead'])],
        [Paragraph("POST /api/v1/auth/dev-login", styles['TableCellBold']), Paragraph("Public", styles['TableCell']), Paragraph("Authenticates local workspace user; returns HS256 JWT bearer token.", styles['TableCell'])],
        [Paragraph("GET /api/v1/planning/brief", styles['TableCellBold']), Paragraph("Bearer (Any)", styles['TableCell']), Paragraph("Retrieves planning brief summary, forecast run status, and decision totals.", styles['TableCell'])],
        [Paragraph("GET /api/v1/decisions", styles['TableCellBold']), Paragraph("Bearer (Any)", styles['TableCell']), Paragraph("Lists actionable purchase order recommendations with status/urgency filters.", styles['TableCell'])],
        [Paragraph("POST /api/v1/decisions/{id}/accept", styles['TableCellBold']), Paragraph("Buyer / Admin", styles['TableCell']), Paragraph("Accepts order recommendation; writes audit entry into the ROI ledger.", styles['TableCell'])],
        [Paragraph("GET /api/v1/forecasts/latest", styles['TableCellBold']), Paragraph("Bearer (Any)", styles['TableCell']), Paragraph("Returns most recent completed forecast run with SKU-level quantile data.", styles['TableCell'])],
        [Paragraph("POST /api/v1/forecasts/run", styles['TableCellBold']), Paragraph("Buyer / Admin", styles['TableCell']), Paragraph("Triggers new ML inference run across all active catalogue SKUs.", styles['TableCell'])],
        [Paragraph("GET /api/v1/notifications/settings", styles['TableCellBold']), Paragraph("Bearer (Any)", styles['TableCell']), Paragraph("Returns WhatsApp digest schedule, recipient phone numbers, and sliders.", styles['TableCell'])],
        [Paragraph("PUT /api/v1/notifications/settings", styles['TableCellBold']), Paragraph("Admin / Owner", styles['TableCell']), Paragraph("Saves WhatsApp recipients, send hour, confidence threshold, and email config.", styles['TableCell'])],
        [Paragraph("POST /api/v1/notifications/test-digest", styles['TableCellBold']), Paragraph("Admin / Owner", styles['TableCell']), Paragraph("Dispatches immediate test WhatsApp digest to the requesting administrator.", styles['TableCell'])],
        [Paragraph("POST /api/v1/notifications/test-email", styles['TableCellBold']), Paragraph("Admin / Owner", styles['TableCell']), Paragraph("Generates and emails today's Excel Buying Sheet to signed-in address.", styles['TableCell'])],
    ]
    t_api = Table(api_data, colWidths=[140, 72, 320])
    t_api.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,0), C_PRIMARY),
        ('GRID', (0,0), (-1,-1), 0.5, C_BORDER),
        ('TOPPADDING', (0,0), (-1,-1), 2.5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 2.5),
        ('LEFTPADDING', (0,0), (-1,-1), 3.5),
        ('RIGHTPADDING', (0,0), (-1,-1), 3.5),
    ]))
    story.append(t_api)
    story.append(Spacer(1, 8))

    # ── CHAPTER 13 ──
    story.append(PageBreak())
    story.append(Paragraph("Chapter 13: Operational FAQ & Comprehensive Terminology Glossary", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=C_SECONDARY, spaceBefore=2, spaceAfter=6))
    
    story.append(Paragraph("<b>Frequently Asked Operational Questions</b>", styles['SecHeading']))
    faqs = [
        ("Why does the dashboard show 'Forecast could not be generated'?",
         "SANKET enforces honest data reporting. Zero-shot baseline forecasting requires a minimum of 8 complete weekly sales observations per SKU. If sales history is missing, the system explicitly displays the missing requirement rather than fabricating plausible synthetic numbers."),
        ("Does accepting a recommendation in the Decision Center transmit an order to my vendor?",
         "No. Clicking 'Accept' commits the recommendation internally, updates on-order quantities, logs the decision to the ROI Ledger, and prepares an AI Supplier PO Draft. Transmitting the order to the supplier is a separate action executed via your ERP, EDI, or confirmed email."),
        ("Why did the WhatsApp Digest not arrive at 8:00 AM?",
         "Verify five conditions: (1) Master toggle 'Send the daily digest' is enabled, (2) Valid recipient phone numbers are saved, (3) Provider API credentials (Meta/Twilio) are valid, (4) The scheduled hour matches local tenant time, and (5) Actionable purchase recommendations exist above your confidence threshold (empty digests are suppressed)."),
        ("Why did the message preview not change immediately when I moved the confidence slider?",
         "The live preview reflects saved database settings. Adjust the slider, click 'Save settings', and reload the view to generate a freshly rendered message preview."),
        ("What is the difference between Days of Cover and Supplier Lead Time?",
         "Days of Cover is the estimated number of days current stock will last based on expected daily demand. Supplier Lead Time is the delay in days required for a vendor to manufacture and deliver new stock. When Days of Cover drops below Lead Time, an irreversible stockout is imminent."),
    ]
    for q, a in faqs:
        story.append(Paragraph(f"<b>Q: {esc(q)}</b>", styles['SubSecHeading']))
        story.append(Paragraph(esc(a), styles['BodyJustify']))
        story.append(Spacer(1, 2.5))
        
    story.append(Paragraph("<b>Comprehensive Terminology Glossary</b>", styles['SecHeading']))
    glossary = [
        ("Broken Size", "A retail condition where aggregate product stock appears healthy, but core size variants (e.g. Size M, L) are stockout, causing immediate lost sales."),
        ("Net to Produce", "The exact replenishment quantity required: Net to Produce = Forecast Demand − Current Available Stock − Stock on Order."),
        ("P10 / P50 / P90", "Probabilistic forecast quantiles representing the 10th (pessimistic buffer), 50th (median expected baseline), and 90th (surge capacity) percentiles."),
        ("Days of Cover", "The duration in days that existing physical inventory can satisfy anticipated demand rate before exhausting."),
        ("E.164", "The international telecommunication telephone numbering format (e.g. +91 98765 43210) strictly required by WhatsApp and SMS providers."),
        ("Row-Level Security (RLS)", "PostgreSQL database kernel isolation restricting queries strictly to rows matching the connection's app.current_tenant_id."),
        ("ROI Ledger", "An immutable audit trail tracking estimated revenue protected upon order approval versus verified observed revenue post-replenishment."),
        ("Zero-Shot Forecasting", "Statistical machine learning inference applied to SKUs using generalized global model weights before tenant-specific models are trained."),
    ]
    for term, definition in glossary:
        story.append(Paragraph(f"• <b>{esc(term)}:</b> {esc(definition)}", styles['BulletText']))

    print("Assembling story flowables into PDF...")
    doc.build(story, canvasmaker=NumberedCanvas)
    print(f"PDF built successfully: {PDF_PATH}")

if __name__ == '__main__':
    build_pdf()
