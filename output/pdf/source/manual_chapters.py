"""Content module providing exhaustive chapters for SANKET product documentation.
Every card, screen, behavior, mathematical formula, and customer value is articulated.
"""

from reportlab.platypus import Paragraph, Spacer, PageBreak, Table, TableStyle, KeepTogether, HRFlowable
from reportlab.lib import colors

def build_cover(styles, c_primary, c_secondary, c_dark, c_card_bg, c_border):
    story = []
    story.append(Spacer(1, 25))
    story.append(Paragraph("SANKET Platform: Demand Forecasting & Supply Chain Intelligence", styles['DocTitle']))
    story.append(Paragraph("Comprehensive Product Documentation: From Executive Dashboards to WhatsApp Digest", styles['DocSubtitle']))
    story.append(Paragraph("<b>Exhaustive, Screen-by-Screen Technical Reference & Operational Guide</b>", ParagraphStyle(
        name='CoverTag', fontName='SansBold', fontSize=10, leading=14, textColor=c_primary, spaceAfter=14
    )))
    
    story.append(HRFlowable(width="100%", thickness=2, color=c_primary, spaceBefore=4, spaceAfter=14))
    
    meta_data = [
        [Paragraph("<b>Document Identifier</b>", styles['TableCellBold']), Paragraph("SANKET-DOC-2026-v2-EXP-WHATSAPP", styles['TableCell'])],
        [Paragraph("<b>Product Version</b>", styles['TableCellBold']), Paragraph("SANKET v2.0 Enterprise Multi-Tenant Edition", styles['TableCell'])],
        [Paragraph("<b>Target Audience</b>", styles['TableCellBold']), Paragraph("Supply Chain Planners, Retail Merchandisers, Inventory Controllers, Chief Operating Officers (COO), Platform Administrators", styles['TableCell'])],
        [Paragraph("<b>System Baseline</b>", styles['TableCellBold']), Paragraph("Git Commit 1c618c1 | Frontend Package 0.1.0 | Python 3.11+ / FastAPI / SQLAlchemy / Vite React", styles['TableCell'])],
        [Paragraph("<b>Publication Date</b>", styles['TableCellBold']), Paragraph("2 November 2026 | Verified against live instance at http://127.0.0.1:5173", styles['TableCell'])],
        [Paragraph("<b>Document Scope</b>", styles['TableCellBold']), Paragraph("Exhaustive walkthrough covering 100% of Dashboard cards, Planning workflows, Forecast engines, Shortage monitors, and the WhatsApp Morning Digest pipeline.", styles['TableCell'])],
        [Paragraph("<b>Operational Stance</b>", styles['TableCellBold']), Paragraph("Honest, evidence-first reporting: No synthetic fallback data masquerading as real signals. Unmeasured inputs are explicitly identified.", styles['TableCell'])],
    ]
    t = Table(meta_data, colWidths=[150, 382])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), c_card_bg),
        ('BOX', (0,0), (-1,-1), 1, c_border),
        ('INNERGRID', (0,0), (-1,-1), 0.5, c_border),
        ('TOPPADDING', (0,0), (-1,-1), 5),
        ('BOTTOMPADDING', (0,0), (-1,-1), 5),
        ('LEFTPADDING', (0,0), (-1,-1), 8),
        ('RIGHTPADDING', (0,0), (-1,-1), 8),
    ]))
    story.append(t)
    story.append(Spacer(1, 16))
    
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
    story.append(Spacer(1, 10))
    story.append(PageBreak())
    return story

def build_toc(styles, c_primary, c_secondary):
    story = []
    story.append(Paragraph("Table of Contents", styles['ChapHeading']))
    story.append(HRFlowable(width="100%", thickness=1, color=c_secondary, spaceBefore=2, spaceAfter=8))
    
    toc_data = [
        ("Chapter 1", "Executive Architecture & The End-to-End System Journey", "3"),
        ("Chapter 2", "Workspace Shell, Tenancy, Role Gates & Global Navigation", "5"),
        ("Chapter 3", "Executive & Operational Dashboards (Every Card Explained)", "8"),
        ("Chapter 4", "Procurement & Planning Engines: Buying Sheet & Decisions Queue", "12"),
        ("Chapter 5", "Demand Forecasting Models & Hybrid Signal Intelligence", "16"),
        ("Chapter 6", "Stock, Catalogue & Shortage Intelligence", "20"),
        ("Chapter 7", "Performance, Velocity & Strategic Measurement", "24"),
        ("Chapter 8", "Data Management, Ingestion Health & System Integrations", "27"),
        ("Chapter 9", "The WhatsApp Digest System: Deep-Dive Architecture & Operations", "30"),
        ("Chapter 10", "Workspace Governance, Security Settings & Subscriptions", "34"),
        ("Chapter 11", "Screen-by-Screen Exhaustive Card & Control Catalog", "37"),
        ("Chapter 12", "Technical Data Models, RLS Schemas & REST API Inventory", "41"),
        ("Chapter 13", "Operational FAQ & Comprehensive Terminology Glossary", "44"),
    ]
    
    table_rows = []
    for chap, title, pg in toc_data:
        p_chap = Paragraph(f"<b>{chap}</b>", styles['TableCellBold'])
        p_title = Paragraph(title, styles['TableCell'])
        p_pg = Paragraph(f"<b>Page {pg}</b>", ParagraphStyle(name='RAlign', fontName='SansBold', fontSize=7.2, alignment=2, textColor=c_primary))
        table_rows.append([p_chap, p_title, p_pg])
        
    t = Table(table_rows, colWidths=[65, 400, 67])
    t.setStyle(TableStyle([
        ('LINEBELOW', (0,0), (-1,-1), 0.5, colors.HexColor('#e2e8f0')),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
    ]))
    story.append(t)
    story.append(Spacer(1, 14))
    story.append(PageBreak())
    return story

print("Cover and TOC builders compiled.")
