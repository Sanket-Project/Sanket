import ast, json, re, html, hashlib
from pathlib import Path
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, KeepTogether
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus.tableofcontents import TableOfContents
from fontTools.ttLib import TTFont as FontInfo
import pymupdf

ROOT=Path.cwd(); TMP=ROOT/'tmp/pdfs'; OUT=ROOT/'output/pdf/SANKET_Complete_Feature_and_Interface_Guide.pdf'
fonts=[('Body',ROOT/'backend/app/assets/fonts/NotoSans-Regular.ttf'),('Bold',Path('C:/Windows/Fonts/arialbd.ttf')),('Hindi',ROOT/'backend/app/assets/fonts/NotoSansDevanagari-Regular.ttf'),('Telugu',ROOT/'backend/app/assets/fonts/NotoSansTelugu-Regular.ttf'),('Tamil',ROOT/'backend/app/assets/fonts/NotoSansTamil-Regular.ttf'),('Symbols',Path('C:/Windows/Fonts/seguisym.ttf'))]
cmaps={}
for name,p in fonts:
    pdfmetrics.registerFont(TTFont(name,str(p))); cmaps[name]=set(FontInfo(str(p)).getBestCmap())
pdfmetrics.registerFontFamily('Body',normal='Body',bold='Bold',italic='Body',boldItalic='Bold')
missing=set()
def clean(s):
    return str(s).replace('\r','').replace('\u2011','-').replace('\u2013','-').replace('\u2014',' - ').replace('\ufe0f','').replace('\x00','')
def esc(s):
    s=clean(s); chunks=[]; current=''; previous=None
    for c in s:
        face=next((n for n,_ in fonts if ord(c) in cmaps[n]),'Body')
        if not any(ord(c) in m for m in cmaps.values()) and ord(c)>32: missing.add(c)
        if face!=previous and current: chunks.append((previous,current)); current=''
        previous=face; current+=c
    if current: chunks.append((previous,current))
    return ''.join((html.escape(t) if n=='Body' else '<font name="'+n+'">'+html.escape(t)+'</font>') for n,t in chunks).replace('\n','<br/>')

styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='BodyText2',fontName='Body',fontSize=9.5,leading=14.4,textColor=colors.HexColor('#243447'),spaceAfter=8))
styles.add(ParagraphStyle(name='Chapter',fontName='Bold',fontSize=21,leading=27,textColor=colors.HexColor('#113c46'),spaceAfter=18,keepWithNext=True))
styles.add(ParagraphStyle(name='Sub',fontName='Bold',fontSize=11.4,leading=16,textColor=colors.HexColor('#155e66'),spaceBefore=10,spaceAfter=5,keepWithNext=True))
styles.add(ParagraphStyle(name='Source',fontName='Body',fontSize=7,leading=10,textColor=colors.HexColor('#697b88'),spaceAfter=12,wordWrap='CJK'))
styles.add(ParagraphStyle(name='Register',fontName='Body',fontSize=8.1,leading=11.9,textColor=colors.HexColor('#243447'),spaceAfter=5,wordWrap='CJK'))
styles.add(ParagraphStyle(name='Small',fontName='Body',fontSize=8,leading=12,spaceAfter=8,textColor=colors.HexColor('#536874')))
styles.add(ParagraphStyle(name='Cover',fontName='Bold',fontSize=35,leading=43,textColor=colors.HexColor('#113c46'),spaceAfter=24))

class Guide(SimpleDocTemplate):
    def afterFlowable(self,f):
        if isinstance(f,Paragraph) and f.style.name=='Chapter':
            title=f.getPlainText(); key='section-'+str(self.seq.nextf('section'))
            self.canv.bookmarkPage(key);self.canv.addOutlineEntry(title,key,0)
            self.notify('TOCEntry',(0,title,self.page,key))

def footer(c,d):
    c.saveState();w,h=d.pagesize
    c.setStrokeColor(colors.HexColor('#d9e4e6'));c.line(44,39,w-44,39)
    c.setFont('Body',7);c.setFillColor(colors.HexColor('#637882'))
    c.drawString(44,26,'SANKET  |  Feature & interface reference  |  2 November 2026')
    c.drawRightString(w-44,26,str(d.page));c.restoreState()

content=json.loads((TMP/'guide_content.json').read_text(encoding='utf-8'))
# Expand detail cards explicitly rather than relying only on the wording register.
content[2]['items'].extend([
 ['Product detail summary cards','SKUs counts variants under the selected product and states the active subset. Average margin includes the number with both price and cost. Average lead time averages only the variants with recorded supplier times and shows the denominator. Total safety stock sums known SKU safety-stock units and states coverage. Missing values are withheld. Product attributes exposes the stored metadata. The SKU list links to each variant; no SKUs yet explains the need to add variants before forecasting and inventory tracking.'],
 ['SKU detail key figures','Unit cost values one unit of acquisition; Selling price values one unit of sales. Gross margin is (price minus cost) divided by price, expressed as a percentage. Lead time is supplier delay in days. Min. order qty is the minimum per purchase order. Safety stock is the planned buffer in units. Reorder point is a configured stock trigger in units. Missing inputs show their specific reason. Demand forecast for this SKU has a horizon selector and weekly expected-demand chart; SKU attributes lists metadata. Photo removal changes a recognition aid, while Delete this SKU requires confirmation and changes the catalogue record.']
])
content[13]['items'].append(['Current realised-savings limitation','The inspected ROI service explicitly returns Realised savings as not measurable yet. Its basis says approvals are recorded but supplier orders, goods receipts and post-order sell-through have not established observed savings or avoided stockouts. This is a current measurement limitation, not merely a suggested future best practice.'])
content[7]['items'].insert(1,['Average-sales projection: its three cards and calculations','Where usable reported period sales exist, Forecasts initially offers Average-sales projection and a switch to Chronos model. Projected units totals eligible SKUs matching the search. Projection window gives the future start and end dates. Method says Average rate: reported units divided by source days multiplied by future days. It is a constant-rate point estimate without a prediction interval and does not measure seasonality, recent trends or demand hidden by stockouts. Projection horizon supports 4, 8, 12, 26 and 52 weeks. Refresh projection reloads data; it is not a model-training action.'])
content[7]['items'].insert(2,['Projection coverage, SKU table and Store estimates','Coverage and assumptions states eligible versus total catalogue SKUs, items with no matched period sales, and unsupported/nonpositive/stale totals excluded from calculation. Each source period has its own dates and duration. SKU estimates gives Product / SKU, reported units/source days, Units / week, projected horizon units, Stock and Est. cover days. Fractional units are planning averages. Expand Store estimates for each location\'s weekly units, projected units, available stock and cover. Aggregate cover pools locations, so inspect local cover before moving stock. Search projected SKUs and Previous/Next navigate 25-row pages. Missing sales are not zero demand. If method availability cannot load, Retry methods or Open Chronos model provides an explicit recovery path.'])
content[20]['items'].extend([
 ['Agrocenter implementation cards','Active SKUs counts the active catalogue; Weather Signals counts available weather evidence; Regulatory Alerts counts recorded regulatory-related signals; Planting Season provides the contextual season value when reported. Seasonal Demand Forecast shows expected demand and its labelled interval. Top Input Categories is share of active product count, not sales share. Active Weather Impact Signals provides available source evidence; if details are absent the interface directs the user to Trend Analysis. The benefit is seasonal-input context, conditional on real evidence and the implementation being mounted.'],
 ['Electronics implementation cards','Active SKUs describes catalogue breadth. Logistics Disruptions and Competitor Price Moves count matching source signals; Avg Lead Time summarises recorded supplier time. Demand Forecast shows weekly P10/P50/P90 estimates. Top Product Categories displays active SKU distribution rather than revenue ranking. Component Risk Radar shows available component/supply context and explicitly marks missing detailed sources. Customers can use credible evidence to investigate long lead times, supply disruption or pricing pressure before purchasing.'],
 ['Fashion implementation cards','Active SKUs counts variants; Validated Trend Signals counts eligible trend evidence; Avg Sell-Through Rate is a reported rate rather than a unit quantity. Aggregate Sell-Through Forecast presents a median estimate and labelled model interval. Top Trending Categories is labelled as share of active SKU demand. Trend Velocity Signals provides underlying trend context where available. These source implementations help assortment review, while actual production quantities should be reviewed in the buying sheet and decisions with current stock evidence.'],
 ['Hardware implementation cards','Active SKUs gives catalogue breadth; Price Signals and Supply Alerts count recorded context; Fill Rate is a reported fulfilment metric and must not be confused with a service-level policy target. Demand Forecast gives future estimated demand. Top Categories is share of active product count, not sales value. Active Supply-Chain Signals reveals available evidence and a missing-detail state. The benefit is prioritising supply and replenishment investigation when those sources are populated.']
])

inventory=json.loads((TMP/'ui_inventory.json').read_text(encoding='utf-8'))
# Human-facing backend text: include catalogue data, rendering templates, validation and API messages.
backend=[]
targets=[ROOT/'backend/app/connectors/catalog.py',ROOT/'backend/app/routers/notifications.py',ROOT/'backend/app/services/roi.py']
for folder in ['routers','schemas','services/notifications']:
    targets.extend((ROOT/'backend/app'/folder).glob('*.py'))
targets.extend((ROOT/'backend/app/services/integrations').rglob('*.py'))
for p in sorted(set(targets)):
    try: tree=ast.parse(p.read_text(encoding='utf-8-sig'))
    except (SyntaxError,UnicodeError):continue
    parents={child:node for node in ast.walk(tree) for child in ast.iter_child_nodes(node)}
    rows=[];seen=set()
    for n in ast.walk(tree):
        if not isinstance(n,(ast.Constant,ast.JoinedStr)):continue
        parent=parents.get(n)
        if isinstance(parent,ast.JoinedStr):continue
        if isinstance(n,ast.Constant):
            if not isinstance(n.value,str):continue
            if isinstance(parent,ast.Expr):continue
            s=n.value
        else:s=ast.unparse(n)
        if not re.search(r'[A-Za-z]',s) or len(s)>2200:continue
        if not ((len(s)>14 and ' ' in s) or (p.name=='catalog.py' and re.match(r'^[A-Z][a-zA-Z /&.-]+$',s))):continue
        if s.lstrip().startswith(('SELECT ','INSERT ','UPDATE ','DELETE ','CREATE ','ALTER ','WITH ','<html','<div','<table','https://','http://')):continue
        if ('\n' in s and len(s)>450) or ('{'+ '"' in s):continue
        if (n.lineno,s) in seen:continue
        seen.add((n.lineno,s));rows.append(dict(line=n.lineno,text=s,kind='server wording/template'))
    if rows:backend.append(dict(file=p.relative_to(ROOT).as_posix(),entries=sorted(rows,key=lambda x:x['line'])))

story=[]
def p(s,style='BodyText2'):return Paragraph(esc(s),styles[style])
story.extend([Spacer(1,74),p('SANKET','Cover'),p('Every stage. Every decision.\nFrom dashboard to WhatsApp digest.','Chapter'),p('Detailed customer feature guide\nand source-linked interface wording register','BodyText2'),Spacer(1,28),p('Prepared from the local Prisma project\n2 November 2026','Small'),p('Includes the active application routes, detail screens, setup, operational cards, supporting services, conditional messages and source-only supplementary implementations.','BodyText2'),PageBreak()])
story.append(p('Contents','Chapter'))
toc=TableOfContents();toc.levelStyles=[ParagraphStyle(name='TOC0',fontName='Body',fontSize=9,leading=14,spaceBefore=3,leftIndent=0,firstLineIndent=0)]
story.extend([toc,PageBreak()])
for chapter in content:
    story.append(p(chapter['title'],'Chapter'));story.append(p('Implementation evidence: '+chapter['source'],'Source'))
    for title,text in chapter['items']:story.extend([p(title,'Sub'),p(text)])
    story.append(PageBreak())

app=(ROOT/'frontend/src/App.tsx').read_text(encoding='utf-8');routes=re.findall(r'<Route\s+(?:\n\s*)?path="([^"]+)"',app)
story.extend([p('25. Route and screen coverage','Chapter'),p('Declared route paths below are relative to their parent where applicable. Workspace children live beneath /workspace. The workspace index is Dashboard. A route can require authentication, setup completion, role access or the pharma industry.','BodyText2')])
for route in routes:story.append(p(route,'Register'))
story.append(p('Workspace index: Dashboard -> PlanningBriefDashboard. LandingPage and industry dashboard implementations are source inventory entries; their inclusion does not assert they are current routed screens.','BodyText2'))
story.append(PageBreak())

def group(file):
    if '/pages/' in file:return 'A. Page and screen wording'
    if '/components/' in file:return 'B. Shared cards, dialogs and controls'
    return 'C. Supporting frontend labels and messages'

def role(kind,text):
    low=text.lower()
    if kind in ('placeholder',):return 'Example input; replace with the customer value.'
    if kind in ('aria-label','alt') or kind.startswith('dynamic aria'):return 'Accessible name or image description; helps identify this element to assistive technology.'
    if kind in ('header','configured header'):return 'Table column; read each row value using this column meaning and the page scope.'
    if kind in ('hint','description','rangeDescription','unavailableReason','message','reason','note','tip','emptyReason','configured desc','configured use'):return 'Explanation, qualification or next-step guidance for the adjacent feature.'
    if re.search(r'could not|couldn.t|unavailable|not configured|not connected|failed|invalid|not delivered|no .* yet|no .* recorded',low):return 'Condition or failure state; inspect the reason before treating missing evidence as zero.'
    if re.match(r'^(delete|clear all|remove|cancel subscription)',low):return 'Destructive or removal control/state; inspect its owning confirmation and scope.'
    if re.match(r'^(send|save|accept|dismiss|lock|release|receive|apply|generate|run|import|connect|disconnect)',low):return 'Action or workflow text; its business effect is explained in the owning feature chapter.'
    if re.match(r'^(search|sort|filter|all |today|this |last |previous|next)',low):return 'Selection, time scope or navigation text; changes the displayed context as implemented.'
    return None

metrics={
 'Stockout risk':'Count derived from open decision risk and lead-time comparisons; it is not a physical inventory count.',
 'Orders due':'Open purchase actions with the associated unit total; inspect the queue and its evidence before approval.',
 'Expected demand':'Estimated future units for the displayed horizon. Read the chart source, run time and uncertainty with it.',
 'Total products':'Number of product records in the loaded catalogue, not the number of stocked units.',
 'Total SKUs':'Number of variant records in the loaded catalogue; each SKU can have multiple stock positions.',
 'Available units':'Recorded units remaining after reservations in the selected stock scope.',
 'Arriving units':'Open inbound supply; these units are not yet equivalent to available shelf stock.',
 'Stock in scope':'Number of SKUs matching the inventory scope, accompanied by a stock-position count.',
 'Unit cost':'Recorded monetary cost per unit; used for commitments and stock valuation.',
 'Selling price':'Recorded sale value per unit; used for revenue and margin calculations.',
 'Gross margin':'(Selling price minus unit cost) divided by selling price, expressed as a percentage.',
 'Reorder point':'Configured stock threshold in units; distinct from a current forecast-derived order quantity.',
 'Safety stock':'Configured buffer units intended to protect against variation; it is not a verified stock count.',
 'Dataset health':'Rule-based dataset-quality score; inspect findings and affected records rather than treating the score as forecast accuracy.',
 'Minimum confidence':'Filters phone-message recommendations by heuristic score; does not establish measured forecast accuracy.',
 'Items per message':'Limits visible recommendation blocks. Additional qualifying recommendations may remain in the app.',
 'Average margin':'Average of the available SKU margins in the stated scope; missing prices/costs affect coverage.',
 'Revenue today':'Recorded store revenue for the current day, in the indicated store currency.',
 'Orders today':'Current-day order count from the live store feed, distinct from line-item count.',
 'Last sale':'Timestamp of the latest recorded sale; an absent timestamp is explicitly unavailable.',
}

counts={}
for g in ['A. Page and screen wording','B. Shared cards, dialogs and controls','C. Supporting frontend labels and messages']:
    story.extend([p(g,'Chapter'),p('The wording below is extracted from source, with its original owning file and line. Static wording can be shared, conditional, accessible-only or present in an unrouted component. Expressions represent dynamic templates, not actual customer data. Use the feature chapters for computation, customer value, prerequisites and action consequences.','BodyText2')])
    for f in sorted((x for x in inventory if group(x['file'])==g),key=lambda x:x['file']):
        story.append(p(f['file'],'Sub'));counts[f['file']]=len(f['entries'])
        for e in f['entries']:
            # Preserve extracted wording without synthesising a customer value.
            text=f"L{e['line']} | {e['kind']} | {e['text']}"
            story.append(p(text,'Register'))
            meaning=metrics.get(e['text']) or role(e['kind'],e['text'])
            if meaning and e['kind'] not in ('visible text','conditional/message','short label / option'):story.append(p('Meaning: '+meaning,'Small'))
    story.append(PageBreak())

story.extend([p('D. Server-supplied wording and notification templates','Chapter'),p('This supplement includes selected human-facing strings from the connector catalogue, API validation, import services, ROI and notification rendering. Templates retain variable placeholders. Some server strings are diagnostic or conditional and may not appear in every customer session. Environment variables, live credentials, customer database records and private configuration files were not imported into this document.','BodyText2')])
for f in backend:
    story.append(p(f['file'],'Sub'))
    for e in f['entries']:story.append(p(f"L{e['line']} | {e['text']}",'Register'))

story.extend([PageBreak(),p('E. Inventory method and verification record','Chapter'),p(f"Frontend inventory: {len(inventory)} files and {sum(len(f['entries']) for f in inventory):,} extracted entries. Backend supplement: {len(backend)} files and {sum(len(f['entries']) for f in backend):,} entries. Entries include repeated labels in their separate owning contexts. This is not a count of unique features.",'BodyText2'),p('Frontend parsing used the TypeScript syntax tree to collect visible JSX text, recognised presentation attributes, configured labels, short options and selected conditional/message strings. Backend parsing used the Python syntax tree for selected human-facing strings and templates. This method provides traceability but cannot guarantee an exhaustive catalogue of runtime wording or every string assembled indirectly. Full source files and generated/customer-specific responses are outside the literal register.','BodyText2'),p('No application source change was required to create this document. PDF validation checks page rendering, readable text, page numbering and expected feature/wording presence. It does not certify production service connectivity.','BodyText2'),p('Repository checks: frontend npm run typecheck and npm run lint completed without errors; npm test -- --run reported 123 passing files and 685 passing tests. Backend uv run pytest reported 1,457 passed and one failed in 672.80 seconds. The failure was test_allocation.py::test_never_exceeds_supply_or_need: Hypothesis input generation exceeded its timing health check. An isolated rerun with the reported seed passed in 0.77 seconds. The full run therefore did not pass cleanly; the isolated result indicates the timing failure did not reproduce under that rerun. No test or application logic was changed.','BodyText2')])

doc=Guide(str(OUT),pagesize=(595.28,841.89),rightMargin=44,leftMargin=44,topMargin=45,bottomMargin=53,title='SANKET - Complete Feature and Interface Guide',author='SANKET project documentation')
doc.multiBuild(story,onFirstPage=footer,onLaterPages=footer)
pdf=pymupdf.open(OUT)
manifest={'output':str(OUT),'pages':len(pdf),'frontend_files':len(inventory),'frontend_entries':sum(len(f['entries']) for f in inventory),'backend_files':len(backend),'backend_entries':sum(len(f['entries']) for f in backend),'missing_glyphs':sorted(missing),'chapters':len(content),'route_paths':routes,'sha256':hashlib.sha256(OUT.read_bytes()).hexdigest()}
(TMP/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding='utf-8')
(TMP/'backend_inventory.json').write_text(json.dumps(backend,indent=2,ensure_ascii=False),encoding='utf-8')
print(json.dumps(manifest,ensure_ascii=True))
