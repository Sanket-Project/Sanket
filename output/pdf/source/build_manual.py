from pathlib import Path
import re, json, hashlib, html
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Image
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image as PILImage, ImageDraw

ROOT=Path.cwd(); OUT=ROOT/'output/pdf'; TMP=ROOT/'tmp/pdfs'
OUT.mkdir(parents=True,exist_ok=True)
pdfmetrics.registerFont(TTFont('Body','C:/Windows/Fonts/arial.ttf'))
pdfmetrics.registerFont(TTFont('BodyBold','C:/Windows/Fonts/arialbd.ttf'))
pdfmetrics.registerFontFamily('Body',normal='Body',bold='BodyBold',italic='Body',boldItalic='BodyBold')
pdfmetrics.registerFont(TTFont('Indic','C:/Windows/Fonts/Nirmala.ttc',subfontIndex=0))
styles=getSampleStyleSheet()
for k in ['Normal','BodyText']:
 styles[k].fontName='Body'; styles[k].fontSize=9; styles[k].leading=12.3; styles[k].spaceAfter=6; styles[k].allowWidows=0; styles[k].allowOrphans=0
for k,size in [('Heading1',20),('Heading2',13),('Heading3',10)]:
 styles[k].fontName='BodyBold'; styles[k].fontSize=size; styles[k].leading=size*1.24; styles[k].spaceBefore=12; styles[k].spaceAfter=8; styles[k].textColor=colors.HexColor('#183b4a')
styles.add(ParagraphStyle(name='Small',fontName='Body',fontSize=7.5,leading=10.5,spaceAfter=5))
styles.add(ParagraphStyle(name='Literal',fontName='Body',fontSize=8,leading=11.2,spaceAfter=4,leftIndent=9))
story=[]; md=[]; manifest=[]; screen_manifest=[]
def clean(s):return s.replace('\u2011','-').replace('\u2013','-').replace('\u2014',' - ')
def p(s,style='BodyText'):
 if s.startswith('Source: '):style='Small'
 s=clean(s); rendered=html.escape(s).replace('\n','<br/>')
 rendered=re.sub(r'([\u0900-\u0dff]+)',r'<font name="Indic">\1</font>',rendered)
 story.append(Paragraph(rendered,styles[style]));md.append(s+'\n')
def heading(s,level=1):
 story.append(Paragraph(html.escape(s),styles['Heading'+str(level)]));md.append('#'*level+' '+s+'\n')
def chapter(s):story.append(PageBreak());heading(s)
toc=TableOfContents();toc.levelStyles=[ParagraphStyle(name='TOC1',fontName='BodyBold',fontSize=9,leading=13,spaceBefore=6),ParagraphStyle(name='TOC2',fontName='Body',fontSize=8,leading=11,leftIndent=12)]
def figure(rel,title,callouts):
 path=ROOT/rel
 if not path.exists():return
 im=PILImage.open(path).convert('RGB'); w,h=im.size
 # Numbered review markers are added above the image; UI pixels are preserved.
 canvas=PILImage.new('RGB',(w,h+58),'white');canvas.paste(im,(0,58));draw=ImageDraw.Draw(canvas)
 for num,x,label in callouts:
  cx=int(x*w);draw.ellipse((cx-14,10,cx+14,38),fill='#173b4a');draw.text((cx-4,17),str(num),fill='white')
 annotated=TMP/(path.stem+'-annotated.jpg');canvas.save(annotated,quality=92)
 scale=min(510/canvas.width,430/canvas.height)
 story.append(Image(str(annotated),width=canvas.width*scale,height=canvas.height*scale))
 p(title,'Small');p('Reading key: '+'; '.join(str(n)+' '+label for n,x,label in callouts)+'.','Small')
 p('Historical reference, not a live build verification: '+rel+'. Markers identify reading regions; compare current labels with the narrative.','Small')
raw=(TMP/'manual.md').read_text(encoding='utf-8')
raw=re.sub(r'(?m)^(#{1,2} .+)\n(?!\n)',r'\1\n\n',raw)
for part in raw.strip().split('\n\n'):
 if part.startswith('# '):
  title=part[2:]
  if story:story.append(PageBreak())
  heading(title)
  if title=='1. Scope and navigation':
   pass
 elif part.startswith('## '):heading(part[3:],2)
 else:p(part)
 if part.startswith('English |'):
  story.append(PageBreak());heading('Contents');story.append(toc)
 if part.startswith('Source: frontend/src/components/dashboard/PlanningBriefDashboard'):
  figure('docs/audit/2026-11-02-dashboard-priority/dashboard-1280-light.png','Figure 1. Dashboard desktop archive, 2 November 2026',[(1,.17,'navigation at left'),(2,.52,'main planning content'),(3,.85,'supporting panels at right')])
 if part.startswith('W-01 PLACEHOLDER:'):
  figure('_to_delete/qa_artifacts/ui_audit_2026-08-28/09-whatsapp-digest.png','Figure 2. WhatsApp Digest archive, 28 August 2026',[(1,.25,'configuration region'),(2,.75,'preview region')])

chapter('Appendix A. Screen and component control register')
p('Exact discoverable static labels, descriptions, hints, buttons and literal JSX copy from all routed page sources and recursively imported product components follow. Source line numbers let implementers verify terminology. Duplicates within a file are listed once. JSX expressions, conditional concatenations, tenant values, server-generated findings and AI responses require the pending live captures. A static register does not prove runtime-verbatim completeness.')
screens=[]
for f in sorted((ROOT/'frontend/src/pages').rglob('*.tsx')):
 if '.test.' in f.name or 'landing' in f.parts or f.name=='LandingPage.tsx':continue
 screens.append(f.resolve())
seen=set();ordered=[]
def crawl(f):
 if f in seen or not f.exists():return
 seen.add(f);ordered.append(f);text=f.read_text(encoding='utf-8')
 for ref in re.findall(r'(?:from\s*|import\s*\()\s*[\'"]([^\'"]+)[\'"]',text):
  if ref.startswith('@/components/'):base=ROOT/'frontend/src'/ref[2:]
  elif ref.startswith('.') and '/components/' in f.as_posix():base=f.parent/ref
  else:continue
  for candidate in [base.with_suffix('.tsx'),base.with_suffix('.ts'),base/'index.tsx']:
   if candidate.exists():crawl(candidate.resolve());break
for f in screens:crawl(f)
for name in ['AppShell','Sidebar','TopBar']:
 crawl((ROOT/'frontend/src/components/layout'/f'{name}.tsx').resolve())
for f in sorted((ROOT/'frontend/src/components/dashboard').glob('*.tsx')):
 if '.test.' not in f.name:crawl(f.resolve())
for f in ordered:
 text=f.read_text(encoding='utf-8');rel=f.relative_to(ROOT).as_posix();heading(rel.replace('frontend/src/',''),2)
 imports=list(dict.fromkeys(re.findall(r'from\s*[\'"](@/api/[^\'"]+)[\'"]',text)))
 if imports:p('Data/service modules: '+', '.join(imports),'Small')
 entries=[];found=set()
 for n,line in enumerate(text.splitlines(),1):
  pattern=r'(?:\b(?:title|label|description|hint|note|placeholder|aria-label|caption|confirmLabel|retryLabel|unavailableReason|header|text)\s*[=:]\s*[\'"]([^\'"\n]+)[\'"]|>([^<>{}\n][^<>{}\n]*?)<)'
  for m in re.finditer(pattern,line):
   val=(m.group(1) or m.group(2) or '').strip()
   if not val or val in found or len(val)<2 or val in ['&&','=>']:continue
   found.add(val);entries.append((n,val))
 for n,val in entries:p(f'L{n}: {val}','Literal')
 if not entries:p('Composed or dynamic component; inspect imported components and capture its runtime state.','Small')
 record={'file':rel,'sha256':hashlib.sha256(text.encode()).hexdigest(),'static_entries':len(entries)};manifest.append(record)
 if f in screens:screen_manifest.append(record)

chapter('Appendix B. API and model reference')
p('Endpoint paths are router-relative. Combine with the router prefix and application mount prefix. Permissions, parameters and validation remain authoritative in the named source. Supporting APIs can exist without a standalone screen. Field declarations do not imply every field is editable or visible.')
for f in sorted((ROOT/'backend/app/routers').glob('*.py')):
 text=f.read_text(encoding='utf-8');routes=re.findall(r'@router\.(get|post|put|patch|delete|websocket)\(\s*[\'"]([^\'"]*)[\'"]',text)
 if not routes:continue
 prefix=re.search(r'APIRouter\([^\n]*?prefix=[\'"]([^\'"]+)',text)
 heading(f.stem,2);p('Source: '+f.relative_to(ROOT).as_posix(),'Small');p('Prefix: '+(prefix.group(1) if prefix else 'See router construction and mount'),'Small')
 for verb,path in routes:p(verb.upper()+' '+path,'Literal')
for f in sorted((ROOT/'backend/app/models').glob('*.py')):
 lines=[]
 for n,line in enumerate(f.read_text(encoding='utf-8').splitlines(),1):
  if re.match(r'^class \w+',line) or ('Mapped[' in line and not line.lstrip().startswith('#')):lines.append((n,line.strip()))
 if lines:
  heading('Model: '+f.stem,2);p('Source: '+f.relative_to(ROOT).as_posix(),'Small')
  for n,line in lines:p(f'L{n}: {line}','Small')

chapter('Appendix C. Capture checklist and source baseline')
for i,record in enumerate(screen_manifest,1):
 p(f'S-{i:02d} PLACEHOLDER | '+record['file']+' | Capture current loaded desktop/mobile, empty/error/loading, every tab and open dialogs. Annotate cards, controls, evidence and navigation.','Small')
p('Baseline: repository 1c618c1, local file snapshot of 2 November 2026. Local changes may differ from committed or deployed code. The companion editable Markdown carries the same narrative and control inventory. A companion source manifest hashes the frontend register. No application source was changed for documentation.')
p('Verification boundary: this is source-grounded documentation plus historical visual references. Current authenticated screenshots, tenant data, dynamic/server-generated copy and delivery receipts remain capture placeholders. Retained industry dashboards are catalogued but not advertised as separately routed current Dashboard screens.')

class Manual(SimpleDocTemplate):
 def beforeDocument(self):
  self.in_appendix=False
 def afterFlowable(self,flow):
  if isinstance(flow,Paragraph) and flow.style.name in ['Heading1','Heading2']:
   text=flow.getPlainText();level=0 if flow.style.name=='Heading1' else 1
   if text.startswith('Appendix '):self.in_appendix=True
   if text not in ['SANKET','Contents','From Dashboards to WhatsApp Digest'] and (level==0 or not self.in_appendix):
    key='toc'+str(self.seq.nextf('toc'));self.canv.bookmarkPage(key);self.notify('TOCEntry',(level,text,self.page,key))
def footer(c,doc):
 c.setStrokeColor(colors.HexColor('#ccd6dc'));c.line(42,39,553,39);c.setFont('Body',7);c.setFillColor(colors.HexColor('#56656d'));c.drawString(42,27,'SANKET | Product reference | 2 November 2026');c.drawRightString(553,27,str(doc.page))
pdf=OUT/'SANKET-Dashboards-to-WhatsApp-Complete-Guide.pdf'
doc=Manual(str(pdf),pagesize=(595.28,841.89),rightMargin=42,leftMargin=42,topMargin=42,bottomMargin=53,title='SANKET - From Dashboards to WhatsApp Digest',author='SANKET Product Documentation')
doc.multiBuild(story,onFirstPage=footer,onLaterPages=footer)
(OUT/'SANKET-Dashboards-to-WhatsApp-Complete-Guide.md').write_text('\n'.join(md),encoding='utf-8')
(OUT/'SANKET-documentation-source-manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
print(json.dumps({'pdf':str(pdf),'source_files':len(manifest),'static_entries':sum(x['static_entries'] for x in manifest),'screen_sources':len(screens)}))
