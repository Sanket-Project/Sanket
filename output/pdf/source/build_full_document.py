"""Complete production script to generate the exhaustive SANKET technical manual.
Generates: output/pdf/SANKET_Comprehensive_Dashboards_to_WhatsApp_Digest_Guide.pdf
"""

import os
import sys
import html
from pathlib import Path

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

# Fonts
pdfmetrics.registerFont(TTFont('Sans', 'C:/Windows/Fonts/arial.ttf'))
pdfmetrics.registerFont(TTFont('SansBold', 'C:/Windows/Fonts/arialbd.ttf'))
pdfmetrics.registerFont(TTFont('SansItalic', 'C:/Windows/Fonts/ariali.ttf'))
pdfmetrics.registerFont(TTFont('Code', 'C:/Windows/Fonts/consola.ttf'))
pdfmetrics.registerFontFamily('Sans', normal='Sans', bold='SansBold', italic='SansItalic', boldItalic='SansBold')

# Color Palette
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
    name='DocTitle', fontName='SansBold', fontSize=24, leading=30, textColor=C_PRIMARY, spaceAfter=6
))
styles.add(ParagraphStyle(
    name='DocSubtitle', fontName='Sans', fontSize=11, leading=15, textColor=C_SECONDARY, spaceAfter=14
))
styles.add(ParagraphStyle(
    name='ChapHeading', fontName='SansBold', fontSize=15, leading=19, textColor=C_PRIMARY, spaceBefore=14, spaceAfter=8, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='SecHeading', fontName='SansBold', fontSize=11, leading=15, textColor=C_SECONDARY, spaceBefore=10, spaceAfter=5, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='SubSecHeading', fontName='SansBold', fontSize=9, leading=13, textColor=C_DARK, spaceBefore=6, spaceAfter=3, keepWithNext=True
))
styles.add(ParagraphStyle(
    name='Body', fontName='Sans', fontSize=8.2, leading=11.6, textColor=C_DARK, spaceAfter=5
))
styles.add(ParagraphStyle(
    name='BodyJustify', fontName='Sans', fontSize=8.2, leading=11.6, textColor=C_DARK, spaceAfter=5, alignment=TA_JUSTIFY
))
styles.add(ParagraphStyle(
    name='BulletText', fontName='Sans', fontSize=8, leading=11.2, textColor=C_DARK, spaceAfter=2.5, leftIndent=8
))
styles.add(ParagraphStyle(
    name='CodeBlock', fontName='Code', fontSize=7.2, leading=10, textColor=colors.HexColor('#0f172a'), spaceAfter=5, leftIndent=6
))
styles.add(ParagraphStyle(
    name='FigCaption', fontName='SansBold', fontSize=7.8, leading=10.5, textColor=C_PRIMARY, spaceBefore=3, spaceAfter=2
))
styles.add(ParagraphStyle(
    name='FigKey', fontName='Sans', fontSize=7.2, leading=9.8, textColor=C_MUTED, spaceAfter=6
))
styles.add(ParagraphStyle(
    name='CalloutText', fontName='Sans', fontSize=7.8, leading=11, textColor=C_DARK
))
styles.add(ParagraphStyle(
    name='TableHead', fontName='SansBold', fontSize=7.2, leading=9.6, textColor=colors.white
))
styles.add(ParagraphStyle(
    name='TableCell', fontName='Sans', fontSize=7, leading=9.2, textColor=C_DARK
))
styles.add(ParagraphStyle(
    name='TableCellBold', fontName='SansBold', fontSize=7, leading=9.2, textColor=C_PRIMARY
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
        self.line(40, h - 34, w - 40, h - 34)
        self.setFont('Sans', 7)
        self.setFillColor(colors.HexColor('#64748b'))
        self.drawString(40, h - 28, 'SANKET Enterprise Platform — Comprehensive Screen & Architecture Reference')
        self.drawRightString(w - 40, h - 28, 'From Dashboards to WhatsApp Digest')
        self.line(40, 34, w - 40, 34)
        self.drawString(40, 24, 'CONFIDENTIAL — Authorized Supply Chain Operations & Planning Administration')
        page_str = f'Page {self._pageNumber} of {total_pages}'
        self.drawRightString(w - 40, 24, page_str)
        self.restoreState()

def esc(text: str) -> str:
    return html.escape(str(text))

def callout_box(text: str, title: str = "OPERATIONAL PRINCIPLE", bg_color=C_CARD_BG, border_color=C_SECONDARY):
    p_title = Paragraph(f"<b>{esc(title)}</b>", ParagraphStyle(
        name='CalloutTitle', fontName='SansBold', fontSize=7.8, leading=10, textColor=C_PRIMARY, spaceAfter=2
    ))
    p_body = Paragraph(esc(text), styles['CalloutText'])
    t = Table([[p_title], [p_body]], colWidths=[532])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), bg_color),
        ('BOX', (0,0), (-1,-1), 0.8, border_color),
        ('TOPPADDING', (0,0), (-1,-1), 4),
        ('BOTTOMPADDING', (0,0), (-1,-1), 4),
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
    
    target_w = 532
    target_h = int(target_w * (1438 / 2160)) # ~354 pt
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
        Spacer(1, 3)
    ]
    return KeepTogether(content)

print("Document generator framework ready.")
