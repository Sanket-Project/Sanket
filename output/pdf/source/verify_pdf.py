from pathlib import Path
import json
import pymupdf
from PIL import Image,ImageOps,ImageDraw
root=Path.cwd();tmp=root/'tmp/pdfs';pdf=pymupdf.open(root/'output/pdf/SANKET_Complete_Feature_and_Interface_Guide.pdf')
bad=[];texts=[]
for i,page in enumerate(pdf):
    text=page.get_text();texts.append(text)
    if len(text)<80:bad.append((i+1,'unexpectedly little text'))
    for block in page.get_text('dict')['blocks']:
        if 'lines' not in block:continue
        for line in block['lines']:
            box=line['bbox']
            if box[0]<40 or box[2]>page.rect.width-39 or box[1]<10 or box[3]>page.rect.height-14:bad.append((i+1,'text outside bounds',box))
    pix=page.get_pixmap(matrix=pymupdf.Matrix(.35,.35),alpha=False)
    image=Image.frombytes('RGB',[pix.width,pix.height],pix.samples)
    image.save(tmp/f'page-{i+1:03}.png')
for start in range(0,len(pdf),40):
    canvas=Image.new('RGB',(1100,8*177),(220,225,230));draw=ImageDraw.Draw(canvas)
    for j in range(start,min(start+40,len(pdf))):
        im=Image.open(tmp/f'page-{j+1:03}.png');im.thumbnail((204,150))
        x=((j-start)%5)*220+8;y=((j-start)//5)*177+17
        canvas.paste(im,(x,y));draw.text((x,y-14),str(j+1),fill='black')
    canvas.save(tmp/f'contact-{start//40+1}.png')
full='\n'.join(texts)
required=['Forecast snapshot','Best selling products','Inventory snapshot','Stockout risk','Orders due','Buying sheet email','Minimum confidence','Realised savings','Confirm QA Release','Summary language','Product attributes','Reorder point','In Production','Reply STOP','Working capital']
missing=[s for s in required if s not in full]
report={'pages':len(pdf),'text_characters':len(full),'bounds_issues':bad,'missing_expected_terms':missing,'size_bytes':(root/'output/pdf/SANKET_Complete_Feature_and_Interface_Guide.pdf').stat().st_size}
(tmp/'pdf_qa.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
# Representative pages at reading resolution.
for index in [0,1,3,4,20,30,44,75,120,len(pdf)-1]:
    pdf[index].get_pixmap(matrix=pymupdf.Matrix(1.3,1.3)).save(tmp/f'review-{index+1}.png')
