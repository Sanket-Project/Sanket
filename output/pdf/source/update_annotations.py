"""Regenerate all 29 screenshot annotations with accurately aligned pointer lines and target markers.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path('c:/Users/admin/Desktop/Prisma')
SRC_DIR = ROOT / 'tmp/pdfs/screenshots'
OUT_DIR = ROOT / 'tmp/pdfs/annotated'
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Try fonts with fallbacks
try:
    font_badge_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 20)
    font_label_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 16)
    font_target_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 18)
    
    font_badge_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 15)
    font_label_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 13)
    font_target_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 13)
except Exception:
    font_badge_large = font_label_large = font_target_large = ImageFont.load_default()
    font_badge_small = font_label_small = font_target_small = ImageFont.load_default()

# Complete calibrated coordinate dictionary: (num, target_x_pct, target_y_pct, label)
ANNOTATIONS_CONFIG = {
    '01-login-screen.png': [
        (1, 0.70, 0.38, 'Workspace Slug (#signin-workspace)'),
        (2, 0.70, 0.48, 'Email & Password Auth Inputs'),
        (3, 0.23, 0.45, 'Enterprise Security & Isolation Sidebar'),
        (4, 0.70, 0.62, 'Sign-In Submit & Recovery Links'),
    ],
    '02-dashboard-overview.png': [
        (1, 0.28, 0.04, 'Workspace Header & Tenant Context'),
        (2, 0.40, 0.12, 'Planning Brief Header & Action Bar'),
        (3, 0.42, 0.45, 'Forecast Snapshot & Historical Curve'),
        (4, 0.88, 0.12, 'Quick Insights & Refresh Controls'),
    ],
    '03-dashboard-widgets.png': [
        (1, 0.35, 0.35, 'Best Selling Products (By Volume)'),
        (2, 0.75, 0.35, 'WhatsApp Digest Status Widget'),
        (3, 0.35, 0.75, 'Inventory Snapshot & Coverage Tiers'),
        (4, 0.75, 0.75, 'AI Supplier Communication Drafts'),
    ],
    '04-buying-sheet.png': [
        (1, 0.30, 0.14, 'Procurement Header & Daily Meta'),
        (2, 0.42, 0.21, 'Net to Produce Calculation Rule'),
        (3, 0.90, 0.21, 'Horizon Toggle (30/40/45 Days)'),
        (4, 0.85, 0.14, 'Excel & CSV Export CTAs'),
    ],
    '05-decisions-engine.png': [
        (1, 0.35, 0.14, 'Decision Engine Header & Recompute'),
        (2, 0.26, 0.21, 'Status Filter (Open / Accepted / Dismissed)'),
        (3, 0.88, 0.21, 'Priority Sort (Urgency / Cover / Revenue)'),
        (4, 0.55, 0.50, 'Recommendation Cards & Order Actions'),
    ],
    '06-forecasts-engine.png': [
        (1, 0.35, 0.14, 'Forecast Model Selector & Baseline'),
        (2, 0.55, 0.30, 'Weekly Observation Horizon Grid'),
        (3, 0.55, 0.55, 'Quantile Demand Bands (P10/P50/P90)'),
        (4, 0.85, 0.14, 'Run Status & Generation Ledger'),
    ],
    '07-hybrid-forecasts.png': [
        (1, 0.35, 0.14, 'Hybrid Scenario Builder Controls'),
        (2, 0.35, 0.40, 'Macro Trend & External Signal Overlays'),
        (3, 0.75, 0.40, 'Seasonal Event & Weather Multipliers'),
        (4, 0.55, 0.70, 'Baseline vs. Uplift Demand Comparison'),
    ],
    '08-products-catalog.png': [
        (1, 0.35, 0.16, 'Product Catalogue KPI Metrics'),
        (2, 0.40, 0.25, 'Catalogue Filters (Search/Status/Category)'),
        (3, 0.90, 0.25, 'Grid vs. List View Toggle'),
        (4, 0.88, 0.10, 'Unified Ingestion & New Product Action'),
    ],
    '09-skus-catalog.png': [
        (1, 0.35, 0.16, 'SKU Variant Readiness Metrics'),
        (2, 0.40, 0.45, 'Variant Master Table & Barcodes'),
        (3, 0.70, 0.45, 'Unit Economics (Cost, Price, Margin)'),
        (4, 0.88, 0.45, 'Lead Times & Buffer Quantities'),
    ],
    '10-inventory-management.png': [
        (1, 0.35, 0.16, 'Inventory Position KPI Summary'),
        (2, 0.30, 0.25, 'Risk Classification (Critical/Low/Overstock)'),
        (3, 0.55, 0.50, 'Stock Coverage & Days of Cover Matrix'),
        (4, 0.85, 0.50, 'Multi-Location Warehouse Allocation'),
    ],
    '11-shortage-alerts.png': [
        (1, 0.35, 0.16, 'Shortage Severity Classifications'),
        (2, 0.40, 0.45, 'Stockout Risk Projection Timelines'),
        (3, 0.65, 0.45, 'Lost Sales Exposure Calculator'),
        (4, 0.88, 0.45, 'Emergency Replenishment PO Action'),
    ],
    '12-trend-analysis.png': [
        (1, 0.35, 0.20, 'Industry Category Macro Trends'),
        (2, 0.75, 0.20, 'Sentiment & Social Search Velocity'),
        (3, 0.45, 0.60, 'Color & Fabric Velocity Matrix'),
        (4, 0.80, 0.60, 'Cross-Category Trend Correlations'),
    ],
    '13-sales-analytics.png': [
        (1, 0.35, 0.16, 'Gross Sales, Units & Returns Metrics'),
        (2, 0.50, 0.45, 'Weekly Calendar Sales Aggregations'),
        (3, 0.80, 0.45, 'Channel & Branch Performance Split'),
        (4, 0.55, 0.75, 'SKU Velocity Tiers (Winning/Moderate/Slow)'),
    ],
    '14-roi-dashboard.png': [
        (1, 0.35, 0.18, 'Capital Efficiency & ROI Lift Gauges'),
        (2, 0.65, 0.18, 'Stockout Loss Avoided Valuation'),
        (3, 0.45, 0.50, 'Carrying Cost Reduction Ledger'),
        (4, 0.75, 0.50, 'Observed vs. Modeled Outcome Tracker'),
    ],
    '15-data-quality.png': [
        (1, 0.30, 0.18, 'Overall Ingestion Health Score'),
        (2, 0.55, 0.35, 'Missing Attributes & Lead-Time Audit'),
        (3, 0.75, 0.35, 'Negative Stock & Anomaly Detection'),
        (4, 0.88, 0.12, 'One-Click Data Remediation Actions'),
    ],
    '16-integrations-hub.png': [
        (1, 0.35, 0.30, 'ERP & E-Commerce Connector Cards'),
        (2, 0.65, 0.30, 'Real-Time Sync Status & Health Latency'),
        (3, 0.85, 0.30, 'Encrypted Credential & API Token Vault'),
        (4, 0.88, 0.12, 'New Integration Configuration Wizard'),
    ],
    '17-whatsapp-digest.png': [
        (1, 0.50, 0.16, 'Live WhatsApp Delivery Status Banner'),
        (2, 0.40, 0.35, 'Recipient Numbers (+91 Normalization)'),
        (3, 0.80, 0.35, 'Daily Dispatch Hour & Quiet Period'),
        (4, 0.80, 0.60, 'Confidence & Item Limit Sliders'),
    ],
    '18-whatsapp-preview-email.png': [
        (1, 0.40, 0.35, 'Exact Mobile WhatsApp Message Preview'),
        (2, 0.52, 0.18, 'Character Budget Counter (213 Chars)'),
        (3, 0.80, 0.35, 'Daily Buying Sheet Email Dispatch Config'),
        (4, 0.80, 0.70, 'SMTP Server Status & Send Audit Trail'),
    ],
    '19-workspace-settings.png': [
        (1, 0.35, 0.20, 'Organization & Workspace Tenancy Profile'),
        (2, 0.75, 0.20, 'Industry Scope Toggle (Fashion, Pharma, etc.)'),
        (3, 0.45, 0.60, 'Team Members & Role-Based Permissions'),
        (4, 0.80, 0.60, 'AI Assistance & Privacy Policy Bounds'),
    ],
    '20-billing-subscriptions.png': [
        (1, 0.35, 0.25, 'Current Subscription Plan & Invoicing'),
        (2, 0.70, 0.25, 'SKU Tracking Quota & Monthly Usage Meters'),
        (3, 0.50, 0.65, 'Payment Gateway Checkout Integration'),
        (4, 0.80, 0.65, 'Historical Payment Invoices & Receipts'),
    ],
    '21-webhooks-stream.png': [
        (1, 0.35, 0.30, 'Active Webhook Subscription Endpoints'),
        (2, 0.70, 0.30, 'HMAC Signing Secret Key Vault'),
        (3, 0.50, 0.65, 'Real-Time Delivery Inspector & Payload Trace'),
        (4, 0.85, 0.14, 'Retry Mechanics & Failed Event Replay'),
    ],
    '22-user-profile.png': [
        (1, 0.35, 0.25, 'Personal Credentials & Identity'),
        (2, 0.65, 0.25, 'Assigned Role & RBAC Capabilities'),
        (3, 0.45, 0.60, 'Multi-Device Session Controls'),
        (4, 0.75, 0.60, 'Audit Trail & Password Verification'),
    ],
    '23-product-import-modal.png': [
        (1, 0.45, 0.25, 'Single vs. Bulk CSV Segmented Mode Tabs'),
        (2, 0.70, 0.25, 'Sample Product CSV Template Download'),
        (3, 0.50, 0.50, 'Drag-and-Drop File Upload Dropzone'),
        (4, 0.65, 0.75, 'Schema Validation & Import Confirmation'),
    ],
    '24-webhook-create-modal.png': [
        (1, 0.50, 0.30, 'HTTPS Endpoint URL Validation Input'),
        (2, 0.50, 0.50, 'Event Subscriptions Selection Checkboxes'),
        (3, 0.50, 0.65, 'Environment Tag & Description Metadata'),
        (4, 0.65, 0.75, 'Endpoint Registration & Secret Generation'),
    ],
    # 5 User-provided live populated screens
    'user-buyingsheet-active-top.png': [
        (1, 0.95, 0.43, 'Active Horizon (45 Days)'),
        (2, 0.20, 0.58, 'Winning Tiers (12 Items)'),
        (3, 0.45, 0.76, 'Reconciliation Matrix (Sales/Stock/Forecast)'),
        (4, 0.89, 0.87, 'Net to Produce (506u / 120 on order)'),
    ],
    'user-buyingsheet-active-scroll.png': [
        (1, 0.30, 0.52, 'Multi-Article Production Rows'),
        (2, 0.89, 0.56, 'Monthly Demand Velocity (707u / 705u)'),
        (3, 0.89, 0.62, 'Physical Stock vs. 45-Day Forecast'),
        (4, 0.89, 0.71, 'Net Orders (277u & 133u Calculated)'),
    ],
    'user-product-detail-populated.png': [
        (1, 0.45, 0.28, 'Kalamkari Sundress Style Header'),
        (2, 0.54, 0.58, 'Product Rollups (Margin 59.3%, Lead Time 9d)'),
        (3, 0.30, 0.83, 'Variant Master Table (Sizes L, M, S)'),
        (4, 0.94, 0.83, 'Safety Stock Buffers per Size (4u, 7u, 5u)'),
    ],
    'user-product-detail-header.png': [
        (1, 0.95, 0.32, 'Style Lifecycle & Delete Controls'),
        (2, 0.35, 0.55, 'External ERP ID Mapping (PROD-012)'),
        (3, 0.35, 0.43, 'DeccanLoom Brand Classification'),
        (4, 0.88, 0.78, 'Total Safety Stock Buffer (16 units)'),
    ],
    'user-sku-detail-keyfigures.png': [
        (1, 0.40, 0.40, 'SKU Identity: VV-TS-POL-XL (Size XL)'),
        (2, 0.25, 0.68, 'Unit Economics: Cost ₹320 / Price ₹799'),
        (3, 0.65, 0.68, 'Gross Margin Ratio: 59.9%'),
        (4, 0.85, 0.80, 'Buffer Rules: Lead Time 7d / MOQ 50 / ROP 20'),
    ],
}

def annotate_all():
    print(f'Starting aligned annotation for {len(ANNOTATIONS_CONFIG)} images...')
    for fname, callouts in ANNOTATIONS_CONFIG.items():
        src_path = SRC_DIR / fname
        if not src_path.exists():
            print(f'Missing: {fname}')
            continue
            
        im = Image.open(src_path).convert('RGB')
        w, h = im.size
        
        # Responsive fonts & heights based on image resolution
        is_highres = (w > 1500)
        banner_h = 76 if is_highres else 60
        f_badge = font_badge_large if is_highres else font_badge_small
        f_label = font_label_large if is_highres else font_label_small
        f_target = font_target_large if is_highres else font_target_small
        r_top = 16 if is_highres else 12
        r_target = 15 if is_highres else 11
        
        canvas = Image.new('RGB', (w, h + banner_h), '#0b1d28')
        canvas.paste(im, (0, banner_h))
        draw = ImageDraw.Draw(canvas)
        
        # Draw header divider line
        draw.line([(0, banner_h - 1), (w, banner_h - 1)], fill='#1e4055', width=2)
        
        num_callouts = len(callouts)
        spacing = w / num_callouts
        for idx, (num, tx_pct, ty_pct, label) in enumerate(callouts):
            bx = int((idx + 0.5) * spacing)
            by = banner_h // 2
            
            # Target element coordinates on canvas
            tx = int(tx_pct * w)
            ty = banner_h + int(ty_pct * h)
            
            # Clean leader line with white contrast shadow
            draw.line([(bx, banner_h), (tx, ty)], fill='#ffffff', width=4 if is_highres else 2)
            draw.line([(bx, banner_h), (tx, ty)], fill='#0284c7', width=2 if is_highres else 1)
            
            # Target action badge on the UI element
            # Pulse glow ring
            glow_r = r_target + 5
            draw.ellipse((tx - glow_r, ty - glow_r, tx + glow_r, ty + glow_r), fill=None, outline='#38bdf8', width=2)
            # Solid target badge
            draw.ellipse((tx - r_target, ty - r_target, tx + r_target, ty + r_target), fill='#0284c7', outline='#ffffff', width=2)
            num_s = str(num)
            bbox = f_target.getbbox(num_s)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            draw.text((tx - tw / 2, ty - th / 2 - 1), num_s, fill='#ffffff', font=f_target)
            
            # Top banner badge
            draw.ellipse((bx - r_top, by - r_top, bx + r_top, by + r_top), fill='#0ea5e9', outline='#ffffff', width=2)
            bbox_b = f_badge.getbbox(num_s)
            btw = bbox_b[2] - bbox_b[0]
            bth = bbox_b[3] - bbox_b[1]
            draw.text((bx - btw / 2, by - bth / 2 - 1), num_s, fill='#ffffff', font=f_badge)
            
            # Banner text label
            draw.text((bx + r_top + 6, by - 8), label, fill='#e2e8f0', font=f_label)
            
        out_path = OUT_DIR / (Path(fname).stem + '-annotated.jpg')
        canvas.save(out_path, quality=94)
        print(f'Accurately aligned: {out_path.name} ({canvas.size})')

if __name__ == '__main__':
    annotate_all()
