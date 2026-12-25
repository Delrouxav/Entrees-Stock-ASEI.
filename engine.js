/* Gestionnaire de fichiers ASEI — XLSX processing, offline, no network. */
(function(g){
'use strict';
const X=g.xml2js?g:(typeof require==='function'?require('xml-js'):null);
const enc=new TextEncoder(), dec=new TextDecoder('utf-8'), clone=x=>JSON.parse(JSON.stringify(x));
const fail=m=>{throw new Error(m)};
const MAX=128*1024*1024;
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc(b){let c=0xffffffff;for(let v of b)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function v(b){return new DataView(b.buffer,b.byteOffset,b.byteLength)}
function bytes(x){return x instanceof Uint8Array?x:new Uint8Array(x)}
function join(arr){let len=arr.reduce((s,b)=>s+b.length,0);if(len>MAX*3)fail('Classeur trop volumineux');let out=new Uint8Array(len),i=0;for(let b of arr){out.set(b,i);i+=b.length}return out}
async function trans(b,kind){let stream;try{stream=kind==='inflate'?new DecompressionStream('deflate-raw'):new CompressionStream('deflate-raw')}catch{fail('Moteur ZIP indisponible : actualise Chrome, Vivaldi ou Android System WebView.')}return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(stream)).arrayBuffer())}
class Zip {
 constructor(raw){
  this.raw=bytes(raw);this.entries=new Map();this.updated=new Map();let d=v(this.raw),i=this.raw.length-22;
  if(i<0)fail('Fichier XLSX invalide');for(;i>=Math.max(0,this.raw.length-65557);i--)if(d.getUint32(i,true)===0x06054b50&&i+22+d.getUint16(i+20,true)===this.raw.length)break;
  if(i<Math.max(0,this.raw.length-65557))fail('Archive ZIP illisible');
  let n=d.getUint16(i+10,true),off=d.getUint32(i+16,true);if(n===65535||d.getUint16(i+4,true)!==0||d.getUint16(i+6,true)!==0)fail('ZIP64 ou archive multi-volume non pris en charge');
  let total=0;for(let j=0;j<n;j++){if(off+46>this.raw.length||d.getUint32(off,true)!==0x02014b50)fail('Répertoire ZIP invalide');let flags=d.getUint16(off+8,true),method=d.getUint16(off+10,true),sum=d.getUint32(off+16,true),size=d.getUint32(off+20,true),un=d.getUint32(off+24,true),nl=d.getUint16(off+28,true),el=d.getUint16(off+30,true),cl=d.getUint16(off+32,true),at=d.getUint32(off+42,true);let name=dec.decode(this.raw.subarray(off+46,off+46+nl));off+=46+nl+el+cl;if(flags&1)fail('Classeur protégé par chiffrement ZIP');if(![0,8].includes(method))fail('Compression ZIP non prise en charge');if(name.startsWith('/')||name.split('/').includes('..')||this.entries.has(name))fail('Chemin ZIP invalide');if(at+30>this.raw.length||d.getUint32(at,true)!==0x04034b50)fail('En-tête ZIP invalide');let start=at+30+d.getUint16(at+26,true)+d.getUint16(at+28,true);if(start+size>this.raw.length||un>MAX||(total+=un)>MAX*3)fail('Taille ZIP invalide ou trop importante');this.entries.set(name,{method,sum,size:un,compressed:this.raw.subarray(start,start+size)});}
 }
 has(n){return this.updated.has(n)?this.updated.get(n)!==null:this.entries.has(n)}
 names(){return [...new Set([...this.entries.keys(),...this.updated.keys()])].filter(n=>this.has(n))}
 set(n,data){this.updated.set(n,typeof data==='string'?enc.encode(data):bytes(data))}
 del(n){this.updated.set(n,null)}
 async get(n){if(this.updated.has(n)){let b=this.updated.get(n);if(b===null)fail('Composant manquant : '+n);return b}let e=this.entries.get(n);if(!e)fail('Composant manquant : '+n);let b=e.method===0?e.compressed:await trans(e.compressed,'inflate');if(b.length!==e.size||crc(b)!==e.sum)fail('Intégrité ZIP incorrecte : '+n);return b}
 async text(n){return dec.decode(await this.get(n))}
 async pack(){
  let local=[],central=[],offset=0;for(let n of this.names()){let e=this.entries.get(n);if(this.updated.has(n)){let b=this.updated.get(n),c=await trans(b,'deflate');e={method:c.length<b.length?8:0,compressed:c.length<b.length?c:b,size:b.length,sum:crc(b)}}let name=enc.encode(n),h=new Uint8Array(30+name.length),d=v(h);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(8,e.method,true);d.setUint16(12,33,true);d.setUint32(14,e.sum,true);d.setUint32(18,e.compressed.length,true);d.setUint32(22,e.size,true);d.setUint16(26,name.length,true);h.set(name,30);local.push(h,e.compressed);let c=new Uint8Array(46+name.length),q=v(c);q.setUint32(0,0x02014b50,true);q.setUint16(4,20,true);q.setUint16(6,20,true);q.setUint16(8,0x800,true);q.setUint16(10,e.method,true);q.setUint16(14,33,true);q.setUint32(16,e.sum,true);q.setUint32(20,e.compressed.length,true);q.setUint32(24,e.size,true);q.setUint16(28,name.length,true);q.setUint32(42,offset,true);c.set(name,46);central.push(c);offset+=h.length+e.compressed.length}
  let cd=join(central),end=new Uint8Array(22),d=v(end);d.setUint32(0,0x06054b50,true);d.setUint16(8,central.length,true);d.setUint16(10,central.length,true);d.setUint32(12,cd.length,true);d.setUint32(16,offset,true);return join([...local,cd,end])
 }
}
const opt={compact:false,ignoreDeclaration:false,ignoreComment:false,alwaysChildren:true,trim:false,captureSpacesBetweenElements:true};
function parse(s){if(/<!DOCTYPE|<!ENTITY/i.test(s))fail('XML non autorisé dans le classeur');try{return X.xml2js(s,opt)}catch(e){fail('XML Excel illisible : '+e.message)}}
function xml(d){return X.js2xml(d,{compact:false,spaces:0})}
const E=(name,attributes={},elements=[])=>({type:'element',name,attributes,elements});
const T=text=>({type:'text',text:String(text)});
const ln=n=>n?.name?.split(':').pop();
const els=(n,name)=> (n?.elements||[]).filter(e=>e.type==='element'&&(!name||ln(e)===name));
const child=(n,name)=>els(n,name)[0];
const attr=n=>n.attributes||(n.attributes={});
const root=d=>els(d)[0];
const txt=n=>(n?.elements||[]).map(e=>e.type==='text'||e.type==='cdata'?String(e.text??e.cdata??''):txt(e)).join('');
function add(n,e){(n.elements||=[]).push(e);return e}
function remove(n,e){n.elements=(n.elements||[]).filter(x=>x!==e)}
function replace(n,e,x){n.elements[n.elements.indexOf(e)]=x}
function walk(n,fn){if(n.type==='element')fn(n);for(let e of n.elements||[])if(e.type==='element')walk(e,fn)}
function ensure(n,name,before){let x=child(n,name);if(x)return x;x=E(name);let b=before&&child(n,before);if(b)n.elements.splice(n.elements.indexOf(b),0,x);else add(n,x);return x}
const folder=p=>p.slice(0,p.lastIndexOf('/')+1);
function resolve(base,path){if(path.startsWith('/'))return path.slice(1);let out=folder(base).split('/').filter(Boolean);for(let x of path.split('/'))if(x==='..')out.pop();else if(x&&x!=='.')out.push(x);return out.join('/')}
const relpath=p=>folder(p)+'_rels/'+p.split('/').pop()+'.rels';
const NSR='http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const NSC='application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
const normalize=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const colnum=s=>{let n=0;if(!/^[A-Z]{1,3}$/.test(s))fail('Colonne invalide : '+s);for(let c of s)n=n*26+c.charCodeAt(0)-64;if(n>16384)fail('Colonne Excel hors limite');return n};
function colstr(n){let s='';for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s}
const pos=c=>{let m=/^([A-Z]+)(\d+)$/.exec(attr(c).r||'');if(!m)fail('Cellule sans référence');return [Number(m[2]),colnum(m[1])]};
const headerText=v=>v?.type==='s'?v.text:v?.value??'';
function simpleValue(c,ss){
 if(!c)return null;let a=attr(c),t=a.t||'n',val=child(c,'v'),f=child(c,'f');
 if(t==='s'){if(!val)return null;let k=Number(txt(val)),si=ss[k];if(!si)fail('Texte partagé Excel invalide');return {type:'s',text:els(si,'t').map(txt).join('')+els(si,'r').map(r=>txt(child(r,'t'))).join(''),rich:clone(si.elements||[])}} 
 if(t==='inlineStr'){let si=child(c,'is');if(!si)return null;return {type:'s',text:els(si,'t').map(txt).join('')+els(si,'r').map(r=>txt(child(r,'t'))).join(''),rich:clone(si.elements||[])}}
 if(f&&!val)fail('Formule sans résultat enregistré : '+a.r+'. Ouvre et enregistre le fichier dans Excel.');
 if(!val)return null;let value=txt(val);if(t==='str')return {type:'s',text:value};if(value==='')return null;return {type:t,value};
}
const nonempty=x=>x&&(x.type==='s'?x.text.trim()!=='':x.value!=='');
function put(c,value){
 c.elements=(c.elements||[]).filter(e=>!['v','f','is'].includes(ln(e)));
 delete attr(c).t;if(value==null)return;
 if(value.type==='s'){attr(c).t='inlineStr';add(c,E('is',{},value.rich||[E('t',{'xml:space':'preserve'},[T(value.text)])]))}
 else{if(value.type!=='n')attr(c).t=value.type;add(c,E('v',{},[T(value.value)]))}
}
class Book {
 static async open(data){let b=new Book();b.z=new Zip(data);b.wb=parse(await b.z.text('xl/workbook.xml'));b.rels=parse(await b.z.text('xl/_rels/workbook.xml.rels'));b.ct=parse(await b.z.text('[Content_Types].xml'));b.ss=b.z.has('xl/sharedStrings.xml')?els(root(parse(await b.z.text('xl/sharedStrings.xml'))),'si'):[];b.sheetNodes=els(child(root(b.wb),'sheets'),'sheet');b.date1904=['1','true'].includes(attr(child(root(b.wb),'workbookPr')||{}).date1904);b.cache=new Map();return b}
 names(){return this.sheetNodes.map(s=>attr(s).name)}
 sheetNode(name){let n=this.sheetNodes.find(s=>attr(s).name===name);if(!n)fail('Onglet introuvable : '+name);return n}
 relation(id){let n=els(root(this.rels),'Relationship').find(r=>attr(r).Id===id);if(!n)fail('Relation Excel introuvable');return n}
 path(name){return resolve('xl/workbook.xml',attr(this.relation(attr(this.sheetNode(name))['r:id'])).Target)}
 async sheet(name){if(!this.cache.has(name))this.cache.set(name,new Sheet(parse(await this.z.text(this.path(name))),this.ss));return this.cache.get(name)}
 storeSheet(name){let s=this.cache.get(name);if(s)this.z.set(this.path(name),xml(s.doc))}
}
class Sheet {
 constructor(doc,ss){this.doc=doc;this.node=root(doc);this.data=child(this.node,'sheetData');if(!this.data)fail('Onglet sans données');this.ss=ss;this.rows=new Map();for(let r of els(this.data,'row')){let n=Number(attr(r).r),cells=new Map();for(let c of els(r,'c')){let [rid,col]=pos(c);if(rid!==n)fail('Ligne Excel incohérente');cells.set(col,c)}this.rows.set(n,{node:r,cells})}}
 val(r,c){return simpleValue(this.rows.get(r)?.cells.get(c),this.ss)}
 headers(r=1){return [...(this.rows.get(r)?.cells||[])].sort((a,b)=>a[0]-b[0]).map(([c])=>({col:colstr(c),label:String(headerText(this.val(r,c)))})).filter(x=>x.label)}
 last(cols,start=2){let max=start-1;for(let [n,row] of this.rows){if(n<start)continue;for(let c of cols){let cell=row.cells.get(c);if(cell&&nonempty(simpleValue(cell,this.ss))){max=Math.max(max,n);break}}}return max}
 // A literal-only bound avoids prefilled formulas determining the proposed stock cutoff.
 lastLiteral(cols,start=2){let max=start-1;for(let [n,row] of this.rows)if(n>=start&&cols.some(c=>{let x=row.cells.get(c);return x&&!child(x,'f')&&nonempty(simpleValue(x,this.ss))}))max=Math.max(max,n);return max}
 cell(r,c,fallback){let row=this.rows.get(r);if(!row){row={node:E('row',{r:String(r)}),cells:new Map()};this.rows.set(r,row);add(this.data,row.node)}let x=row.cells.get(c);if(!x){let st=attr(fallback||{}).s;x=E('c',{r:colstr(c)+r,...(st!==undefined?{s:st}:{})});row.cells.set(c,x);add(row.node,x)}return x}
 finalize(){
  let rows=[...this.rows.entries()].sort((a,b)=>a[0]-b[0]);this.data.elements=rows.map(([n,r])=>{r.node.elements=[...r.cells.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1]).concat(els(r.node).filter(x=>ln(x)!=='c'));delete attr(r.node).spans;return r.node});
  let maxr=1,maxc=1;for(let [n,r] of rows){if(r.cells.size){maxr=Math.max(maxr,n);for(let c of r.cells.keys())maxc=Math.max(maxc,c)}}let dimension=child(this.node,'dimension');if(dimension)attr(dimension).ref='A1:'+colstr(maxc)+maxr;
 }
}
const defaults={
 parc:{pairs:'C:A,H:B,I:C,J:D,K:E',srcStart:2,dstStart:2,srcHeaders:['Numéro GLPI','Type GLPI','Fabricant','Modèle GLPI','Numéro de série GLPI'],dstHeaders:['Numéro GLPI','Type GLPI','Fabricant','Modèle GLPI','Numéro de série GLPI']},
 users:{pairs:'B:A,C:B,D:C',srcStart:2,dstStart:2,srcHeaders:['Nom de famille','Prénom','E-mails'],dstHeaders:['Nom de famille','Prénom','E-mails']},
 stock:{pairs:Array.from({length:18},(_,i)=>colstr(i+1)+':'+colstr(i+1)).join(','),srcStart:2,dstStart:3,srcHeaders:['Date Entree','Type','DA SPIE','Ref cat','Modèle','Service TAG DELL','N° ASEI','Contrôle GLP/SCCM','Code etab','Etablissement','Date sortie','Code AD Site','Type','N°ASEI','Code Machine','Reference commande','Remarque','Gestion parc']}
};
function pairs(s){let p=String(s).toUpperCase().split(/[,;\n]+/).filter(x=>x.trim()).map(x=>{let m=/^\s*([A-Z]{1,3})\s*[:=>-]+\s*([A-Z]{1,3})\s*$/.exec(x);if(!m)fail('Correspondance invalide : '+x+' (exemple C:A)');return [colnum(m[1]),colnum(m[2])]});if(!p.length||new Set(p.map(x=>x[1])).size!==p.length)fail('Colonnes de destination vides ou en double');return p}
function range(n,min,max,label){n=Number(n);if(!Number.isInteger(n)||n<min||n>max)fail(label+' incorrecte');return n}
function normHeader(x){return normalize(x).replace(/[^a-z0-9]/g,'')}
function headerWarnings(src,dst,map,cfg,kind){
 let w=[],d=defaults[kind];let check=(actual,expected,side,col)=>{if(!actual||expected&&normHeader(actual)!==normHeader(expected))w.push(side+' '+colstr(col)+' : '+(actual||'(vide)')+(expected?' — attendu '+expected:''))};
 let dp=pairs(d.pairs);for(let [sc,dc] of map){
  let j=dp.findIndex(([a,b])=>a===sc&&b===dc);
  let sh=String(headerText(src.val(cfg.srcStart-1,sc))),dh=String(headerText(dst.val(kind==='stock'&&cfg.dstStart===3?1:cfg.dstStart-1,dc)));
  check(sh,j>=0?d.srcHeaders[j]:null,'Source',sc);check(dh,j>=0?d.dstHeaders?.[j]:null,'Destination',dc);
  if(j<0)w.push('Association personnalisée '+colstr(sc)+' → '+colstr(dc));
 }
 return [...new Set(w)];
}
function parseMerge(s){let m=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(s);return m?[colnum(m[1]),Number(m[2]),colnum(m[3]),Number(m[4])]:null}
function inspectImport(src,dst,cfg,kind){
 let map=pairs(cfg.pairs);let start=range(cfg.srcStart,2,1048576,'Première ligne source'),dest=range(cfg.dstStart,2,1048576,'Première ligne destination');
 let last=cfg.last==null||cfg.last===''?src.last(map.map(x=>x[0]),start):range(cfg.last,start,1048576,'Dernière ligne');
 if(last<start)fail('Aucune donnée à importer');
 if(last-start+1>100000||dest+last-start>1048576)fail('Limite : 100 000 lignes par import');
 if(last>[...src.rows.keys()].reduce((a,b)=>Math.max(a,b),0))fail('Dernière ligne au-delà de la zone du classeur');
 let oldLast=dst.last(map.map(x=>x[1]),dest),newLast=dest+last-start;for(let m of els(child(dst.node,'mergeCells'),'mergeCell')){let box=parseMerge(attr(m).ref);if(box&&box[3]>=dest&&box[1]<=Math.max(newLast,oldLast)&&map.some(x=>x[1]>=box[0]&&x[1]<=box[2]))fail('Fusion de cellules dans la zone de destination : '+attr(m).ref)}
 let actual=0,errors=0,formulas=0;
 for(let r=start;r<=last;r++){let row=false;for(let [c] of map){let val=src.val(r,c);if(nonempty(val)){row=true;if(val.type==='e')errors++}if(child(src.rows.get(r)?.cells.get(c),'f'))formulas++}if(row)actual++}
 if(!actual)fail('Aucune valeur utile dans les lignes sélectionnées');
 return {map,start,dest,last,oldLast,newLast,actual,errors,formulas,warnings:headerWarnings(src,dst,map,{srcStart:start,dstStart:dest},kind)};
}
function updateFilter(sheet,oldLast,newLast,cols,dest){
 for(let f of els(sheet.node).filter(e=>['autoFilter','sortState'].includes(ln(e))))walk(f,n=>{
  if(!['autoFilter','sortState','sortCondition'].includes(ln(n)))return;let ref=attr(n).ref,m=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref||'');
  if(m&&Number(m[4])>=dest&&Number(m[4])<=Math.max(oldLast,newLast)+2)attr(n).ref=m[1]+m[2]+':'+m[3]+Math.max(newLast,Number(m[2]));
 });
}
function applyImport(src,dst,p){
 let fallback=new Map(p.map.map(([,c])=>[c,[...dst.rows.entries()].filter(([n,r])=>n>=p.dest&&r.cells.has(c)).sort((a,b)=>a[0]-b[0]).at(-1)?.[1].cells.get(c)]));
 for(let r=p.dest;r<=Math.max(p.oldLast,p.newLast);r++)for(let [sc,dc] of p.map){
  let old=dst.rows.get(r)?.cells.get(dc),val=r<=p.newLast?src.val(p.start+r-p.dest,sc):null;
  if(old||val!=null){let cell=old||dst.cell(r,dc,fallback.get(dc));put(cell,val);if(p.numberFormat&&val?.type==='n')p.numberFormat(src.rows.get(p.start+r-p.dest)?.cells.get(sc),cell)}
 }
 updateFilter(dst,p.oldLast,p.newLast,p.map.map(x=>x[1]),p.dest);dst.finalize();
}
function themeSignature(d){let a=[];walk(root(d),n=>{if(ln(n)==='clrScheme')a.push(els(n).map(x=>[ln(x),attr(els(x)[0]||{}).lastClr||attr(els(x)[0]||{}).val]));if(['majorFont','minorFont'].includes(ln(n)))a.push(attr(child(n,'latin')||{}).typeface)});return JSON.stringify(a)}
function count(n){attr(n).count=String(els(n).length)}
function stable(n){return JSON.stringify(n,(k,x)=>k==='attributes'&&x?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))):x)}
function mergeStyles(dst,src){
 let d=root(dst),s=root(src),maps={};let df=ensure(d,'numFmts','fonts'),sf=child(s,'numFmts'),used=new Set(els(df).map(x=>Number(attr(x).numFmtId)));let fm=new Map();
 for(let n of els(sf,'numFmt')){let a=attr(n),existing=els(df,'numFmt').find(x=>attr(x).formatCode===a.formatCode),id;if(existing)id=Number(attr(existing).numFmtId);else{id=164;while(used.has(id))id++;used.add(id);let x=clone(n);attr(x).numFmtId=String(id);add(df,x)}fm.set(Number(a.numFmtId),id)}
 count(df);if(!els(df).length)remove(d,df);
 const remap=(x,key,dict)=>{let a=attr(x);if(a[key]!==undefined){let old=Number(a[key]);if(dict instanceof Map){if(dict.has(old))a[key]=String(dict.get(old));else if(old>=164)fail('Format numérique personnalisé introuvable')}else{if(dict[old]===undefined)fail('Style Excel invalide');a[key]=String(dict[old])}}};
 // Dedup styles by exact XML structure where possible.
 function append(name,transform){let section=ensure(d,name,name==='dxfs'?'tableStyles':null),source=child(s,name);let existing=new Map(els(section).map((x,i)=>[stable(x),i]));let result=[];for(let n of els(source)){let x=clone(n);transform?.(x);let key=stable(x),i=existing.get(key);if(i===undefined){i=els(section).length;add(section,x);existing.set(key,i)}result.push(i)}count(section);return result}
 for(let k of ['fonts','fills','borders'])maps[k]=append(k);
 const formatXf=x=>{for(let [k,width] of [['fontId','fonts'],['fillId','fills'],['borderId','borders']])remap(x,k,maps[width]);remap(x,'numFmtId',fm)};
 maps.cellStyleXfs=append('cellStyleXfs',formatXf);
 maps.cellXfs=append('cellXfs',x=>{formatXf(x);remap(x,'xfId',maps.cellStyleXfs)});
 let ds=ensure(d,'cellStyles','dxfs');for(let n of els(child(s,'cellStyles'))){let x=clone(n);remap(x,'xfId',maps.cellStyleXfs);let a=attr(x),match=els(ds).find(z=>attr(z).name===a.name);if(match&&attr(match).xfId===a.xfId)continue;if(match){let i=1,name=a.name;do{a.name=name+' import '+i++}while(els(ds).some(z=>attr(z).name===a.name));delete a.builtinId;delete a.customBuiltin}add(ds,x)}count(ds);
 maps.dxfs=append('dxfs',x=>walk(x,n=>{if(ln(n)==='numFmt')remap(n,'numFmtId',fm)}));
 return maps
}
function uniqueRid(rels){let used=new Set(els(root(rels),'Relationship').map(x=>attr(x).Id));let i=1;while(used.has('rId'+i))i++;return 'rId'+i}
function override(b,path,type){let ct=root(b.ct);if(!els(ct,'Override').some(x=>attr(x).PartName==='/'+path))add(ct,E('Override',{PartName:'/'+path,ContentType:type}))}
async function extendAppMetadata(target,oldNames,name){
 let path='docProps/app.xml';if(!target.z.has(path))return;let d=parse(await target.z.text(path)),r=root(d),h=child(child(r,'HeadingPairs'),'vector'),t=child(child(r,'TitlesOfParts'),'vector');if(!h||!t)return;
 let v=els(h,'variant'),titles=els(t);let n=child(v[1],'i4');if(!n||Number(txt(n))!==oldNames.length||!oldNames.every((x,i)=>txt(titles[i])===x))return;
 n.elements=[T(oldNames.length+1)];let prefix=titles[0]?.name||'vt:lpstr',next=titles[oldNames.length];if(next)t.elements.splice(t.elements.indexOf(next),0,E(prefix,{},[T(name)]));else add(t,E(prefix,{},[T(name)]));attr(t).size=String(els(t).length);target.z.set(path,xml(d))
}
async function duplicateSheet(target,source,name){
 if(!name||name.length>31||/[\[\]:*?\/\\]/.test(name))fail('Nom d’onglet non valide');
 let src=await source.sheet(name),doc=clone(src.doc),sh=root(doc);
 // External references and unsupported dependencies must not be copied blindly.
 if(els(sh).some(n=>['drawing','legacyDrawing','legacyDrawingHF','tableParts','oleObjects','controls','extLst','pivotTableParts','picture'].includes(ln(n))))fail('Cet onglet contient des objets Excel non pris en charge par la copie intégrale V1.0.');
 let fExternal=false, sheetRefs=new Set();walk(sh,n=>{if(ln(n)==='f'){let f=txt(n);if(/\[[^\]]+\]/.test(f))fExternal=true;for(let m of f.matchAll(/(?:'([^']+)'|([\w.]+))!/g))sheetRefs.add(m[1]||m[2]);}});if(fExternal)fail('Formule liée à un classeur externe : copie intégrale refusée.');
 for(let ref of sheetRefs)if(ref!==name&&!target.names().includes(ref))fail('Onglet référencé absent de la destination : '+ref);
 if(target.z.has('xl/theme/theme1.xml')&&source.z.has('xl/theme/theme1.xml')&&themeSignature(parse(await target.z.text('xl/theme/theme1.xml')))!==themeSignature(parse(await source.z.text('xl/theme/theme1.xml'))))fail('Thèmes Excel différents : copie intégrale bloquée pour conserver les couleurs.');
 let dstyle=parse(await target.z.text('xl/styles.xml')),sstyle=parse(await source.z.text('xl/styles.xml')),styles=mergeStyles(dstyle,sstyle);
 function remap(a,k,arr){if(a[k]!==undefined){let j=arr[Number(a[k])];if(j===undefined)fail('Indice de style introuvable');a[k]=String(j)}}
 walk(sh,n=>{let a=attr(n),l=ln(n);if(['row','c'].includes(l))remap(a,'s',styles.cellXfs);if(l==='col')remap(a,'style',styles.cellXfs);remap(a,'dxfId',styles.dxfs);if(l==='c'&&a.t==='s'){let val=simpleValue(n,source.ss);if(child(n,'f')){attr(n).t='str';let v=child(n,'v');v.elements=[T(val.text)]}else put(n,val)}});
 for(let view of els(child(sh,'sheetViews'),'sheetView'))delete attr(view).tabSelected;
 let destName=target.names().find(n=>normalize(n)===normalize(name));if(destName&&destName!==name)fail('Onglet homonyme dans le fichier général : '+destName);
 let destPath,idx,relsRoot=root(target.rels),sheetNodes=child(root(target.wb),'sheets');
 if(destName){idx=target.names().indexOf(name);destPath=target.path(name);let rp=relpath(destPath);if(target.z.has(rp)){let dr=parse(await target.z.text(rp));if(els(root(dr),'Relationship').some(r=>!attr(r).Type?.endsWith('/printerSettings')))fail('L’onglet existant possède des objets liés : remplacement refusé.');target.z.del(rp)}}
 else{await extendAppMetadata(target,target.names(),name);let i=1;while(target.z.has('xl/worksheets/sheet'+i+'.xml'))i++;destPath='xl/worksheets/sheet'+i+'.xml';let rid=uniqueRid(target.rels),sid=Math.max(0,...target.sheetNodes.map(n=>Number(attr(n).sheetId)))+1;let node=E('sheet',{name,sheetId:String(sid),'r:id':rid});add(sheetNodes,node);target.sheetNodes.push(node);idx=target.sheetNodes.length-1;add(relsRoot,E('Relationship',{Id:rid,Type:NSR+'worksheet',Target:destPath.replace(/^xl\//,'')}));override(target,destPath,NSC)}
 let srp=relpath(source.path(name));if(source.z.has(srp)){let rd=parse(await source.z.text(srp));for(let r of els(root(rd),'Relationship')){let a=attr(r);if(!a.Type?.endsWith('/printerSettings')||a.TargetMode==='External')fail('Relation d’onglet non prise en charge : '+a.Type);let srcPath=resolve(source.path(name),a.Target),i=1;while(target.z.has('xl/printerSettings/asei'+i+'.bin'))i++;let path='xl/printerSettings/asei'+i+'.bin';target.z.set(path,await source.z.get(srcPath));a.Target='../printerSettings/asei'+i+'.bin';if(!els(root(target.ct),'Default').some(x=>attr(x).Extension==='bin'))add(root(target.ct),E('Default',{Extension:'bin',ContentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings'}))}target.z.set(relpath(destPath),xml(rd))}
 let defs=child(root(target.wb),'definedNames');if(defs)for(let n of els(defs,'definedName'))if(Number(attr(n).localSheetId)===idx&&attr(n).localSheetId!==undefined)remove(defs,n);
 let sidx=source.names().indexOf(name);for(let n of els(child(root(source.wb),'definedNames'),'definedName'))if(attr(n).localSheetId!==undefined&&Number(attr(n).localSheetId)===sidx){let c=clone(n);attr(c).localSheetId=String(idx);defs=defs||ensure(root(target.wb),'definedNames','calcPr');add(defs,c)}
 target.z.set(destPath,xml(doc));target.z.set('xl/styles.xml',xml(dstyle));
}
function invalidateCalc(b){let rr=root(b.rels);for(let r of els(rr,'Relationship'))if(attr(r).Type?.endsWith('/calcChain')){let path=resolve('xl/workbook.xml',attr(r).Target);b.z.del(path);remove(rr,r);for(let n of els(root(b.ct),'Override'))if(attr(n).PartName==='/'+path)remove(root(b.ct),n)}let c=ensure(root(b.wb),'calcPr','extLst');Object.assign(attr(c),{fullCalcOnLoad:'1',forceFullCalc:'1'});b.z.set('xl/workbook.xml',xml(b.wb));b.z.set('xl/_rels/workbook.xml.rels',xml(b.rels));b.z.set('[Content_Types].xml',xml(b.ct))}
async function planImport(target,configs){
 let result=[],used=new Set();for(let cfg of configs){let {kind,book,sourceSheet,targetSheet}=cfg;if(!defaults[kind])fail('Type d’import inconnu');if(target===book||target.date1904!==book.date1904)fail('Système de dates Excel incompatible');if(used.has(targetSheet))fail('Deux imports visent le même onglet');used.add(targetSheet);let src=await book.sheet(sourceSheet),dst=await target.sheet(targetSheet);let p=inspectImport(src,dst,cfg,kind);result.push({...p,kind,sourceSheet,targetSheet,src,dst,book,copyWhole:kind==='stock'&&!!cfg.copyWhole})}
 for(let p of result)if(p.copyWhole&&([...used,'Gestion  Entrée','anc','utilisateur','Feuil1','Etab'].some(n=>normalize(n)===normalize(p.sourceSheet))))fail('L’onglet daté ne doit pas écraser un onglet d’importation');
 return result;
}
async function prepareFormats(target,p){
 let d=parse(await target.z.text('xl/styles.xml')),s=parse(await p.book.z.text('xl/styles.xml')),dr=root(d),sr=root(s),dx=child(dr,'cellXfs'),sx=els(child(sr,'cellXfs')),df=ensure(dr,'numFmts','fonts'),sf=els(child(sr,'numFmts')),formats=new Map(),cached=new Map();
 let used=new Set(els(df,'numFmt').map(n=>Number(attr(n).numFmtId)));
 function format(id){if(id<164)return id;if(formats.has(id))return formats.get(id);let q=sf.find(n=>Number(attr(n).numFmtId)===id);if(!q)fail('Format source absent');let same=els(df,'numFmt').find(n=>attr(n).formatCode===attr(q).formatCode),i;if(same)i=Number(attr(same).numFmtId);else{i=164;while(used.has(i))i++;used.add(i);let x=clone(q);attr(x).numFmtId=String(i);add(df,x)}formats.set(id,i);return i}
 p.numberFormat=(sourceCell,cell)=>{let a=attr(cell),did=Number(a.s||0),source=sx[Number(attr(sourceCell||{}).s||0)],base=els(dx)[did];if(!source||!base)fail('Format de cellule introuvable');let formatId=format(Number(attr(source).numFmtId||0));if(Number(attr(base).numFmtId||0)===formatId)return;let key=did+':'+formatId;if(!cached.has(key)){let x=clone(base);attr(x).numFmtId=String(formatId);attr(x).applyNumberFormat='1';let key2=stable(x),i=els(dx).findIndex(n=>stable(n)===key2);if(i<0){i=els(dx).length;add(dx,x)}cached.set(key,i)}a.s=String(cached.get(key));};
 return ()=>{count(dx);count(df);if(!els(df,'numFmt').length)remove(dr,df);target.z.set('xl/styles.xml',xml(d));delete p.numberFormat};
}
async function execute(target,plan,acceptWarnings=false){
 if(!plan.length)fail('Aucun import sélectionné');if(!acceptWarnings&&plan.some(p=>p.warnings.length||p.errors))fail('Vérifie les différences d’en-têtes ou les valeurs en erreur avant validation');
 for(let p of plan){let save=p.kind==='stock'?await prepareFormats(target,p):null;applyImport(p.src,p.dst,p);save?.();target.storeSheet(p.targetSheet)}
 for(let p of plan)if(p.copyWhole)await duplicateSheet(target,p.book,p.sourceSheet);
 invalidateCalc(target);return await target.z.pack();
}

// Entrées de stock — a private user-provided workbook is the only template.
const stockHeaders=defaults.stock.srcHeaders;
const stringValue=x=>x==null?'':String(x.type==='s'?x.text:x.value??'').trim();
const strVal=x=>String(x??'').trim()===''?null:{type:'s',text:String(x)};
const expected=(sheet,fields)=>fields.every(([i,n])=>normHeader(stringValue(sheet.val(1,i)))===normHeader(n));
async function stockRead(raw){
 const book=await Book.open(raw),names=book.names();
 const find=n=>{let a=names.filter(x=>normalize(x)===normalize(n));if(a.length!==1)fail('Onglet '+n+' introuvable ou ambigu');return a[0]};
 const entry=find('Entré'),products=find('produit'),sites=find('Etab');
 const e=await book.sheet(entry),p=await book.sheet(products),q=await book.sheet(sites);
 if(!expected(e,stockHeaders.map((v,i)=>[i+1,v]))||!expected(p,[[2,'Type'],[4,'Ref cat'],[5,'Modèle'],[13,'Type']])||!expected(q,[[1,'Code'],[2,'Etablissement'],[4,'Code AD machine']]))fail('En-têtes du classeur différents du modèle attendu');
 const f=(sheet,r,c)=>txt(child(sheet.rows.get(r)?.cells.get(c),'f'));
 if(f(e,2,14).replace(/\$/g,'').toUpperCase()!=='G2'||f(e,2,15).replace(/[\s$]/g,'').toUpperCase()!=='CONCATENATE(L2,M2,N2)')fail('Formules N2/O2 différentes du modèle initial.');
 for(const [r,row] of e.rows)if(r>=2)for(let c=1;c<=18;c++){if((c===14||c===15)&&child(row.cells.get(c),'f'))continue;if(r===2&&c===13)continue;const v=e.val(r,c);if(nonempty(v))fail('L’onglet Entré contient déjà des données. Importe le modèle vide, pas un ancien export.');}
 const productRows=[],siteRows=[];
 for(const r of [...p.rows.keys()].sort((a,b)=>a-b))if(r>1){let v=[2,4,5,13].map(c=>stringValue(p.val(r,c)));if(v.some(Boolean))productRows.push({id:'p'+r,row:r,type:v[0],ref:v[1],model:v[2],machine:v[3]});}
 for(const r of [...q.rows.keys()].sort((a,b)=>a-b))if(r>1){let v=[1,2,4].map(c=>stringValue(q.val(r,c)));if(v.some(Boolean))siteRows.push({id:'s'+r,row:r,code:v[0],name:v[1],ad:v[2]});}
 return {book,entry,products,sites,productRows,siteRows};
}
function stockIds(first,quantity){
 const m=/^(.*?)(\d+)$/.exec(String(first).trim()),n=Number(quantity);
 if(!m||!Number.isInteger(n)||n<1||n>5000||m[2].length>25||m[1].length>60)fail('Saisis un premier numéro ASEI terminé par des chiffres et une quantité de 1 à 5 000.');
 const base=BigInt(m[2]);return Array.from({length:n},(_,i)=>m[1]+String(base+BigInt(i)).padStart(m[2].length,'0'));
}
function stockDate(s,date1904){
 if(!s)return null;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T00:00:00Z')))fail('Date invalide');
 const parsed=new Date(s+'T00:00:00Z');if(parsed.toISOString().slice(0,10)!==s||s<'1900-03-01')fail('Date invalide');
 return {type:'n',value:String((parsed.getTime()-Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30))/86400000)};
}
function formula(c,expression,result){
 put(c,null);attr(c).t='str';add(c,E('f',{},[T(expression)]));add(c,E('v',{},[T(result)]));
}
function stockValidate(rows,complete=true){
 if(!Array.isArray(rows)||!rows.length)fail('Aucune ligne de stock');
 if(rows.length>20000)fail('Limite : 20 000 lignes par export');
 const inventory=new Set(),serial=new Set();
 for(const r of rows){
   const inv=String(r.asei||'').trim(),sn=String(r.serial||'').trim(),a=inv.toUpperCase(),b=sn.toUpperCase();
   if(!a||inventory.has(a))fail('Numéro ASEI manquant ou en double : '+inv);
   if(!r.model||!String(r.model).trim())fail('Modèle manquant : '+inv);
   if(!r.date)fail('Date d’entrée manquante : '+inv);
   if(complete&&!b)fail('Numéro de série manquant : '+inv);
   if(b&&serial.has(b))fail('Numéro de série en double : '+sn);
   inventory.add(a);if(b)serial.add(b);
 }
 return true;
}
async function stockExport(raw,rows,products,sites,complete=true){
 stockValidate(rows,complete);
 let data=await stockRead(raw),b=data.book,e=await b.sheet(data.entry);
 let style=new Map(e.rows.get(2).cells);
 // Retain original worksheets, header, dimensions and print settings; clear only the sample content.
 for(let r=2;r<=rows.length+1;r++){
   const x=rows[r-2],values=[stockDate(x.date,b.date1904),strVal(x.type),strVal(x.da),strVal(x.ref),strVal(x.model),strVal(x.serial),strVal(x.asei),strVal(x.control),strVal(x.code),strVal(x.site),stockDate(x.outDate,b.date1904),strVal(x.ad),strVal(x.machine),null,null,strVal(x.order),strVal(x.note),strVal(x.park)];
   for(let c=1;c<=18;c++){
     let cell=e.cell(r,c,style.get(c));if(style.get(c)&&attr(style.get(c)).s!==undefined)attr(cell).s=attr(style.get(c)).s;
     if(c===14)formula(cell,'G'+r,String(x.asei));
     else if(c===15)formula(cell,'CONCATENATE(L'+r+',M'+r+',N'+r+')',String(x.ad||'')+String(x.machine||'')+String(x.asei));
     else put(cell,values[c-1]);
   }
 }
 // The template autofilter initially ends at row 2.
 const filter=child(e.node,'autoFilter');if(filter)attr(filter).ref='A1:R'+(rows.length+1);
 e.finalize();b.storeSheet(data.entry);
 // Only replace the list sheets if the user actually edited the editable fields. Keep other cells untouched for unchanged original rows.
 const update=async(name,initial,edited,fields,product)=>{
   if(!Array.isArray(edited)||edited.length>20000)fail('Liste invalide');
   if(JSON.stringify(initial)===JSON.stringify(edited))return;
   const sheet=await b.sheet(name),proto=new Map(sheet.rows.get(2)?.cells||[]),used=new Set();
   let next=Math.max(1,...sheet.rows.keys())+1;
   for(const item of edited){
     let orig=initial.find(x=>x.id===item.id),r=orig?.row||next++;
     if(used.has(r))fail('Liste en double');used.add(r);
     for(const [key,c] of fields)if(!orig||item[key]!==orig[key])put(sheet.cell(r,c,proto.get(c)),strVal(item[key]));
     if(product&&!orig){formula(sheet.cell(r,14,proto.get(14)),'G'+r,'0');put(sheet.cell(r,15,proto.get(15)),strVal(item.machine?item.machine+'0':''));}
     else if(product&&orig&&orig.machine!==item.machine)put(sheet.cell(r,15,proto.get(15)),strVal(item.machine?item.machine+'0':''));
   }
   for(const orig of initial)if(!used.has(orig.row)){let row=sheet.rows.get(orig.row);for(const c of row.cells.values())put(c,null);}
   sheet.finalize();b.storeSheet(name);
 };
 await update(data.products,data.productRows,products,[['type',2],['ref',4],['model',5],['machine',13]],true);
 await update(data.sites,data.siteRows,sites,[['code',1],['name',2],['ad',4]],false);
 invalidateCalc(b);return b.z.pack();
}

// V1.2 — sortie de stock : le classeur général est la source de vérité.
// Les cellules des autres onglets ne sont jamais réécrites.
const aseiKey=x=>{let s=String(x??'').trim().toUpperCase().replace(/^ASEI[\s-]*/,'').trim();return /^\d+$/.test(s)?s.replace(/^0+(?=\d)/,''):s};
async function generalRead(raw){
 const book=await Book.open(raw),find=n=>{const a=book.names().filter(x=>normalize(x)===normalize(n));if(a.length!==1)fail('Onglet '+n+' introuvable ou ambigu');return a[0]};
 const name=find('Gestion Entrée'),sheet=await book.sheet(name),sitesSheet=await book.sheet(find('Etab'));
 // Le classeur général a deux lignes d’en-tête, contrairement au modèle Entré.
 if(!expected(sheet,stockHeaders.map((v,i)=>[i+1,i===0||i===10?'Date':v]))||normHeader(stringValue(sheet.val(2,1)))!=='entree'||normHeader(stringValue(sheet.val(2,11)))!=='sortie')fail('En-têtes A:R de Gestion Entrée différents du classeur général attendu.');
 if(!expected(sitesSheet,[[1,'Code'],[2,'Etablissement']]))fail('En-têtes de l’onglet Etab non reconnus.');
 const adCols=sitesSheet.headers().filter(x=>normHeader(x.label)==='codeadmachine');
 if(adCols.length!==1)fail('Colonne Code AD machine introuvable ou ambiguë dans Etab.');
 const adCol=colnum(adCols[0].col),sites=[];
 for(const n of sitesSheet.rows.keys())if(n>1){let code=stringValue(sitesSheet.val(n,1)),site=stringValue(sitesSheet.val(n,2)),ad=stringValue(sitesSheet.val(n,adCol));if(code&&site)sites.push({code,site,ad});}
 const index=new Map();
 for(const n of sheet.rows.keys())if(n>=3){const key=aseiKey(stringValue(sheet.val(n,7)));if(key){if(!index.has(key))index.set(key,[]);index.get(key).push(n)}}
 return {book,name,sheet,sites,index};
}
function generalFind(g,asei){
 const key=aseiKey(asei),match=g.index.get(key)||[];
 if(!key||!match.length)fail('Numéro ASEI introuvable dans Gestion Entrée.');
 if(match.length!==1)fail('Numéro ASEI présent plusieurs fois : corrige le doublon dans Excel.');
 const n=match[0],value=c=>stringValue(g.sheet.val(n,c));
 return {row:n,asei:value(7),model:value(5),serial:value(6),code:value(9),site:value(10),outDate:value(11),order:value(16)};
}
function generalSite(g,code){
 const a=g.sites.filter(x=>normalize(x.code)===normalize(code));
 if(a.length!==1)fail(a.length?'Code établissement en double dans Etab.':'Code établissement introuvable dans Etab.');
 return a[0];
}
function dateDisplay(v,date1904){
 if(!v)return '';
 if(v.type==='n'&&Number.isFinite(Number(v.value))&&Number(v.value)>0&&Number(v.value)<2958466){
  const d=new Date(Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30)+Number(v.value)*86400000);
  if(Number.isFinite(d.getTime()))return d.toISOString().slice(0,10).split('-').reverse().join('/');
 }
 return stringValue(v);
}
async function dateStyle(book,cell){
 const d=parse(await book.z.text('xl/styles.xml')),r=root(d),xfs=child(r,'cellXfs'),a=attr(cell),base=els(xfs)[Number(a.s||0)];
 if(!base)fail('Style de date Excel introuvable.');
 // Retain background/borders/alignment; use built-in date format 14.
 const next=clone(base);attr(next).numFmtId='14';attr(next).applyNumberFormat='1';
 let i=els(xfs).findIndex(x=>stable(x)===stable(next));
 if(i<0){i=els(xfs).length;add(xfs,next);count(xfs);book.z.set('xl/styles.xml',xml(d));}
 a.s=String(i);
}
async function generalExit(raw,asei,code,date,order){
 const g=await generalRead(raw),hit=generalFind(g,asei),site=generalSite(g,code);
 if(hit.outDate)fail('Ce matériel possède déjà une date de sortie. Aucune modification.');
 if(!date||!String(order??'').trim()||String(order).length>250)fail('Renseigne la date de sortie et la référence de commande.');
 const s=g.sheet,n=hit.row,cell=c=>s.cell(n,c),values={9:strVal(site.code),10:strVal(site.site),11:stockDate(date,g.book.date1904),12:strVal(site.ad),16:strVal(String(order).trim())};
 for(const [c,val] of Object.entries(values))put(cell(Number(c)),val);
 await dateStyle(g.book,cell(11));
 // Formules standard, avec valeurs enregistrées pour les lecteurs sans recalcul.
 const machine=stringValue(s.val(n,13)),aseiVal=stringValue(s.val(n,7)); 
 if(machine&&site.ad){const o=cell(15),f=child(o,'f');if(!f||/^CONCATENATE\(/i.test(txt(f)))formula(o,'CONCATENATE(L'+n+',M'+n+',N'+n+')',site.ad+machine+aseiVal);}
 if(!nonempty(s.val(n,14)))formula(cell(14),'G'+n,aseiVal);
 s.finalize();g.book.storeSheet(g.name);invalidateCalc(g.book);
 return {bytes:await g.book.z.pack(),row:n,asei:hit.asei,site:site.site,date,order:String(order).trim()};
}
async function generalLineExport(raw,template,keys){
 const g=await generalRead(raw),t=await stockRead(template),b=t.book,s=await b.sheet(t.entry),style=new Map(s.rows.get(2).cells);
 if(!keys.length||keys.length>20000)fail('Aucune sortie à exporter.');
 const unique=new Set();
 for(let i=0;i<keys.length;i++){
  const h=generalFind(g,keys[i]),n=h.row,r=i+2;
  if(unique.has(n)||!h.outDate)fail('Sortie manquante ou en double.');unique.add(n);
  for(let c=1;c<=18;c++){
   const cell=s.cell(r,c,style.get(c));if(style.get(c)&&attr(style.get(c)).s!==undefined)attr(cell).s=attr(style.get(c)).s;
   const val=g.sheet.val(n,c);
   if(c===14)formula(cell,'G'+r,h.asei);
   else if(c===15)formula(cell,'CONCATENATE(L'+r+',M'+r+',N'+r+')',[12,13,7].map(k=>stringValue(g.sheet.val(n,k))).join(''));
   else {
    let v=val;
    if((c===1||c===11)&&v?.type==='n'&&b.date1904!==g.book.date1904)v={...v,value:String(Number(v.value)+(g.book.date1904?1462:-1462))};
    put(cell,v);
    if((c===1||c===11)&&v?.type==='n')await dateStyle(b,cell);
   }
  }
 }
 const filter=child(s.node,'autoFilter');if(filter)attr(filter).ref='A1:R'+(keys.length+1);
 s.finalize();b.storeSheet(t.entry);invalidateCalc(b);return b.z.pack();
}
// V1.3: append only completed receptions to the single local working copy.
const serialKey=x=>String(x??'').trim().toUpperCase();
function generalEntryPlan(g,rows){
 if(!g)fail('Choisis le classeur général.');
 if(!Array.isArray(rows)||!rows.length)return {add:[],existing:[],pending:0,conflicts:[]};
 stockValidate(rows,false);
 const serials=new Map(),seen=new Set(),conflicts=[],add=[],existing=[];let pending=0;
 for(const n of g.sheet.rows.keys())if(n>=3){
  const k=serialKey(stringValue(g.sheet.val(n,6)));
  if(k){if(!serials.has(k))serials.set(k,[]);serials.get(k).push(n)}
 }
 for(const r of rows){
  const key=aseiKey(r.asei),sn=serialKey(r.serial);
  if(!key||seen.has(key)){conflicts.push('ASEI en double ou invalide dans la saisie : '+r.asei);continue}
  seen.add(key);
  if(!sn){pending++;continue}
  const a=g.index.get(key)||[],b=serials.get(sn)||[];
  if(a.length===1&&b.length===1&&a[0]===b[0]&&normalize(stringValue(g.sheet.val(a[0],5)))===normalize(r.model)){
   existing.push(r);continue;
  }
  if(a.length||b.length){conflicts.push('ASEI '+r.asei+' / série '+r.serial+' : '+(a.length?'ASEI déjà présent (ligne '+a.join(', ')+')':'')+(a.length&&b.length?' ; ':'')+(b.length?'série déjà présente (ligne '+b.join(', ')+')':''));continue}
  // Validate both dates before any write.
  stockDate(r.date,g.book.date1904);if(r.outDate)stockDate(r.outDate,g.book.date1904);
  add.push(r);
 }
 return {add,existing,pending,conflicts};
}
function stockCellValue(x){
 const s=String(x??'').trim();
 // Numeric tags without significant leading zero or precision loss match numeric identifiers in the general workbook.
 return /^(0|[1-9]\d{0,14})$/.test(s)?{type:'n',value:s}:strVal(s);
}
async function generalAppend(raw,rows){
 const g=await generalRead(raw),p=generalEntryPlan(g,rows);
 if(p.conflicts.length)fail('Conflit : '+p.conflicts.slice(0,5).join(' ; ')+'. Aucune ligne ajoutée.');
 if(!p.add.length)return {bytes:raw,records:[],existing:p.existing.length,pending:p.pending};
 const s=g.sheet,b=g.book;
 if(els(child(s.node,'tableParts'),'tablePart').length)fail('Tableau Excel structuré : ajout non pris en charge sans risquer sa structure.');
 // Do not touch any populated row, including formulas, notes or columns outside A:R.
 let last=2,styleRow=0;
 for(const [n,row] of s.rows)if(n>=3){
  if([...row.cells.values()].some(c=>child(c,'f')||child(c,'v')&&txt(child(c,'v'))!==''||child(c,'is')&&txt(child(c,'is'))!==''))last=Math.max(last,n);
  if(stringValue(s.val(n,7)))styleRow=Math.max(styleRow,n);
 }
 const end=last+p.add.length;
 if(end>1048576)fail('Le classeur général ne dispose pas de suffisamment de lignes.');
 for(const m of els(child(s.node,'mergeCells'),'mergeCell')){
  const q=parseMerge(attr(m).ref);
  if(!q||q[0]<=18&&q[2]>=1&&q[1]<=end&&q[3]>=last+1)fail('Des cellules fusionnées empêchent l’ajout en fin de classeur.');
 }
 const styles=s.rows.get(styleRow)?.cells||new Map(),dateStyles=new Map(),records=[];
 for(let i=0;i<p.add.length;i++){
  const r=p.add[i],n=last+i+1,tag=stockCellValue(r.asei);
  const values=[stockDate(r.date,b.date1904),strVal(r.type),strVal(r.da),strVal(r.ref),strVal(r.model),strVal(r.serial),tag,strVal(r.control),strVal(r.code),strVal(r.site),stockDate(r.outDate,b.date1904),strVal(r.ad),strVal(r.machine),null,null,strVal(r.order),strVal(r.note),strVal(r.park)];
  for(let c=1;c<=18;c++){
   const cell=s.cell(n,c,styles.get(c));
   if(c===14){formula(cell,'G'+n,String(r.asei).trim());if(tag.type==='n')delete attr(cell).t}
   else if(c===15)formula(cell,'CONCATENATE(L'+n+',M'+n+',N'+n+')',[r.ad,r.machine,r.asei].map(x=>String(x??'').trim()).join(''));
   else put(cell,values[c-1]);
   if((c===1||c===11)&&values[c-1]){
    const before=String(attr(cell).s||0);
    if(dateStyles.has(before))attr(cell).s=dateStyles.get(before);
    else{await dateStyle(b,cell);dateStyles.set(before,attr(cell).s)}
   }
  }
  records.push({asei:r.asei,serial:r.serial,model:r.model,date:r.date,row:n});
 }
 const filter=child(s.node,'autoFilter');
 if(filter){
  const ref=attr(filter).ref||'',m=/^(A\d+:R)(\d+)$/i.exec(ref);
  if(m){
   const newEnd=Math.max(Number(m[2]),end);attr(filter).ref=m[1]+newEnd;
   const sid=String(b.names().indexOf(g.name));
   for(const name of els(child(root(b.wb),'definedNames'),'definedName')){
    if(attr(name).name==='_xlnm._FilterDatabase'&&attr(name).localSheetId===sid){
     const t=txt(name),d=/^(.*!\$A\$\d+:\$R\$)(\d+)$/i.exec(t);
     if(d)name.elements=[T(d[1]+Math.max(Number(d[2]),newEnd))];
    }
   }
  }
 }
 s.finalize();b.storeSheet(g.name);invalidateCalc(b);
 return {bytes:await b.z.pack(),records,existing:p.existing.length,pending:p.pending};
}

// The follow-up is computed from Gestion Entrée, not from PV history.
const MATERIAL_FILTERS=[['all','Tous les matériels'],['available','Disponibles en stock'],['noOrder','Sans numéro de commande'],['assignedNoOrder','Affectés sans commande'],['noDelivery','Sans date de livraison'],['noExit','Sans date de sortie']];
function materialDate(v,date1904){
 let s=dateDisplay(v,date1904),m=/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
 if(!m){let iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(iso)m=[s,iso[3],iso[2],iso[1]]}
 if(!m)return '';
 // The two-header general workbook uses US-style text dates (as in PV Déploiement).
 // Native Excel date numbers were already converted to French order by dateDisplay.
 if(v?.type==='s'&&/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}$/.test(s)&&Number(m[1])<=12){m=[m[0],m[2],m[1],m[3]]}
 const iso=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
 try{stockDate(iso,false);return iso.split('-').reverse().join('/')}catch{return ''}
}
function materialItems(g){
 if(!g)return [];
 const codes=new Set(g.sites.map(s=>normalize(s.code))),names=new Set(g.sites.map(s=>normalize(s.site)));
 return [...g.index.values()].map(ns=>{
  const n=ns[0],val=c=>stringValue(g.sheet.val(n,c)),code=val(9),site=val(10),order=val(16);
  const delivery=materialDate(g.sheet.val(n,1),g.book.date1904),exitRaw=val(11),exit=materialDate(g.sheet.val(n,11),g.book.date1904);
  const assigned=codes.has(normalize(code))||names.has(normalize(site)),noOrder=!order,stockMarker=x=>!x||/^stock(?:\s|$)/i.test(normalize(x));
  const available=ns.length===1&&!assigned&&stockMarker(code)&&stockMarker(site)&&noOrder&&(!exitRaw||exitRaw==='0')&&!!val(6)&&!!val(5);
  const status=ns.length>1?'Doublon ASEI ('+ns.length+' lignes)':exit?'Réservé / sorti':available?'Disponible':assigned?'Affecté':order?'Commande renseignée':'À vérifier';
  return {asei:val(7),serial:val(6),model:val(5)||'Modèle non renseigné',type:({wifi:'Borne',moniteur:'Écran',ecran:'Écran',accessoires:'Station d’accueil',accessoire:'Station d’accueil',stationdaccueil:'Station d’accueil'})[normHeader(val(2))]||val(2)||'Non renseigné',code,site,order,delivery,exit,noOrder,assignedNoOrder:assigned&&noOrder,noDelivery:!delivery,noExit:!exit,available,status};
 });
}
function materialFiltered(items,filter='all',query=''){
 const q=normalize(query);
 return items.filter(x=>(filter==='all'||x[filter]===true)&&normalize([x.asei,x.serial,x.model,x.order,x.site,x.code,x.type].join(' ')).includes(q));
}
function materialGroups(items,sort='name'){
 const groups=new Map();
 for(const x of items){const k=normalize(x.type);if(!groups.has(k))groups.set(k,{type:x.type,models:new Map(),count:0});let g=groups.get(k);g.count++;
  const m=normalize(x.model);if(!g.models.has(m))g.models.set(m,{model:x.model,items:[]});g.models.get(m).items.push(x);
 }
 const cmp=(a,b)=>a.localeCompare(b,'fr',{numeric:true});
 return [...groups.values()].sort((a,b)=>(sort==='qty'?b.count-a.count:0)||cmp(a.type,b.type)).map(g=>({type:g.type,count:g.count,models:[...g.models.values()].sort((a,b)=>(sort==='qty'?b.items.length-a.items.length:0)||cmp(a.model,b.model)).map(m=>({...m,items:m.items.slice().sort((a,b)=>cmp(a.asei,b.asei))}))}));
}
async function materialExport(items,sort='name'){
 const groups=materialGroups(items,sort),sheets=[
  ['Quantités',[['Type','Quantité'],...groups.map(g=>[g.type,g.count])]],
  ['Quantités par modèle',[['Catégorie','Modèle','Quantité'],...groups.flatMap(g=>g.models.map(m=>[g.type,m.model,m.items.length]))]],
  ['Matériels',[['Catégorie','Modèle','ASEI','Série','Commande','Code établissement','Établissement','Livraison','Sortie','Statut'],...groups.flatMap(g=>g.models.flatMap(m=>m.items.map(x=>[g.type,m.model,x.asei,x.serial,x.order,x.code,x.site,x.delivery,x.exit,x.status])))]]];
 const empty=new Uint8Array(22);v(empty).setUint32(0,0x06054b50,true);const z=new Zip(empty);
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/package/2006/relationships',decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 z.set('[Content_Types].xml',decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="'+NSC+'"/>').join('')+'</Types>');
 z.set('_rels/.rels',decl+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+NSR+'officeDocument" Target="xl/workbook.xml"/></Relationships>');
 z.set('xl/workbook.xml',decl+xml({elements:[E('workbook',{xmlns:ns,'xmlns:r':NSR.slice(0,-1)},[E('sheets',{},sheets.map(([name],i)=>E('sheet',{name,sheetId:String(i+1),'r:id':'rId'+(i+1)})))])]}));
 z.set('xl/_rels/workbook.xml.rels',decl+'<Relationships xmlns="'+rel+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+NSR+'worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId4" Type="'+NSR+'styles" Target="styles.xml"/></Relationships>');
 z.set('xl/styles.xml',decl+'<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF13666D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
 for(let i=0;i<sheets.length;i++){
  const [,matrix]=sheets[i],width=i===2?[24,36,16,24,24,20,36,16,16,26]:i===1?[28,42,14]:[32,14],last=colstr(matrix[0].length)+matrix.length;
  const sh=E('worksheet',{xmlns:ns},[E('dimension',{ref:'A1:'+last}),E('sheetViews',{},[E('sheetView',{workbookViewId:'0'},[E('pane',{ySplit:'1',topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'})])]),E('cols',{},width.map((w,j)=>E('col',{min:String(j+1),max:String(j+1),width:String(w),customWidth:'1'})))]);
  const sd=add(sh,E('sheetData'));
  matrix.forEach((vals,j)=>{let r=add(sd,E('row',{r:String(j+1)}));vals.forEach((x,k)=>{
    const date=i===2&&j>0&&(k===7||k===8)&&x,cell=add(r,E('c',{r:colstr(k+1)+(j+1),s:String(j===0?1:date?2:0)}));
    put(cell,date?stockDate(x.split('/').reverse().join('-'),false):typeof x==='number'?{type:'n',value:String(x)}:strVal(x));
  })});
  add(sh,E('autoFilter',{ref:'A1:'+last}));
  z.set('xl/worksheets/sheet'+(i+1)+'.xml',decl+xml({elements:[sh]}));
 }
 return z.pack();
}

// Inventaire RJ45 autonome. Le fichier ne contient ni données du parc ni listes internes.
const cableDefaults=()=>({colors:['Vert','Jaune','Bleu','Violet','Noir','Rose','Rouge','Marron','Orange','Blanc'],lengths:[0.5,1,2,3],quantities:{}});
const cableKey=(color,length)=>JSON.stringify([normalize(color),Number(length)]);
function cableLength(x){const s=String(x).trim().replace(',','.');if(!/^\d+(?:\.\d{1,3})?$/.test(s))fail('Longueur invalide (en mètres).');const n=Number(s);if(!(n>0&&n<=1000))fail('Longueur comprise entre 0,001 et 1 000 m.');return n}
function cableQuantity(x){if(String(x).trim()==='')return 0;let n=Number(x);if(!Number.isSafeInteger(n)||n<0||n>999999)fail('Quantité entière entre 0 et 999 999.');return n}
function cableAdd(data,kind,value){
 if(kind==='color'){let x=String(value).trim();if(!x||x.length>40||data.colors.length>=100)fail('Couleur invalide ou limite atteinte.');if(data.colors.some(c=>normalize(c)===normalize(x)))fail('Couleur déjà présente.');return {...data,colors:[...data.colors,x]}}
 if(kind==='length'){let x=cableLength(value);if(data.lengths.includes(x))fail('Longueur déjà présente.');if(data.lengths.length>=50)fail('Limite de longueurs atteinte.');return {...data,lengths:[...data.lengths,x].sort((a,b)=>a-b)}}
 fail('Liste de câbles inconnue.');
}
async function cableExport(data,date){
 stockDate(date,false);
 const empty=new Uint8Array(22);v(empty).setUint32(0,0x06054b50,true);const z=new Zip(empty);
 const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/package/2006/relationships';
 const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 z.set('[Content_Types].xml',decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="'+NSC+'"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
 z.set('_rels/.rels',decl+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+NSR+'officeDocument" Target="xl/workbook.xml"/></Relationships>');
 z.set('xl/workbook.xml',decl+'<workbook xmlns="'+ns+'" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Câbles RJ45" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>');
 z.set('xl/_rels/workbook.xml.rels',decl+'<Relationships xmlns="'+rel+'"><Relationship Id="rId1" Type="'+NSR+'worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+NSR+'styles" Target="styles.xml"/></Relationships>');
 z.set('xl/styles.xml',decl+'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF13666D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
 const sheet=E('worksheet',{xmlns:ns},[E('sheetViews',{},[E('sheetView',{workbookViewId:'0'},[E('pane',{ySplit:'3',xSplit:'1',topLeftCell:'B4',activePane:'bottomRight',state:'frozen'})])]),E('cols',{},[E('col',{min:'1',max:'1',width:'24',customWidth:'1'}),E('col',{min:'2',max:String(data.lengths.length+2),width:'14',customWidth:'1'})])]),sd=add(sheet,E('sheetData'));
 const row=(n,vals,style=0)=>{const a=add(sd,E('row',{r:String(n)}));vals.forEach((value,i)=>{const c=add(a,E('c',{r:colstr(i+1)+n,s:String(style)}));put(c,typeof value==='number'?{type:'n',value:String(value)}:strVal(value));});};
 row(1,['Inventaire des câbles RJ45'],1);row(2,['Date',date.split('-').reverse().join('/')]);row(3,['Couleur',...data.lengths.map(n=>String(n).replace('.',',')+' m'),'Total'],1);
 const totals=data.lengths.map(()=>0);
 data.colors.forEach((color,i)=>{const counts=data.lengths.map((n,j)=>{const q=cableQuantity(data.quantities[cableKey(color,n)]??0);totals[j]+=q;return q});row(4+i,[color,...counts,counts.reduce((a,b)=>a+b,0)]);});
 row(4+data.colors.length,['Total',...totals,totals.reduce((a,b)=>a+b,0)],1);
 z.set('xl/worksheets/sheet1.xml',decl+xml({elements:[sheet]}));return z.pack();
}

const api={generalEntryPlan,generalAppend,MATERIAL_FILTERS,materialItems,materialFiltered,materialGroups,materialExport,generalRead,generalFind,generalSite,generalExit,generalLineExport,aseiKey,dateDisplay,cableDefaults,cableKey,cableLength,cableQuantity,cableAdd,cableExport,Zip,Book,defaults,normalize,pairs,colstr,colnum,planImport,execute,crc,stockRead,stockIds,stockValidate,stockExport};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.ASEIEngine=api
})(typeof globalThis!=='undefined'?globalThis:this);
