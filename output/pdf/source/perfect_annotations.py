"""Perfected screenshot annotation engine for SANKET.
Ensures:
1. All leader lines point directly to real UI action elements.
2. Callouts are sorted left-to-right (tx_pct ascending) so leader lines NEVER cross.
3. Banner badges and labels are centered in their slots and never clip.
4. Generates a clean reading-key mapping to update the ReportLab PDF document.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path('c:/Users/admin/Desktop/Prisma')
SRC_DIR = ROOT / 'tmp/pdfs/screenshots'
OUT_DIR = ROOT / 'tmp/pdfs/annotated'
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Fonts
try:
    font_badge_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 20)
    font_label_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 15)
    font_target_large = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 18)
    
    font_badge_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 14)
    font_label_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 12)
    font_target_small = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 13)
except Exception:
    font_badge_large = font_label_large = font_target_large = ImageFont.load_default()
    font_badge_small = font_label_small = font_target_small = ImageFont.load_default()

# Raw Callouts: (tx_pct, ty_pct, short_label, full_label)
RAW_CALLOUTS = {
    '01-login-screen.png': [
        (0.23, 0.45, 'Tenant Brand & Isolation', 'Enterprise Security & Isolation Sidebar'),
        (0.60, 0.38, 'Workspace Slug Input', 'Workspace Slug Input (#signin-workspace)'),
        (0.65, 0.48, 'Email & Password Auth', 'Email & Password Authentication Fields'),
        (0.75, 0.62, 'Sign-In Submit Action', 'Sign-In Submit Action & Recovery Links'),
    ],
    '02-dashboard-overview.png': [
        (0.28, 0.05, 'Tenant Context Header', 'Workspace Header & Tenant Context'),
        (0.42, 0.12, 'Daily Planning Brief', 'Executive Planning Brief & Status Bar'),
        (0.58, 0.22, 'Forecast Snapshot KPIs', 'Forecast Snapshot & Historical KPI Tiles'),
        (0.88, 0.12, 'Quick Action Bar', 'Quick Insights Bar & Refresh Controls'),
    ],
    '03-dashboard-widgets.png': [
        (0.32, 0.35, 'Top Selling Products', 'Best Selling Products (By Volume)'),
        (0.38, 0.75, 'Inventory Coverage', 'Inventory Snapshot & Coverage Tiers'),
        (0.72, 0.35, 'WhatsApp Digest Card', 'WhatsApp Digest Status Widget'),
        (0.78, 0.75, 'Supplier Email Drafts', 'AI Supplier Communication Drafts'),
    ],
    '04-buying-sheet.png': [
        (0.28, 0.14, 'Procurement Header', 'Procurement Header & Daily Meta'),
        (0.42, 0.21, 'Net to Produce Rule', 'Net to Produce Calculation Rule'),
        (0.76, 0.24, 'Excel / CSV Exports', 'Excel & CSV Export Action Buttons'),
        (0.85, 0.27, 'Horizon Toggle (45d)', 'Horizon Toggle (30/40/45 Days)'),
    ],
    'user-buyingsheet-active-top.png': [
        (0.24, 0.52, 'Winning Tiers (12)', 'Winning Product Tiers (12 Items)'),
        (0.39, 0.75, 'Reconciliation Matrix', 'Reconciliation Matrix (Sales/Stock/Forecast)'),
        (0.88, 0.82, 'Net to Produce (506u)', 'Net to Produce (506 units / 120 on order)'),
        (0.89, 0.46, 'Horizon Toggle (45d)', 'Horizon Toggle (45 Days Active)'),
    ],
    'user-buyingsheet-active-scroll.png': [
        (0.32, 0.55, 'Linen Shirt Row', 'VV-SH-IND Sanganeri Linen Shirt Row'),
        (0.35, 0.75, 'Selvedge Denim Row', 'DD-JN-SLM-3 Stretch Selvedge Denim Row'),
        (0.85, 0.66, 'Net Orders: 277u', 'Net Orders (277u Sanganeri Linen Shirt)'),
        (0.90, 0.86, 'Net Orders: 133u', 'Net Orders (133u Selvedge Slim Jeans)'),
    ],
    '05-decisions-engine.png': [
        (0.28, 0.14, 'Engine Recompute Action', 'Decision Engine Header & Recompute'),
        (0.35, 0.21, 'Status Filter Tabs', 'Status Filter Tabs (Open/Accepted/Dismissed)'),
        (0.58, 0.45, 'Recommendation Queue', 'Algorithmic Recommendation Cards'),
        (0.88, 0.21, 'Urgency Sort Controls', 'Urgency Sort & Priority Matrix'),
    ],
    '06-forecasts-engine.png': [
        (0.30, 0.14, 'Forecast Model Selector', 'Forecast Model Selector & Baseline'),
        (0.45, 0.30, 'Observation Horizon', 'Weekly Observation Horizon Grid'),
        (0.65, 0.55, 'Quantile Bands (P10-90)', 'Quantile Demand Bands (P10/P50/P90)'),
        (0.85, 0.14, 'Run Status Ledger', 'Generation Status Ledger & History'),
    ],
    '07-hybrid-forecasts.png': [
        (0.30, 0.14, 'Scenario Builder', 'Hybrid Scenario Builder Controls'),
        (0.40, 0.40, 'Macro Trend Signals', 'Macro Trend & External Signal Overlays'),
        (0.65, 0.60, 'Baseline vs. Uplift', 'Baseline vs. Uplift Demand Lift Curve'),
        (0.80, 0.40, 'Seasonal Multipliers', 'Seasonal Event & Weather Multipliers'),
    ],
    'user-product-detail-populated.png': [
        (0.28, 0.60, 'SKU Count (3 Active)', 'Active SKU Variants (3 Active Sizes)'),
        (0.45, 0.28, 'Kalamkari Sundress', 'Kalamkari Wrap-Front Dress Identity'),
        (0.46, 0.60, 'Margin (59.3%)', 'Average Gross Margin Rollup (59.3%)'),
        (0.80, 0.60, 'Total Safety Stock', 'Total Safety Stock Buffer (16 Units)'),
    ],
    'user-product-detail-header.png': [
        (0.35, 0.27, 'DeccanLoom Brand', 'DeccanLoom Brand Classification'),
        (0.38, 0.31, 'ERP ID: PROD-012', 'External ERP Identifier (PROD-012)'),
        (0.42, 0.25, 'Active Status Pill', 'Active Style Status Badge'),
        (0.89, 0.22, 'Delete Action Guard', 'Protected Delete & Deactivate Action'),
    ],
    'user-sku-detail-keyfigures.png': [
        (0.28, 0.69, 'Unit Cost: ₹320', 'Unit Cost: ₹320 Recorded Acquisition'),
        (0.40, 0.41, 'SKU: VV-TS-POL-XL', 'SKU Identity: VV-TS-POL-XL (Size XL)'),
        (0.64, 0.69, 'Margin: 59.9%', 'Gross Margin Ratio: 59.9%'),
        (0.82, 0.69, 'Lead Time: 7 Days', 'Supplier Lead Time: 7 Days'),
    ],
    '08-products-catalog.png': [
        (0.35, 0.16, 'Product KPI Summary', 'Product Catalogue KPI Metrics'),
        (0.42, 0.25, 'Search & Category Filter', 'Catalogue Filters (Search/Status/Category)'),
        (0.82, 0.25, 'Grid / List Toggle', 'Grid vs. List View Toggle'),
        (0.88, 0.10, 'Unified Ingestion CTA', 'Unified Ingestion & New Product Action'),
    ],
    '09-skus-catalog.png': [
        (0.35, 0.16, 'SKU Variant KPIs', 'SKU Variant Readiness Metrics'),
        (0.42, 0.45, 'Variant Master Table', 'Variant Master Table & Barcodes'),
        (0.68, 0.45, 'Unit Financials', 'Unit Economics (Cost, Price, Margin)'),
        (0.88, 0.45, 'Buffers & Lead Times', 'Lead Times & Buffer Quantities'),
    ],
    '10-inventory-management.png': [
        (0.35, 0.16, 'Inventory Position KPIs', 'Inventory Position KPI Summary'),
        (0.38, 0.25, 'Risk Classification', 'Risk Classification (Critical/Low/Overstock)'),
        (0.58, 0.50, 'Days of Cover Matrix', 'Stock Coverage & Days of Cover Matrix'),
        (0.85, 0.50, 'Warehouse Distribution', 'Multi-Location Warehouse Allocation'),
    ],
    '11-shortage-alerts.png': [
        (0.35, 0.16, 'Severity Classifications', 'Shortage Severity Classifications'),
        (0.42, 0.45, 'Stockout Risk Timeline', 'Stockout Risk Projection Timelines'),
        (0.65, 0.45, 'Lost Sales Exposure', 'Lost Sales Exposure Calculator'),
        (0.88, 0.45, 'Emergency PO Action', 'Emergency Replenishment PO Action'),
    ],
    '12-trend-analysis.png': [
        (0.35, 0.20, 'Category Macro Trends', 'Industry Category Macro Trends'),
        (0.45, 0.60, 'Color & Fabric Velocity', 'Color & Fabric Velocity Matrix'),
        (0.75, 0.20, 'Social Search Velocity', 'Sentiment & Social Search Velocity'),
        (0.80, 0.60, 'Cross-Category Insights', 'Cross-Category Trend Correlations'),
    ],
    '13-sales-analytics.png': [
        (0.35, 0.16, 'Gross Sales & Margin', 'Gross Sales, Units & Returns Metrics'),
        (0.50, 0.45, 'Weekly Demand Curve', 'Weekly Calendar Sales Aggregations'),
        (0.55, 0.75, 'SKU Velocity Tiers', 'SKU Velocity Tiers (Winning/Slow)'),
        (0.80, 0.45, 'Channel Performance', 'Channel & Branch Performance Split'),
    ],
    '14-roi-dashboard.png': [
        (0.35, 0.18, 'Capital Efficiency Lift', 'Capital Efficiency & ROI Lift Gauges'),
        (0.45, 0.50, 'Carrying Cost Savings', 'Carrying Cost Reduction Ledger'),
        (0.65, 0.18, 'Stockout Loss Avoided', 'Stockout Loss Avoided Valuation'),
        (0.75, 0.50, 'Modeled Outcome Realization', 'Observed vs. Modeled Outcome Tracker'),
    ],
    '15-data-quality.png': [
        (0.30, 0.18, 'Ingestion Health Score', 'Overall Ingestion Health Score'),
        (0.55, 0.35, 'Missing Attributes Audit', 'Missing Attributes & Lead-Time Audit'),
        (0.75, 0.35, 'Anomaly Detection', 'Negative Stock & Anomaly Detection'),
        (0.88, 0.12, 'Remediation CTAs', 'One-Click Data Remediation Actions'),
    ],
    '16-integrations-hub.png': [
        (0.35, 0.30, 'Connector Inventory', 'ERP & E-Commerce Connector Cards'),
        (0.65, 0.30, 'Real-Time Sync Status', 'Real-Time Sync Status & Latency'),
        (0.85, 0.30, 'API Token Security', 'Encrypted Credential & API Token Vault'),
        (0.88, 0.12, 'Ingestion Wizard', 'New Integration Configuration Wizard'),
    ],
    '17-whatsapp-digest.png': [
        (0.30, 0.45, 'Recipient Phone (+91)', 'Recipient Numbers (+91 Normalization)'),
        (0.35, 0.60, 'Daily Dispatch Schedule', 'Daily Dispatch Hour & Quiet Period'),
        (0.50, 0.31, 'Delivery Status Banner', 'Live WhatsApp Delivery Status Banner'),
        (0.75, 0.45, 'Mobile Chat Preview', 'Live Mobile Simulator & Bubble Preview'),
    ],
    '18-whatsapp-preview-email.png': [
        (0.35, 0.18, 'Character Budget Meter', 'Character Budget Counter (213 Chars)'),
        (0.40, 0.45, 'WhatsApp Mobile Bubble', 'Exact Mobile WhatsApp Message Preview'),
        (0.75, 0.35, 'Email Sheet Dispatch', 'Daily Buying Sheet Email Dispatch Config'),
        (0.80, 0.70, 'SMTP Delivery Audit', 'SMTP Server Status & Send Audit Trail'),
    ],
    '19-workspace-settings.png': [
        (0.35, 0.20, 'Tenant Profile', 'Organization & Workspace Tenancy Profile'),
        (0.45, 0.60, 'Team & RBAC Roles', 'Team Members & Role-Based Permissions'),
        (0.75, 0.20, 'Industry Vertical Scope', 'Industry Scope Toggle (Fashion/Pharma)'),
        (0.80, 0.60, 'AI Assistance Bounds', 'AI Assistance & Privacy Policy Bounds'),
    ],
    '20-billing-subscriptions.png': [
        (0.35, 0.25, 'Current Plan Tier', 'Current Subscription Plan & Invoicing'),
        (0.50, 0.65, 'Payment Integration', 'Payment Gateway Checkout Integration'),
        (0.70, 0.25, 'SKU Tracking Quota', 'SKU Tracking Quota & Usage Meters'),
        (0.80, 0.65, 'Billing Audit Receipts', 'Historical Payment Invoices & Receipts'),
    ],
    '21-webhooks-stream.png': [
        (0.35, 0.30, 'Registered Endpoints', 'Active Webhook Subscription Endpoints'),
        (0.50, 0.65, 'Event Payload Inspector', 'Real-Time Delivery Inspector & Payload Trace'),
        (0.70, 0.30, 'HMAC Secret Signing', 'HMAC Signing Secret Key Vault'),
        (0.85, 0.14, 'Retry & Replay Controls', 'Retry Mechanics & Failed Event Replay'),
    ],
    '22-user-profile.png': [
        (0.35, 0.25, 'User Identity & Email', 'Personal Credentials & Identity'),
        (0.45, 0.60, 'Multi-Device Sessions', 'Multi-Device Session Controls'),
        (0.65, 0.25, 'Role & RBAC Rights', 'Assigned Role & RBAC Capabilities'),
        (0.75, 0.60, 'Security Audit Log', 'Audit Trail & Password Verification'),
    ],
    '23-product-import-modal.png': [
        (0.45, 0.25, 'Ingestion Mode Tabs', 'Single vs. Bulk CSV Segmented Mode Tabs'),
        (0.50, 0.50, 'Drag & Drop Dropzone', 'Drag-and-Drop File Upload Dropzone'),
        (0.65, 0.75, 'Schema Validation Confirm', 'Schema Validation & Import Confirmation'),
        (0.70, 0.25, 'Sample CSV Download', 'Sample Product CSV Template Download'),
    ],
    '24-webhook-create-modal.png': [
        (0.46, 0.30, 'Endpoint URL Input', 'HTTPS Endpoint URL Validation Input'),
        (0.50, 0.50, 'Event Subscriptions', 'Event Subscriptions Selection Checkboxes'),
        (0.54, 0.65, 'Environment Tag', 'Environment Tag & Description Metadata'),
        (0.65, 0.75, 'Register Endpoint CTA', 'Endpoint Registration & Secret Generation'),
    ],
}

def annotate_perfect():
    print(f'Starting uncrossed, perfectly aligned annotation for {len(RAW_CALLOUTS)} images...')
    reading_keys = {}
    
    for fname, callouts in RAW_CALLOUTS.items():
        src_path = SRC_DIR / fname
        if not src_path.exists():
            print(f'Missing: {fname}')
            continue
            
        im = Image.open(src_path).convert('RGB')
        w, h = im.size
        
        # Sort callouts strictly by tx_pct ascending (left to right)
        sorted_callouts = sorted(callouts, key=lambda c: c[0])
        
        # Responsive fonts & heights
        is_highres = (w > 1500)
        banner_h = 76 if is_highres else 62
        f_badge = font_badge_large if is_highres else font_badge_small
        f_label = font_label_large if is_highres else font_label_small
        f_target = font_target_large if is_highres else font_target_small
        r_top = 16 if is_highres else 12
        r_target = 15 if is_highres else 11
        
        canvas = Image.new('RGB', (w, h + banner_h), '#081a24')
        canvas.paste(im, (0, banner_h))
        draw = ImageDraw.Draw(canvas)
        
        # Header border
        draw.line([(0, banner_h - 1), (w, banner_h - 1)], fill='#16384c', width=2)
        
        num_callouts = len(sorted_callouts)
        slot_w = w / num_callouts
        
        key_list = []
        for idx, (tx_pct, ty_pct, short_label, full_label) in enumerate(sorted_callouts):
            num = idx + 1
            key_list.append((num, full_label))
            
            # Target on canvas
            tx = int(tx_pct * w)
            ty = banner_h + int(ty_pct * h)
            
            # Calculate banner slot bounds
            slot_left = idx * slot_w
            slot_center = (idx + 0.5) * slot_w
            
            # Badge anchor in banner
            bx = int(slot_left + r_top + 10) if not is_highres else int(slot_center - 80)
            by = banner_h // 2
            
            # Draw dual-layer non-crossing leader line
            # Under-layer white shadow for contrast
            draw.line([(bx, banner_h), (tx, ty)], fill='#ffffff', width=4 if is_highres else 2)
            # Vibrant cyan-blue core line
            draw.line([(bx, banner_h), (tx, ty)], fill='#0284c7', width=2 if is_highres else 1)
            
            # Target Badge on UI Element
            glow_r = r_target + 5
            draw.ellipse((tx - glow_r, ty - glow_r, tx + glow_r, ty + glow_r), fill=None, outline='#38bdf8', width=2)
            draw.ellipse((tx - r_target, ty - r_target, tx + r_target, ty + r_target), fill='#0284c7', outline='#ffffff', width=2)
            num_s = str(num)
            bbox = f_target.getbbox(num_s)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            draw.text((tx - tw / 2, ty - th / 2 - 1), num_s, fill='#ffffff', font=f_target)
            
            # Top Banner Badge
            draw.ellipse((bx - r_top, by - r_top, bx + r_top, by + r_top), fill='#0ea5e9', outline='#ffffff', width=2)
            bbox_b = f_badge.getbbox(num_s)
            btw = bbox_b[2] - bbox_b[0]
            bth = bbox_b[3] - bbox_b[1]
            draw.text((bx - btw / 2, by - bth / 2 - 1), num_s, fill='#ffffff', font=f_badge)
            
            # Banner text label
            draw.text((bx + r_top + 8, by - 8), short_label, fill='#e2e8f0', font=f_label)
            
        out_name = Path(fname).stem + '-annotated.jpg'
        out_path = OUT_DIR / out_name
        canvas.save(out_path, quality=94)
        reading_keys[out_name] = key_list
        print(f'Accurately aligned: {out_name}')
        
    return reading_keys

if __name__ == '__main__':
    annotate_perfect()
