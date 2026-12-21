import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path('c:/Users/admin/Desktop/Prisma')
SRC_DIR = ROOT / 'tmp/pdfs/screenshots'
OUT_DIR = ROOT / 'tmp/pdfs/annotated'
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Font setup
try:
    font_badge = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 26)
    font_label = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 20)
    font_sub = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 16)
except Exception:
    font_badge = font_label = font_sub = ImageFont.load_default()

# Annotations dictionary for each image
# Each tuple: (badge_number, relative_x [0.0 to 1.0], label_text)
ANNOTATIONS = {
    '01-login-screen.png': [
        (1, 0.65, 'Workspace Slug (#signin-workspace)'),
        (2, 0.75, 'Email & Password Auth Inputs'),
        (3, 0.25, 'Enterprise Security & Isolation Sidebar'),
        (4, 0.85, 'Sign-In Submit & Recovery Links'),
    ],
    '02-dashboard-overview.png': [
        (1, 0.15, 'Workspace Header & Tenant Context'),
        (2, 0.45, 'Planning Brief Header & Action Bar'),
        (3, 0.75, 'Forecast Snapshot & Historical Curve'),
        (4, 0.92, 'Quick Insights & Refresh Controls'),
    ],
    '03-dashboard-widgets.png': [
        (1, 0.25, 'Best Selling Products (By Volume)'),
        (2, 0.60, 'WhatsApp Digest Status Widget'),
        (3, 0.80, 'Inventory Snapshot & Coverage Tiers'),
        (4, 0.95, 'AI Supplier Communication Drafts'),
    ],
    '04-buying-sheet.png': [
        (1, 0.15, 'Procurement Header & Daily Meta'),
        (2, 0.40, 'Net to Produce Calculation Rule'),
        (3, 0.70, 'Horizon Toggle (30/40/45 Days)'),
        (4, 0.90, 'Excel & CSV Export CTAs'),
    ],
    '05-decisions-engine.png': [
        (1, 0.15, 'Decision Engine Header & Recompute'),
        (2, 0.40, 'Status Filter (Open / Accepted / Dismissed)'),
        (3, 0.65, 'Priority Sort (Urgency / Cover / Revenue)'),
        (4, 0.88, 'Recommendation Cards & Order Actions'),
    ],
    '06-forecasts-engine.png': [
        (1, 0.15, 'Forecast Model Selector & Baseline'),
        (2, 0.45, 'Weekly Observation Horizon Grid'),
        (3, 0.75, 'Quantile Demand Bands (P10/P50/P90)'),
        (4, 0.92, 'Run Status & Generation Ledger'),
    ],
    '07-hybrid-forecasts.png': [
        (1, 0.15, 'Hybrid Scenario Builder Controls'),
        (2, 0.45, 'Macro Trend & External Signal Overlays'),
        (3, 0.75, 'Seasonal Event & Weather Multipliers'),
        (4, 0.90, 'Baseline vs. Uplift Demand Comparison'),
    ],
    '08-products-catalog.png': [
        (1, 0.15, 'Product Catalogue KPI Metrics'),
        (2, 0.45, 'Catalogue Filters (Search/Status/Category)'),
        (3, 0.75, 'Grid vs. List View Toggle'),
        (4, 0.90, 'Unified Ingestion & New Product Action'),
    ],
    '09-skus-catalog.png': [
        (1, 0.15, 'SKU Variant Readiness Metrics'),
        (2, 0.45, 'Variant Master Table & Barcodes'),
        (3, 0.75, 'Unit Economics (Cost, Price, Margin)'),
        (4, 0.90, 'Lead Times & Buffer Quantities'),
    ],
    '10-inventory-management.png': [
        (1, 0.15, 'Inventory Position KPI Summary'),
        (2, 0.45, 'Risk Classification (Critical/Low/Overstock)'),
        (3, 0.75, 'Stock Coverage & Days of Cover Matrix'),
        (4, 0.90, 'Multi-Location Warehouse Allocation'),
    ],
    '11-shortage-alerts.png': [
        (1, 0.15, 'Shortage Severity Classifications'),
        (2, 0.45, 'Stockout Risk Projection Timelines'),
        (3, 0.75, 'Lost Sales Exposure Calculator'),
        (4, 0.90, 'Emergency Replenishment PO Action'),
    ],
    '12-trend-analysis.png': [
        (1, 0.15, 'Industry Category Macro Trends'),
        (2, 0.45, 'Sentiment & Social Search Velocity'),
        (3, 0.75, 'Color & Fabric Velocity Matrix'),
        (4, 0.90, 'Cross-Category Trend Correlations'),
    ],
    '13-sales-analytics.png': [
        (1, 0.15, 'Gross Sales, Units & Returns Metrics'),
        (2, 0.45, 'Weekly Calendar Sales Aggregations'),
        (3, 0.75, 'Channel & Branch Performance Split'),
        (4, 0.90, 'SKU Velocity Tiers (Winning/Moderate/Slow)'),
    ],
    '14-roi-dashboard.png': [
        (1, 0.15, 'Capital Efficiency & ROI Lift Gauges'),
        (2, 0.45, 'Stockout Loss Avoided Valuation'),
        (3, 0.75, 'Carrying Cost Reduction Ledger'),
        (4, 0.90, 'Observed vs. Modeled Outcome Tracker'),
    ],
    '15-data-quality.png': [
        (1, 0.15, 'Overall Ingestion Health Score'),
        (2, 0.45, 'Missing Attributes & Lead-Time Audit'),
        (3, 0.75, 'Negative Stock & Anomaly Detection'),
        (4, 0.90, 'One-Click Data Remediation Actions'),
    ],
    '16-integrations-hub.png': [
        (1, 0.15, 'ERP & E-Commerce Connector Cards'),
        (2, 0.45, 'Real-Time Sync Status & Health Latency'),
        (3, 0.75, 'Encrypted Credential & API Token Vault'),
        (4, 0.90, 'New Integration Configuration Wizard'),
    ],
    '17-whatsapp-digest.png': [
        (1, 0.15, 'Live WhatsApp Delivery Status Banner'),
        (2, 0.40, 'Recipient Numbers (+91 Normalization)'),
        (3, 0.65, 'Daily Dispatch Hour & Quiet Period'),
        (4, 0.90, 'Confidence & Item Limit Sliders'),
    ],
    '18-whatsapp-preview-email.png': [
        (1, 0.20, 'Exact Mobile WhatsApp Message Preview'),
        (2, 0.45, 'Character Budget Counter (213 Chars)'),
        (3, 0.70, 'Daily Buying Sheet Email Dispatch Config'),
        (4, 0.90, 'SMTP Server Status & Send Audit Trail'),
    ],
    '19-workspace-settings.png': [
        (1, 0.15, 'Organization & Workspace Tenancy Profile'),
        (2, 0.45, 'Industry Scope Toggle (Fashion, Pharma, etc.)'),
        (3, 0.75, 'Team Members & Role-Based Permissions'),
        (4, 0.90, 'AI Assistance & Privacy Policy Bounds'),
    ],
    '20-billing-subscriptions.png': [
        (1, 0.15, 'Current Subscription Plan & Invoicing'),
        (2, 0.45, 'SKU Tracking Quota & Monthly Usage Meters'),
        (3, 0.75, 'Payment Gateway Checkout Integration'),
        (4, 0.90, 'Historical Payment Invoices & Receipts'),
    ],
    '21-webhooks-stream.png': [
        (1, 0.15, 'Active Webhook Subscription Endpoints'),
        (2, 0.45, 'HMAC Signing Secret Key Vault'),
        (3, 0.75, 'Real-Time Delivery Inspector & Payload Trace'),
        (4, 0.90, 'Retry Mechanics & Failed Event Replay'),
    ],
    '22-user-profile.png': [
        (1, 0.20, 'User Account Credentials & Avatar'),
        (2, 0.45, 'Role & Permissions Capabilities Summary'),
        (3, 0.70, 'Active Sessions & Device Security Management'),
        (4, 0.90, 'Password Change & Audit Log Activity'),
    ],
    '23-product-import-modal.png': [
        (1, 0.25, 'Single vs. Bulk CSV Segmented Mode Tabs'),
        (2, 0.50, 'Sample Product CSV Template Download'),
        (3, 0.75, 'Drag-and-Drop File Upload Dropzone'),
        (4, 0.90, 'Schema Validation & Import Confirmation'),
    ],
    '24-webhook-create-modal.png': [
        (1, 0.25, 'HTTPS Endpoint URL Validation Input'),
        (2, 0.50, 'Event Subscriptions Selection Checkboxes'),
        (3, 0.75, 'Environment Tag & Description Metadata'),
        (4, 0.90, 'Endpoint Registration & Secret Generation'),
    ],
}

def annotate_images():
    print(f'Starting image annotation for {len(ANNOTATIONS)} images...')
    for fname, callouts in ANNOTATIONS.items():
        src_file = SRC_DIR / fname
        if not src_file.exists():
            print(f'Warning: {fname} does not exist in {SRC_DIR}')
            continue
        
        im = Image.open(src_file).convert('RGB')
        w, h = im.size
        
        # We add an elegant header banner on top: 88 pixels
        banner_h = 88
        canvas = Image.new('RGB', (w, h + banner_h), '#0b1d28')
        canvas.paste(im, (0, banner_h))
        draw = ImageDraw.Draw(canvas)
        
        # Draw sleek top bar background with gradient / border line
        draw.line([(0, banner_h - 1), (w, banner_h - 1)], fill='#1e4055', width=2)
        
        # Draw each callout badge in the top bar
        num_callouts = len(callouts)
        spacing = w / num_callouts
        for idx, (num, x_pct, label) in enumerate(callouts):
            # Center of the badge
            bx = int((idx + 0.5) * spacing)
            by = 44
            
            # Draw badge circle
            r = 20
            draw.ellipse((bx - r, by - r, bx + r, by + r), fill='#0ea5e9', outline='#ffffff', width=2)
            # Draw badge number
            num_str = str(num)
            bbox = font_badge.getbbox(num_str)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            draw.text((bx - tw / 2, by - th / 2 - 2), num_str, fill='#ffffff', font=font_badge)
            
            # Draw label beside circle
            label_x = bx + r + 12
            draw.text((label_x, by - 12), label, fill='#e2e8f0', font=font_label)
            
            # Also draw an anchor pin indicator pointing to the region on the screenshot
            target_x = int(x_pct * w)
            target_y = banner_h + 12
            draw.line([(bx, banner_h - 6), (target_x, target_y)], fill='#0ea5e9', width=3)
            draw.ellipse((target_x - 6, target_y - 6, target_x + 6, target_y + 6), fill='#38bdf8', outline='#ffffff', width=2)
            
        out_file = OUT_DIR / (Path(fname).stem + '-annotated.jpg')
        canvas.save(out_file, quality=93)
        print(f'Annotated: {out_file.name} ({canvas.size})')

if __name__ == '__main__':
    annotate_images()
