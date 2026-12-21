from pathlib import Path
import pymupdf as fitz
from PIL import Image, ImageDraw
import json
p=Path('output/pdf/SANKET-Dashboards-to-WhatsApp-Complete-Guide.pdf')
d=fitz.open(p);bad=[];sheets=[]
for i,page in enumerate(d):
 if i%24==0:
  canvas=Image.new('RGB',(1000,1500),'#d5d5d5');draw=ImageDraw.Draw(canvas);sheets.append(canvas)
 pix=page.get_pixmap(matrix=fitz.Matrix(.38,.38))
 im=Image.frombytes('RGB',[pix.width,pix.height],pix.samples);im.thumbnail((238,228))
 x=(i%4)*250;y=((i%24)//4)*250
 canvas.paste(im,(x,y+19));draw.text((x+5,y+3),str(i+1),fill='black')
 for b in page.get_text('blocks'):
  if b[1]<790 and (b[0]<40 or b[2]>556 or b[3]>791):bad.append((i+1,b[:4]))
for i,s in enumerate(sheets):s.save('tmp/pdfs/current-contact-'+str(i+1)+'.png')
for i in [0,1,6,9,15,len(d)-1]:
 d[i].get_pixmap(matrix=fitz.Matrix(1.2,1.2)).save('tmp/pdfs/current-detail-'+str(i+1)+'.png')
result={'pages':len(d),'characters':sum(len(p.get_text()) for p in d),'images':sum(len(p.get_images()) for p in d),'content_boundary_issues':bad,'replacement_glyphs':sum(p.get_text().count(chr(65533)) for p in d)}
Path('tmp/pdfs/document-validation.json').write_text(json.dumps(result,indent=2))
print(json.dumps(result))
