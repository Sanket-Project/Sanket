const fs=require('fs'),path=require('path');
const ts=require('../../frontend/node_modules/typescript');
const root=path.resolve('frontend/src');
const files=[]; function walk(p){for(const e of fs.readdirSync(p,{withFileTypes:true})){const q=path.join(p,e.name);if(e.isDirectory())walk(q);else if(/\.(tsx?|json)$/.test(q)&&!/(\.test\.|\.spec\.)/.test(q))files.push(q)}}walk(root);
const out=[];
const props=new Set(['title','label','description','placeholder','hint','message','reason','caption','header','text','detail','name','heading','subheading','eyebrow','emptyMessage','errorTitle','retryLabel','unavailableReason','note','changeLabel','rangeDescription','unitLabel','aria-label','alt','tip','use','badge','desc','confirmLabel','cancelLabel','emptyTitle','emptyReason','loadingLabel','successMessage','errorMessage']);
for(const file of files){const source=fs.readFileSync(file,'utf8');const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true,file.endsWith('tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);const entries=[];
 function add(node,text,kind){text=text.trim();if(!text||!/[A-Za-z\u0900-\u0fff]/.test(text))return;const line=ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1;entries.push({line,text,kind});}
 function visit(n){
 if(ts.isJsxText(n))add(n,n.text.replace(/\s+/g,' '),'visible text');
 else if(ts.isJsxAttribute(n)&&props.has(n.name.getText(ast))&&n.initializer){const v=n.initializer;if(ts.isStringLiteral(v))add(n,v.text,n.name.getText(ast));else if(ts.isJsxExpression(v)&&v.expression&&(ts.isStringLiteral(v.expression)||ts.isTemplateExpression(v.expression)||ts.isNoSubstitutionTemplateLiteral(v.expression)))add(n,v.expression.getText(ast),'dynamic '+n.name.getText(ast));}
 else if(ts.isPropertyAssignment(n)&&props.has(n.name.getText(ast).replace(/['"]/g,''))&&(ts.isStringLiteral(n.initializer)||ts.isTemplateExpression(n.initializer)||ts.isNoSubstitutionTemplateLiteral(n.initializer)))add(n,ts.isStringLiteral(n.initializer)?n.initializer.text:n.initializer.getText(ast),'configured '+n.name.getText(ast));
 else if((ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n)||ts.isTemplateExpression(n))&&!ts.isJsxAttribute(n.parent)&&!ts.isPropertyAssignment(n.parent)&&!ts.isImportDeclaration(n.parent)&&!ts.isExportDeclaration(n.parent)){
 const s=ts.isTemplateExpression(n)?n.getText(ast):n.text;
 if((/\s/.test(s)&&s.length>10&&!/^(?:[@./]|https?:|[a-z-]+:)/.test(s)&&!/(?:flex|grid|rounded|text-|bg-|border-|px-|py-|font-|items-|space-|w-full|h-\d|rgba\(|var\(--)/.test(s))||/toast\.(success|error)/.test(n.parent.getText(ast)))add(n,s,'conditional/message');
 else if(s.length<100&&/^[A-Z][a-zA-Z0-9 /&().,%+−-]*$/.test(s)&&!ts.isCallExpression(n.parent))add(n,s,'short label / option');
 }
 ts.forEachChild(n,visit);
 }visit(ast);
 const seen=new Set();const unique=entries.filter(e=>{const k=e.line+'|'+e.text;if(seen.has(k))return false;seen.add(k);return true});
 if(unique.length)out.push({file:path.relative(process.cwd(),file).replace(/\\/g,'/'),entries:unique});
}
fs.writeFileSync('tmp/pdfs/ui_inventory.json',JSON.stringify(out,null,2));
console.log(JSON.stringify({files:out.length,entries:out.reduce((n,f)=>n+f.entries.length,0)}));
for(const f of out.filter(f=>/pages\/(?!landing|industries|onboarding|detail)/.test(f.file))) console.log(f.file+': '+f.entries.filter(e=>['title','label'].includes(e.kind)).map(e=>e.text).join(' | '));
