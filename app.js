'use strict';
const $=id=>document.getElementById(id), E=ASEIEngine, KEY='asei-entrees-stock-v1';
const native=window.NativeStock, FOLDER=StockExportFolder, GF=StockGeneralFile;
const XLSX_MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
let generalHandle=null, generalFileInfo={name:"",permission:"absent"}, exportHandle=null,folderReady=false, exportFolderInfo={name:'',permission:'absent'};
let state={template:null,name:'',products:[],sites:[],rows:[],generalRaw:null,generalName:'',generalExits:[],generalEntries:[],generalBaseline:null,generalBound:false,generalDirty:false,lastGeneralBackup:null,cables:E.cableDefaults()},db,editing,stream,generation=0,nativeBusy=false,busy=false,persistQueue=Promise.resolve();
const norm=x=>String(x??'').trim().toUpperCase();
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const today=()=>{let d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const message=(m='',err=false)=>{$('status').textContent=m;$('status').classList.toggle('error',err)};
const fail=e=>{const m=e.message||String(e);message(m,true);if($('editor').open)alert(m)};
function openDB(){return new Promise((ok,no)=>{const r=indexedDB.open(KEY,1);r.onupgradeneeded=()=>r.result.createObjectStore('work');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
function readDB(){return new Promise((ok,no)=>{const r=db.transaction('work').objectStore('work').get('state');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
function persist(){const snap={...state,products:state.products.map(x=>({...x})),sites:state.sites.map(x=>({...x})),rows:state.rows.map(x=>({...x}))};if(native?.saveState){const payload=JSON.stringify({...snap,template:snap.template?b64(new Uint8Array(snap.template)):null,generalRaw:snap.generalRaw?b64(new Uint8Array(snap.generalRaw)):null});const result=native.saveState(payload);if(result!=='OK')return Promise.reject(Error(result));return Promise.resolve()};persistQueue=persistQueue.catch(()=>{}).then(()=>new Promise((ok,no)=>{const t=db.transaction('work','readwrite');t.objectStore('work').put(snap,'state');t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error||Error('Enregistrement interrompu'));}));return persistQueue}
async function commit(next){if(!db)throw Error('Stockage local indisponible : aucune modification enregistrée.');const previous=state;state=next;try{await persist()}catch(e){state=previous;fail(Error('Enregistrement local impossible. '+e.message));render();throw e}render()}
const active=()=>state.rows.find(r=>!norm(r.serial));
const options=(node,list,empty,fn)=>{const old=node.value;node.replaceChildren(new Option(empty,''),...list.map(x=>new Option(fn(x),x.id)));if(list.some(v=>v.id===old))node.value=old};
function rowNode(parent,values,actions){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=v??'';tr.append(td)}const td=document.createElement('td');for(const [label,fn,cls] of actions){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls||'';b.onclick=fn;td.append(b)}tr.append(td);parent.append(tr);return tr}
function modelLabel(p){return [p.model,p.type,p.ref].filter(Boolean).join(' · ')}
function siteLabel(s){return [s.code,s.name,s.ad].filter(Boolean).join(' · ')}
function controls(){const ready=!!state.template&&!!db&&!busy&&!nativeBusy;for(const id of ['generate','newProduct','newSite'])$(id).disabled=!ready;for(const id of ['scanCamera','addSerial','serial'])$(id).disabled=!ready||!active();$('clearRows').disabled=!ready||!state.rows.length;$('export').disabled=!ready||!state.rows.length||!folderReady;$('templateFile').disabled=!db||busy||nativeBusy;const ok=!!db&&!busy&&!nativeBusy;const supported=!!native?.chooseExportFolder||typeof window.showDirectoryPicker==='function';$('chooseExportFolder').disabled=!ok||!supported;$('authorizeExportFolder').disabled=!ok;$('forgetExportFolder').disabled=!ok;newControls();}
function renderRows(){let q=norm($('search').value),f=$('filter').value,parent=$('rows');parent.replaceChildren();let filtered=state.rows.filter(r=>(!q||[r.asei,r.serial,r.model,r.site].some(v=>norm(v).includes(q)))&&(f==='all'||f==='done'&&norm(r.serial)||f==='pending'&&!norm(r.serial)));for(const r of filtered.slice(0,1000)){let tr=rowNode(parent,[r.asei,r.model,r.serial||'À scanner',r.site,[r.ad,r.machine,r.asei].join('')],[['Modifier',()=>edit('row',r)],['Effacer',()=>remove('row',r),'danger']]);tr.cells[2].className=r.serial?'done':'pending'}if(!filtered.length){let tr=parent.insertRow();let td=tr.insertCell();td.colSpan=6;td.textContent='Aucun matériel à afficher.'}$('rowCount').textContent=filtered.length+' ligne(s) affichable(s)'+(filtered.length>1000?' · Affichage limité à 1 000, utiliser la recherche':'')+' / '+state.rows.length;}
function renderLists(){for(const [kind,id,search,fields] of [['products','productRows','productSearch',['type','ref','model','machine']],['sites','siteRows','siteSearch',['code','name','ad']]]){const el=$(id),q=norm($(search).value);el.replaceChildren();for(const x of state[kind].filter(x=>fields.some(f=>norm(x[f]).includes(q))))rowNode(el,fields.map(f=>x[f]),[['Modifier',()=>edit(kind,x)],['Supprimer',()=>remove(kind,x),'danger']]);}}
function updateRange(){try{const a=E.stockIds($('first').value,$('quantity').value);$('range').textContent=a.length+' ligne(s) · '+a[0]+' → '+a.at(-1)}catch{$('range').textContent=''}}
function render(){ $('templateStatus').textContent=state.template?state.name+' · '+state.products.length+' produits · '+state.sites.length+' établissements':'Aucun classeur chargé. Choisis le fichier Excel « entre stock.xlsx ».';options($('model'),state.products,'Choisir un modèle',modelLabel);options($('site'),state.sites,'Non affecté',siteLabel);const count=state.rows.filter(r=>norm(r.serial)).length,n=active();$('progress').textContent=count+' / '+state.rows.length;$('bar').style.width=(state.rows.length?100*count/state.rows.length:0)+'%';$('next').textContent=n?.asei||(state.rows.length?'Réception complète':'—');$('nextModel').textContent=n?.model||'';renderRows();renderLists();updateRange();renderGeneral();renderCable();controls();}
async function guard(fn){if(busy||nativeBusy)return;busy=true;controls();try{await fn()}catch(e){fail(e)}finally{busy=false;controls()}}
$('templateFile').onchange=()=>{let f=$('templateFile').files[0];if(!f)return;$('templateFile').value='';guard(async()=>{if(state.template&&!confirm('Remplacer le modèle et les listes locales ? Les lignes déjà saisies seront conservées.'))return;if(f.size>20*1024*1024)throw Error('Classeur trop volumineux');const raw=await f.arrayBuffer(),a=await E.stockRead(raw);await commit({...state,template:raw,name:f.name,products:a.productRows,sites:a.siteRows});message('Modèle lu : '+a.productRows.length+' produits et '+a.siteRows.length+' établissements.');})};
$('model').onchange=()=>{$('machine').value=state.products.find(p=>p.id===$('model').value)?.machine||''};
$('first').oninput=$('quantity').oninput=updateRange;
$('batchForm').onsubmit=async e=>{e.preventDefault();await guard(async()=>{if(!state.template)throw Error('Choisis d’abord le modèle Excel.');let p=state.products.find(x=>x.id===$('model').value),s=state.sites.find(x=>x.id===$('site').value);if(!p)throw Error('Sélectionne le modèle de matériel.');let ids=E.stockIds($('first').value,$('quantity').value);const newRows=ids.map(asei=>({id:uid(),date:$('entryDate').value,type:p.type,da:$('da').value.trim(),ref:p.ref,model:p.model,serial:'',asei,control:'',code:s?.code||'',site:s?.name||'',outDate:'',ad:s?.ad||'',machine:$('machine').value.trim(),order:$('order').value.trim(),note:$('note').value.trim(),park:''}));const rows=[...state.rows,...newRows];E.stockValidate(rows,false);await commit({...state,rows});message(ids.length+' ligne(s) créées. Scanner à partir de '+active().asei+'.');$('first').value='';updateRange()});if(active())$('serial').focus()};
function acceptCodes(codes){let rows=state.rows.map(x=>({...x})),added=0,dupes=0;for(let value of codes){let code=String(value??'').trim();if(!code||code.length>250)continue;if(rows.some(r=>norm(r.serial)===norm(code))){dupes++;continue}let target=rows.find(r=>!norm(r.serial));if(!target)break;target.serial=code;added++}return {rows,added,dupes};}
async function fill(codes){const x=acceptCodes(codes);if(!x.added){message(x.dupes?'Numéro de série déjà utilisé : aucune ligne modifiée.':'Aucune ligne disponible ou code invalide.',true);return false}await commit({...state,rows:x.rows});message(x.added+' numéro(s) de série enregistré(s).'+(x.dupes?' '+x.dupes+' doublon(s) ignoré(s).':'')+(active()?' Suivant : '+active().asei:' Réception complète.'));return true}
$('serialForm').onsubmit=async e=>{e.preventDefault();const code=$('serial').value;await guard(async()=>{if(await fill([code]))$('serial').value=''});if(active()){$('serial').focus();$('serial').select()}};
function stop(){generation++;if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;$('video').srcObject=null;$('video').hidden=true;$('stopCamera').hidden=true;$('torch').hidden=true}
$('stopCamera').onclick=stop;$('torch').onclick=async()=>{try{let t=stream.getVideoTracks()[0];await t.applyConstraints({advanced:[{torch:!t.getSettings().torch}]})}catch(e){fail(e)}};
$('scanCamera').onclick=async()=>{if(!active()||busy||nativeBusy)return;stop();if(window.NativeStock){nativeBusy=true;controls();try{const seen=JSON.stringify(state.rows.filter(r=>norm(r.serial)).map(r=>r.serial)),targets=JSON.stringify(state.rows.filter(r=>!norm(r.serial)).slice(0,500).map(r=>r.asei));if(seen.length+targets.length>300000)throw Error('Session trop importante : exportez le stock et réduisez le nombre de lignes ou utilisez la douchette.');NativeStock.scanContinuous(seen,targets)}catch(e){nativeBusy=false;controls();fail(e)}return}if(!window.BarcodeDetector||!navigator.mediaDevices?.getUserMedia){message('Reconnaissance caméra indisponible sur ce navigateur. Utilise Android, une douchette USB/Bluetooth ou la saisie manuelle.',true);return}const token=generation;try{let cam=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920}},audio:false});if(token!==generation){cam.getTracks().forEach(t=>t.stop());return}stream=cam;$('video').srcObject=cam;$('video').hidden=false;$('stopCamera').hidden=false;$('torch').hidden=!cam.getVideoTracks()[0].getCapabilities?.().torch;await $('video').play();let detector=new BarcodeDetector(),last=0;while(token===generation&&active()){let found=await detector.detect($('video'));if(token!==generation)break;if(found.length&&!busy&&Date.now()-last>=1200){last=Date.now();await guard(async()=>{if(await fill([found[0].rawValue]))navigator.vibrate?.(80)})}await new Promise(r=>setTimeout(r,200))}if(token===generation)stop()}catch(e){if(token===generation){stop();fail(e)}}};
window.nativeStockCodes=async codes=>{nativeBusy=false;controls();if(Array.isArray(codes)&&codes.length)await guard(()=>fill(codes));else message('Session de scan terminée sans nouveau code.')};
window.nativeStockError=m=>{nativeBusy=false;controls();message(m,true)};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!nativeBusy)stop()});
for(const b of document.querySelectorAll('nav button'))b.onclick=()=>{stop();for(const n of document.querySelectorAll('nav button'))n.classList.toggle('selected',n===b);for(const n of document.querySelectorAll('.view'))n.hidden=n.id!==b.dataset.view;$('templatePanel').hidden=['cables','outgoing','tracking'].includes(b.dataset.view);$('generalPanel').hidden=!['stock','outgoing','tracking'].includes(b.dataset.view);if(b.dataset.view==='tracking')renderTracking();};
for(const id of ['search','filter'])$(id).oninput=renderRows;for(const id of ['productSearch','siteSearch'])$(id).oninput=renderLists;
const fields={products:[['model','Modèle',true],['type','Type'],['ref','Référence catalogue'],['machine','Type machine (M / L / autre)']],sites:[['code','Code établissement',true],['name','Établissement',true],['ad','Code AD machine']],row:[['asei','N° ASEI',true],['serial','N° de série'],['model','Modèle',true],['date','Date entrée',true,'date'],['type','Type matériel'],['ref','Réf. cat.'],['da','DA SPIE'],['control','Contrôle GLP/SCCM'],['code','Code établissement'],['site','Établissement'],['outDate','Date sortie',false,'date'],['ad','Code AD Site'],['machine','Type machine'],['order','Référence commande'],['note','Remarque'],['park','Gestion parc']]};
function edit(kind,item){if(busy||nativeBusy||!state.template)return;stop();editing={kind,id:item?.id||uid(),item:item||{}};$('editorTitle').textContent=kind==='row'?'Modifier le matériel':kind==='products'?'Produit':'Établissement';$('editorFields').replaceChildren();for(const [key,name,required,type] of fields[kind]){let l=document.createElement('label'),i=document.createElement('input');i.name=key;i.type=type||'text';i.value=item?.[key]||'';i.required=!!required;l.append(document.createTextNode(name),i);$('editorFields').append(l)}$('editor').showModal()}
$('closeEdit').onclick=()=> $('editor').close();$('newProduct').onclick=()=>edit('products');$('newSite').onclick=()=>edit('sites');
$('editForm').onsubmit=e=>{e.preventDefault();guard(async()=>{const {kind,id,item}=editing,key=kind==='row'?'rows':kind,obj={...item,id,...Object.fromEntries([...new FormData($('editForm'))].map(([k,v])=>[k,v.trim()]))};if(fields[kind].some(([k,,req])=>req&&!obj[k]))throw Error('Compléter les champs obligatoires.');let a=state[key].some(x=>x.id===id)?state[key].map(x=>x.id===id?obj:x):[...state[key],obj];if(kind==='row')E.stockValidate(a,false);await commit({...state,[key]:a});$('editor').close();message('Modification enregistrée.');})};
function remove(kind,item){guard(async()=>{stop();if(!confirm('Supprimer '+(item.asei||item.model||item.name)+' ? Cette action ne modifie pas les fichiers Excel existants.'))return;let key=kind==='row'?'rows':kind;await commit({...state,[key]:state[key].filter(x=>x.id!==item.id)});message('Suppression enregistrée.')})}
$('clearRows').onclick=()=>guard(async()=>{stop();if(!confirm('Vider toutes les lignes de matériel ? Les listes et le modèle sont conservés. Exporte d’abord ton travail si nécessaire.'))return;await commit({...state,rows:[]});message('Lignes vidées.')});
function b64(u){let parts=[];for(let i=0;i<u.length;i+=32768)parts.push(String.fromCharCode(...u.subarray(i,i+32768)));return btoa(parts.join(''))}
// Remember the chosen directory without modifying the saved workbook or stock state.
function renderExportFolder(){
 const {name,permission}=exportFolderInfo,supported=!!native?.chooseExportFolder||typeof window.showDirectoryPicker==='function';
 if(!folderReady){$('exportFolderStatus').textContent='Dossier mémorisé inaccessible. Choisis un nouveau dossier ou réinitialise ce réglage.';$('exportFolderStatus').classList.add('warn');$('chooseExportFolder').hidden=!supported;$('authorizeExportFolder').hidden=true;$('forgetExportFolder').hidden=false;controls();return;}
 $('exportFolderStatus').textContent=name?'Dossier : '+name+' · '+(permission==='granted'?'Autorisé':'Autorisation à renouveler'):supported?(native?'Aucun dossier mémorisé — choix du fichier à chaque export.':'Aucun dossier mémorisé — téléchargement habituel.'):'Choix de dossier indisponible sur ce navigateur — téléchargement habituel.';
 $('exportFolderStatus').classList.toggle('warn',!!name&&permission!=='granted');
 $('chooseExportFolder').textContent=name?'Modifier le dossier':'Choisir un dossier';
 $('chooseExportFolder').hidden=!supported;
 $('authorizeExportFolder').hidden=!name||permission==='granted';
 $('forgetExportFolder').hidden=!name;
 renderGeneralLink();controls();
}
async function refreshExportFolder(){
 if(!folderReady)return;
 if(native?.exportFolderInfo){exportFolderInfo=JSON.parse(native.exportFolderInfo())}
 else exportFolderInfo={name:exportHandle?.name||'',permission:await FOLDER.permission(exportHandle)};
 renderExportFolder();
}
$('chooseExportFolder').onclick=()=>{
 if(!db||busy||nativeBusy)return;
 stop();
 if(native?.chooseExportFolder){nativeBusy=true;controls();try{native.chooseExportFolder()}catch(e){nativeBusy=false;controls();fail(e)}return}
 guard(async()=>{try{
   const h=await window.showDirectoryPicker({mode:'readwrite',id:'asei-stock-exports'});
   if(await FOLDER.permission(h)!=='granted')throw Error('Le dossier n’a pas été autorisé en écriture.');
   await FOLDER.save(db,h);exportHandle=h;folderReady=true;await refreshExportFolder();message('Dossier d’export mémorisé : '+h.name);
 }catch(e){if(e.name!=='AbortError')throw e}});
};
$('authorizeExportFolder').onclick=()=>{
 if(!db||busy||nativeBusy)return;
 if(native){$('chooseExportFolder').click();return}
 guard(async()=>{if(!exportHandle)return;const p=await exportHandle.requestPermission({mode:'readwrite'});await refreshExportFolder();if(p!=='granted')throw Error('Autorisation non accordée. Le dossier reste mémorisé.');message('Dossier réautorisé.');});
};
$('forgetExportFolder').onclick=()=>guard(async()=>{
 if(!confirm('Oublier le dossier d’export ? Aucun fichier ne sera supprimé.'))return;
 if(native?.forgetExportFolder){const r=native.forgetExportFolder();if(r!=='OK')throw Error(r)}
 else {await FOLDER.save(db,null);exportHandle=null}
 folderReady=true;
 await refreshExportFolder();message('Dossier oublié. Les fichiers précédents restent intacts.');
});
window.nativeStockFolderChanged=async(ok,msg)=>{nativeBusy=false;folderReady=true;try{await refreshExportFolder();message(msg,!ok)}catch(e){fail(e)}finally{controls()}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&db&&!busy&&!nativeBusy)Promise.all([refreshExportFolder(),refreshGeneralFile()]).catch(fail)});
async function prepareWorkbook(){
 const complete=!active();
 if(!complete&&!confirm('Des numéros de série manquent. Exporter quand même un brouillon incomplet ?'))return null;
 const bytes=await E.stockExport(state.template,state.rows,state.products,state.sites,complete);
 const stamp=today()+'_'+new Date().toTimeString().slice(0,8).replaceAll(':','-');
 return {bytes,name:'Entrees_STOCK_ASEI_'+stamp+(complete?'':'_INCOMPLET')+'.xlsx',mime:XLSX_MIME};
}
window.nativeStockShared=(ok,msg)=>{nativeBusy=false;controls();message(msg,!ok)};
$('export').onclick=()=>guard(async()=>{
 if(!folderReady)throw Error('Vérifie d’abord le dossier d’export.');
 stop();
 if(native?.exportFolderInfo||exportHandle){await refreshExportFolder();if(exportFolderInfo.name&&exportFolderInfo.permission!=='granted')throw Error('Autorise le dossier mémorisé avant d’exporter, ou oublie-le pour choisir une autre destination.')}
 const pack=await prepareWorkbook();if(!pack)return;
 const {bytes,name,mime}=pack;
 if(native){nativeBusy=true;controls();try{native.export(name,mime,b64(bytes));message(exportFolderInfo.name?'Enregistrement dans le dossier : '+exportFolderInfo.name+'…':'Sélectionne le dossier et confirme l’enregistrement Android.')}catch(e){nativeBusy=false;controls();throw e}}
 else if(exportHandle){const saved=await FOLDER.write(exportHandle,name,bytes);message('Fichier Excel enregistré : '+exportHandle.name+'/'+saved+' · '+state.rows.length+' lignes.')}
 else{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([bytes],{type:mime}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);message('Export préparé : '+name+' · '+state.rows.length+' lignes. Vérifie le fichier téléchargé.')}
});
window.nativeStockSaved=async(ok,msg)=>{nativeBusy=false;try{await refreshExportFolder();message(msg,!ok)}catch(e){fail(e)}finally{controls()}};
// V1.2 — sortie de stock, inventaire RJ45 et exports locaux.
let general=null,foundExit=null,cableDirty=false,cableMailFile=null,exitAutoPrefix="";
const exitOrderPrefix=code=>String(code??"").trim().toUpperCase()+"-27-";
const mailAddress='jacques.mendonca@spie.com';
const cableSwatches={vert:'#37a25a',jaune:'#eacb24',bleu:'#3980d5',violet:'#8657b5',noir:'#272727',rose:'#ef8daf',rouge:'#d34045',marron:'#875836',orange:'#ea8b34',blanc:'#fff'};
const stamp=()=>today()+'_'+new Date().toTimeString().slice(0,8).replaceAll(':','-')+'_'+uid().replace(/[^a-zA-Z0-9]/g,'').slice(0,10);
function resetExit(){foundExit=null;exitAutoPrefix='';$('exitFound').hidden=true;$('exitForm').hidden=true;$('exitCode').value='';$('exitName').value='';$('exitAd').textContent='';$('exitOrder').value='';$('exitOrder').placeholder='Ex. AF-27-1234';$('exitDate').value=today();}
function renderGeneral(){
 $('generalStatus').textContent=general?state.generalName+' · '+general.name+' · '+general.index.size+' numéros ASEI détectés · Copie locale mémorisée':state.generalRaw?'Classeur local indisponible : recharge le classeur général.':'Aucun classeur général chargé.';
 $('exitSiteCodes').replaceChildren(...(general?.sites||[]).map(s=>{let o=document.createElement('option');o.value=s.code;o.label=s.site;return o}));
 const rows=state.generalExits||[];$('exitCount').textContent=rows.length+' sortie(s) enregistrée(s) ; sauvegarde et enregistre le général, ou exporte une copie de secours.';
 $('exitRows').replaceChildren();for(const x of rows){let tr=$('exitRows').insertRow();for(const v of [x.asei,x.site,x.date.split('-').reverse().join('/'),x.order])tr.insertCell().textContent=v;}
 if(!$('tracking').hidden)renderTracking();
 renderGeneralLink();
}
function updateExitSite(){
 try{
  const s=E.generalSite(general,$('exitCode').value);
  $('exitName').value=s.site;$('exitAd').textContent=s.ad?'Code AD : '+s.ad:'Aucun code AD renseigné pour cet établissement.';
  const prefix=exitOrderPrefix(s.code),field=$('exitOrder'),value=field.value.trim();
  if(!value){field.value=prefix;exitAutoPrefix=prefix}
  else if(exitAutoPrefix&&value.startsWith(exitAutoPrefix)){field.value=prefix+value.slice(exitAutoPrefix.length);exitAutoPrefix=prefix}
  // A pre-existing or manually edited reference remains unchanged.
  $('exitOrder').placeholder=prefix+'…';return s
 }catch{$('exitName').value='';$('exitAd').textContent='Choisis un code établissement valide dans Etab.';return null}
}
function newControls(){
 const ok=!!db&&!busy&&!nativeBusy;
 for(const id of ['generalFile','saveCables','addColor','addLength','mailCables'])$(id).disabled=!ok;
 $('findExit').disabled=!ok||!general;$('saveExit').disabled=!ok||!foundExit||!!foundExit.outDate;
 const supported=!!native?.chooseGeneralFile||typeof window.showOpenFilePicker==='function';
 $('bindGeneral').disabled=!ok||!general||!supported;
 for(const id of ['saveGeneral','saveGeneralEntries','saveGeneralExits'])$(id).disabled=!ok||!general||!state.generalDirty||!state.generalBound||!folderReady||!exportFolderInfo.name||exportFolderInfo.permission!=='granted'||generalFileInfo.permission!=='granted';
 const completed=state.rows.filter(r=>norm(r.serial)).length,added=state.generalEntries?.length||0,exits=state.generalExits?.length||0;
 $('appendGeneral').disabled=!ok||!general||!completed;
 $('entryGeneralHint').textContent=!general?'Charge le classeur général en haut de la page.':completed+' ligne(s) complétée(s) à vérifier · '+(state.rows.length-completed)+' à scanner · '+added+' entrée(s) ajoutée(s) à cette copie.';
 $('exportGeneral').disabled=$('exportGeneralEntries').disabled=!ok||!folderReady||!general||!(added||exits);
 $('exportExitLines').disabled=!ok||!folderReady||!general||!exits||!state.template;
 $('materialExport').disabled=!ok||!folderReady||!general;
 $('materialExpand').disabled=$('materialCollapse').disabled=!general;
 $('exitExportHint').textContent=!state.template?'Pour activer l’export des lignes, charge le modèle vide « entre stock.xlsx » dans l’onglet Entrées.':!state.generalExits?.length?'Enregistre au moins une sortie pour exporter les lignes.':!folderReady?'Vérifie le dossier des exports Excel.':'Modèle chargé : les lignes Entrée / Sortie peuvent être exportées.';
 $('exportCables').disabled=!ok||!folderReady;
}
$('generalFile').onchange=()=>{const f=$('generalFile').files[0];$('generalFile').value='';if(!f)return;guard(async()=>{
 if(state.generalDirty&&!confirm('Des modifications du général sont en attente. Enregistre-les ou exporte une copie de secours avant de recharger. Remplacer quand même le classeur de travail ?'))return;
 if(f.size>8*1024*1024)throw Error('Classeur général trop volumineux (maximum 8 Mo).');
 const raw=await f.arrayBuffer(),g=await E.generalRead(raw),baseline=await GF.hash(raw).catch(()=>null);await commit({...state,generalRaw:raw,generalName:f.name,generalExits:[],generalEntries:[],generalBaseline:baseline,generalBound:false,generalDirty:false,lastGeneralBackup:null});general=g;resetExit();$('findAsei').value='';renderGeneral();message('Classeur général lu : '+g.index.size+' numéros ASEI détectés.');
})};
$('findAsei').oninput=()=>{resetExit();controls()};
$('findExitForm').onsubmit=e=>{e.preventDefault();guard(async()=>{
 resetExit();if(!general)throw Error('Choisis le classeur général.');
 const h=E.generalFind(general,$('findAsei').value);foundExit=h;
 $('exitIdentity').textContent='ASEI '+h.asei+' · ligne '+h.row;$('exitDetails').textContent=[h.model,h.serial].filter(Boolean).join(' · ');
 $('exitExisting').textContent='Affectation actuelle : '+[h.code,h.site,h.order].filter(Boolean).join(' · ')+(h.outDate?'\nDéjà sorti le '+E.dateDisplay(general.sheet.val(h.row,11),general.book.date1904):'');
 $('exitFound').hidden=false;
 if(h.outDate){message('Matériel déjà sorti : aucune nouvelle sortie autorisée.',true);return}
 $('exitForm').hidden=false;$('exitCode').value=h.code;$('exitOrder').value=h.order;updateExitSite();$('exitCode').focus();message('Matériel trouvé. Vérifie les informations de sortie.');
})};
$('exitCode').oninput=()=>{$('exitCode').value=$('exitCode').value.toUpperCase();updateExitSite()};
$('exitForm').onsubmit=e=>{e.preventDefault();guard(async()=>{
 if(!foundExit||!general||foundExit.outDate)throw Error('Recherche d’abord un matériel disponible.');
 const h=E.generalFind(general,$('findAsei').value);
 if(h.row!==foundExit.row)throw Error('Relance la recherche du matériel.');
 const s=E.generalSite(general,$('exitCode').value),date=$('exitDate').value,order=$('exitOrder').value.trim();
 if(!date||!order)throw Error('Renseigne la date et la référence de commande.');
 if(/^[A-Z0-9][A-Z0-9 ._-]*-\d{2}-$/i.test(order)||order===exitOrderPrefix(s.code))throw Error('Complète le numéro de commande après le dernier tiret.');
 if(!confirm('Valider la sortie de '+h.asei+' vers '+s.code+' — '+s.site+' le '+date+' ?\nCommande : '+order+'\nLa modification est d’abord mémorisée dans l’application. Enregistre ensuite dans le général.'))return;
 const result=await E.generalExit(state.generalRaw,h.asei,s.code,date,order);
 const g=await E.generalRead(result.bytes);
 const {bytes,...record}=result;await commit({...state,generalRaw:bytes,generalDirty:true,generalExits:[...(state.generalExits||[]),record]});general=g;resetExit();$('findAsei').value='';renderGeneral();message('Sortie enregistrée localement. Enregistre dans le général avec sauvegarde, ou exporte une copie de secours.');
})};
async function saveNewFile(name,bytes){
 if(!folderReady)throw Error('Vérifie d’abord le dossier d’export.');
 if(native?.exportFolderInfo||exportHandle){await refreshExportFolder();if(exportFolderInfo.name&&exportFolderInfo.permission!=='granted')throw Error('Autorise le dossier mémorisé ou oublie-le avant d’exporter.')}
 if(native){nativeBusy=true;controls();try{native.export(name,XLSX_MIME,b64(bytes));message('Confirme l’enregistrement Android.')}catch(e){nativeBusy=false;throw e}}
 else if(exportHandle){const saved=await FOLDER.write(exportHandle,name,bytes);message('Fichier Excel enregistré : '+exportHandle.name+'/'+saved);return saved}
 else{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:XLSX_MIME}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);message('Fichier préparé : '+name+' — vérifie son téléchargement.');return name}
}
$('appendGeneral').onclick=()=>guard(async()=>{
 if(!general)throw Error('Choisis le classeur général.');
 stop();
 const p=E.generalEntryPlan(general,state.rows);
 if(p.conflicts.length)throw Error('Conflit de stock : '+p.conflicts.slice(0,5).join(' ; ')+'. Aucune ligne ajoutée.');
 if(!p.add.length){message('Aucune nouvelle réception à ajouter. '+p.existing.length+' déjà présente(s), '+p.pending+' à scanner.');return}
 if(!confirm('Ajouter '+p.add.length+' réception(s) au classeur général ?\n'+p.add.slice(0,12).map(x=>x.asei+' · '+x.serial).join('\n')+(p.add.length>12?'\n…':'')+'\n'+p.existing.length+' déjà présente(s) ignorée(s) ; '+p.pending+' incomplète(s) non ajoutée(s).\nLa modification est d’abord mémorisée dans l’application. Enregistre ensuite dans le général.'))return;
 const result=await E.generalAppend(state.generalRaw,state.rows);
 if(result.bytes.byteLength>8*1024*1024)throw Error('Copie générale supérieure à 8 Mo : aucune entrée ajoutée, exporte et traite le classeur sur PC.');
 const g=await E.generalRead(result.bytes);
 await commit({...state,generalRaw:result.bytes,generalDirty:true,generalEntries:[...(state.generalEntries||[]),...result.records]});
 general=g;resetExit();$('findAsei').value='';renderGeneral();controls();message(result.records.length+' entrée(s) ajoutée(s). '+result.existing+' déjà présente(s) ; '+result.pending+' à scanner. Enregistre dans le général avec sauvegarde, ou exporte une copie de secours. Les saisies et l’export classique restent disponibles.');
});
$('exportGeneral').onclick=$('exportGeneralEntries').onclick=()=>guard(async()=>{
 const n=state.generalEntries?.length||0,m=state.generalExits?.length||0;
 if(!general||!(n||m))throw Error('Aucune mise à jour à exporter.');
 const base=state.generalName.replace(/\.xlsx$/i,'').replace(/_(SORTIES|ENTREES|ACTUALISE)_\d{4}-\d{2}-\d{2}.*/,'').replace(/[<>:"/\\|?*\x00-\x1F]/g,'_').slice(0,90);
 const suffix=n&&m?'ACTUALISE':n?'ENTREES':'SORTIES';
 await saveNewFile(base+'_'+suffix+'_'+stamp()+'.xlsx',new Uint8Array(state.generalRaw));
});
$('exportExitLines').onclick=()=>guard(async()=>{
 if(!state.template)throw Error('Charge le modèle « entre stock.xlsx » dans Entrées.');
 const raw=await E.generalLineExport(state.generalRaw,state.template,state.generalExits.map(x=>x.asei));await saveNewFile('Sorties_STOCK_ASEI_'+stamp()+'.xlsx',raw);
});
function cableCell(tr,tag,label){const n=document.createElement(tag);n.textContent=label??'';tr.append(n);return n;}
function renderCable(){
 if(cableDirty)return;
 const d=state.cables||E.cableDefaults(),head=$('cableHead'),body=$('cableBody'),foot=$('cableFoot');head.replaceChildren();body.replaceChildren();foot.replaceChildren();
 let h=head.insertRow();cableCell(h,'th','Couleur');for(const n of d.lengths)cableCell(h,'th',String(n).replace('.',',')+' m');cableCell(h,'th','Total');
 for(const color of d.colors){
  const tr=body.insertRow(),td=cableCell(tr,'th',''),swatch=document.createElement('span');swatch.className='cable-color';swatch.style.background=cableSwatches[E.normalize(color)]||'#dce5eb';td.append(swatch,document.createTextNode(color));
  for(const length of d.lengths){const c=E.cableKey(color,length),inp=document.createElement('input');inp.type='number';inp.min='0';inp.max='999999';inp.step='1';inp.inputMode='numeric';inp.value=String(d.quantities[c]??0);inp.dataset.key=c;inp.setAttribute('aria-label',color+' '+String(length).replace('.',',')+' m');inp.oninput=()=>{cableDirty=true;cableMailFile=null;cableTotals();$('cableChanged').textContent='Quantités modifiées — à enregistrer.'};cableCell(tr,'td','').append(inp)}
  cableCell(tr,'td','0').className='cable-row-total';
 }
 const f=foot.insertRow();cableCell(f,'th','Total');for(let i=0;i<d.lengths.length+1;i++)cableCell(f,'td','0');
 $('cableChanged').textContent='Quantités enregistrées.';cableTotals();
}
function cableTotals(){
 const d=state.cables||E.cableDefaults(),totals=d.lengths.map(()=>0);let grand=0;
 for(const tr of $('cableBody').rows){let sum=0;[...tr.querySelectorAll('input')].forEach((input,i)=>{let q=0;try{q=E.cableQuantity(input.value);input.setCustomValidity('')}catch{input.setCustomValidity('Quantité entière positive ou nulle');}sum+=q;totals[i]+=q;});tr.lastElementChild.textContent=String(sum);grand+=sum;}
 const row=$('cableFoot').rows[0];if(row){totals.forEach((v,i)=>row.cells[i+1].textContent=String(v));row.lastElementChild.textContent=String(grand)}
 $('cableTotal').textContent=grand+' câble(s)';
}
function readCables(){const d=state.cables||E.cableDefaults(),q={};for(const input of $('cableBody').querySelectorAll('input'))q[input.dataset.key]=E.cableQuantity(input.value);return {...d,quantities:q}}
async function saveCableState(data=readCables()){
 const prior=cableDirty;cableDirty=false;try{await commit({...state,cables:data})}catch(e){cableDirty=prior;for(const input of $('cableBody').querySelectorAll('input'))if(Object.hasOwn(data.quantities,input.dataset.key))input.value=String(data.quantities[input.dataset.key]);cableTotals();if(prior)$('cableChanged').textContent='Quantités non enregistrées — réessaie.';throw e}cableMailFile=null;
}
$('saveCables').onclick=()=>guard(async()=>{await saveCableState();message('Inventaire RJ45 enregistré sur cet appareil.')});
for(const [form,field,kind] of [['addColorForm','newColor','color'],['addLengthForm','newLength','length']])$(form).onsubmit=e=>{e.preventDefault();guard(async()=>{const data=E.cableAdd(readCables(),kind,$(field).value);await saveCableState(data);$(field).value='';message(kind==='color'?'Couleur ajoutée.':'Longueur ajoutée.');})};
$('exportCables').onclick=()=>guard(async()=>{await saveCableState();const raw=await E.cableExport(state.cables,today()),name='Cables_RJ45_'+stamp()+'.xlsx';cableMailFile=await saveNewFile(name,raw)||null;});
$('mailCables').onclick=()=>{
 if(busy||nativeBusy||!db)return;
 if(native?.shareCableMail){guard(async()=>{await saveCableState();const raw=await E.cableExport(state.cables,today());nativeBusy=true;controls();try{native.shareCableMail('Cables_RJ45_'+stamp()+'.xlsx',b64(raw));message('Préparation du message Android…')}catch(e){nativeBusy=false;throw e}});return}
 // Outlook Web receives a draft, not an automatic send or attached local file.
 if(cableDirty||!cableMailFile){message('Enregistre et exporte l’inventaire Excel actuel avant de préparer le mail.',true);return}
 const subject='Inventaire câbles RJ45 — '+today().split('-').reverse().join('/');
 const body='Bonjour Jacques,\n\nVoici l’inventaire des câbles RJ45.\n\nCordialement,\nXavier';
 const url='https://outlook.office.com/mail/deeplink/compose?to='+encodeURIComponent(mailAddress)+'&subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);
 window.open(url,'_blank','noopener,noreferrer');message('Outlook Web : joins le fichier '+cableMailFile+' puis vérifie et envoie le message.');
};
window.addEventListener('beforeunload',e=>{if(cableDirty){e.preventDefault();e.returnValue=''}});

let materialFilter='all';
function currentMaterials(){return E.materialFiltered(E.materialItems(general),materialFilter,$('materialSearch').value)}
function textNode(tag,text){const n=document.createElement(tag);n.textContent=text;return n}
function renderTracking(){
 const items=E.materialItems(general),filtered=E.materialFiltered(items,materialFilter,$('materialSearch').value),sort=$('materialSort').value||'name';
 const filters=$('materialFilters');filters.replaceChildren();
 for(const [key,label] of E.MATERIAL_FILTERS){const b=textNode('button',label+' : '+E.materialFiltered(items,key).length);b.type='button';b.className=key===materialFilter?'primary':'';b.setAttribute('aria-pressed',String(key===materialFilter));b.onclick=()=>{materialFilter=key;renderTracking()};filters.append(b)}
 $('materialTotal').textContent=general?'Total affiché : '+filtered.length+' / '+items.length+' matériels'+(items.some(x=>x.status.startsWith('Doublon'))?' · Des ASEI en double sont à vérifier.':''):'Charge le classeur général.';
 const host=$('materialGroups');host.replaceChildren();
 for(const group of E.materialGroups(filtered,sort)){
  const category=document.createElement('details');category.className='material-group';category.append(textNode('summary',group.type+' — '+group.count));
  for(const model of group.models){
   const section=document.createElement('details');section.className='material-group model-group';section.append(textNode('summary',model.model+' — '+model.items.length));
   for(const x of model.items){
    const row=document.createElement('details');row.className='material-row';row.append(textNode('summary',x.asei+' — '+x.status));
    row.append(textNode('p','Série : '+(x.serial||'—')+' · Commande : '+(x.order||'—')));
    row.append(textNode('p','Établissement : '+(x.site||'—')+' · Code : '+(x.code||'—')));
    row.append(textNode('p','Livraison : '+(x.delivery||'—')+' · Sortie : '+(x.exit||'—')));
    section.append(row);
   }
   category.append(section);
  }
  host.append(category);
 }
 if(general&&!filtered.length)host.append(textNode('p','Aucun matériel correspondant.'));
}
$('materialSearch').oninput=$('materialSort').onchange=renderTracking;
$('materialExpand').onclick=()=>{for(const x of $('materialGroups').querySelectorAll('details'))x.open=true};
$('materialCollapse').onclick=()=>{for(const x of $('materialGroups').querySelectorAll('details'))x.open=false};
$('materialExport').onclick=()=>guard(async()=>{
 if(!general)throw Error('Choisis le classeur général.');
 const list=currentMaterials();
 if(!list.length)throw Error('Aucun matériel à exporter pour ce filtre.');
 await saveNewFile('Suivi_materiels_'+materialFilter+'_'+stamp()+'.xlsx',await E.materialExport(list,$('materialSort').value||'name'));
});

function renderGeneralLink(){
 const supported=!!native?.chooseGeneralFile||typeof window.showOpenFilePicker==='function';
 $('generalLinkStatus').textContent=!supported?'Écriture directe indisponible sur ce navigateur : exporte une copie de secours.':(state.generalBound?generalFileInfo.name+' · '+(generalFileInfo.permission==='granted'?'Autorisé en écriture':'À réautoriser'):'Fichier non lié en écriture')+(state.generalDirty?' · Modifications à enregistrer':' · Aucune modification en attente')+(state.generalDirty&&(!exportFolderInfo.name||exportFolderInfo.permission!=='granted')?' · Choisis/autorise le dossier des exports pour la sauvegarde.':'')+(state.lastGeneralBackup?' · Dernière sauvegarde : '+state.lastGeneralBackup:'');
 $('bindGeneral').textContent=state.generalBound?'Relier / réautoriser le général':'Lier le fichier général en écriture';
}
async function refreshGeneralFile(){
 if(native?.generalFileInfo)generalFileInfo=JSON.parse(native.generalFileInfo());else generalFileInfo={name:generalHandle?.name||'',permission:await (generalHandle?FOLDER.permission(generalHandle):'absent')};
 renderGeneralLink();controls();
}
async function bindingHashes(){const work=await GF.hash(state.generalRaw);return {work,baseline:state.generalBaseline||work}}
async function setBinding(actual,work){
 await commit({...state,generalBound:true,generalBaseline:actual,generalDirty:actual!==work});
 await refreshGeneralFile();
 message(actual===work?'Classeur lié et à jour.':'Classeur lié. Les modifications locales sont prêtes à enregistrer.');
}
let pendingBind=null,pendingSave=null;
$('bindGeneral').onclick=()=>{
 if(!db||!general||busy||nativeBusy)return;
 stop();
 if(native?.chooseGeneralFile){return guard(async()=>{const {work,baseline}=await bindingHashes();pendingBind={work,baseline};nativeBusy=true;controls();try{native.chooseGeneralFile(state.generalName,baseline,work)}catch(e){pendingBind=null;nativeBusy=false;throw e}})}
 // Call picker directly from the user gesture, before digesting the workbook.
 return guard(async()=>{try{
 const [h]=await window.showOpenFilePicker({id:'asei-general-stock',multiple:false,types:[{description:'Classeur Excel',accept:{[XLSX_MIME]:['.xlsx']}}]});
 if(h.name!==state.generalName)throw Error('Sélectionne le même fichier : '+state.generalName);
 if(await h.requestPermission({mode:'readwrite'})!=='granted')throw Error('Autorisation d’écriture refusée.');
 const {work,baseline}=await bindingHashes(),actual=await GF.hash(await GF.fileBytes(h));
 if(actual!==baseline&&actual!==work)throw Error('Ce fichier ne correspond pas au classeur chargé. Aucune écriture. Exporte ta copie de secours si nécessaire, puis recharge le général actuel.');
 await GF.remember(db,h);generalHandle=h;await setBinding(actual,work);
 }catch(e){if(e.name!=='AbortError')throw e}});
};
window.nativeStockGeneralBound=async(ok,msg,hash)=>{
 const request=pendingBind;pendingBind=null;nativeBusy=false;
 await guard(async()=>{if(!ok||!request){message(msg,!ok);return}if(hash!==request.work&&hash!==request.baseline)throw Error('Fichier lié non vérifié.');await setBinding(hash,request.work)});
};
function backupName(){return 'Sauvegarde_AVANT_'+state.generalName.replace(/\.xlsx$/i,'').replace(/[^a-zA-Z0-9À-ÿ _-]/g,'_').slice(0,70)+'_'+stamp()+'.xlsx'}
async function confirmGeneralSaved(hash,backup){
 try{await commit({...state,generalBaseline:hash,generalDirty:false,lastGeneralBackup:backup||state.lastGeneralBackup})}
 catch(e){throw Error('Fichier général écrit et vérifié, mais mémorisation locale impossible. Recharge le fichier général avant tout nouvel enregistrement. Sauvegarde : '+(backup||'aucune modification'))}
 message('Classeur général enregistré et vérifié. '+(backup?'Sauvegarde précédente : '+backup:'Fichier déjà à jour.'));
}
$('saveGeneral').onclick=$('saveGeneralEntries').onclick=$('saveGeneralExits').onclick=()=>guard(async()=>{
 if(!state.generalDirty||!state.generalBound||!state.generalBaseline)throw Error('Aucune modification prête ; lie le fichier général.');
 stop();
 await refreshExportFolder();await refreshGeneralFile();
 if(exportFolderInfo.permission!=='granted'||!exportFolderInfo.name)throw Error('Choisis d’abord le dossier local des exports pour la sauvegarde obligatoire.');
 if(generalFileInfo.permission!=='granted'||generalFileInfo.name!==state.generalName)throw Error('Lie ou réautorise le fichier général.');
 if(!confirm('Enregistrer les modifications dans '+state.generalName+' ?\nUne sauvegarde datée sera créée et vérifiée dans '+exportFolderInfo.name+' AVANT de modifier le fichier.\nFerme Excel et ne modifie pas le fichier sur un autre appareil pendant cette opération.'))return;
 const bytes=new Uint8Array(state.generalRaw),expected=state.generalBaseline,work=await GF.hash(bytes),name=backupName();
 if(native?.saveGeneralFile){pendingSave={work};nativeBusy=true;controls();try{native.saveGeneralFile(state.generalName,expected,name,b64(bytes));message('Sauvegarde puis enregistrement du général en cours…')}catch(e){pendingSave=null;nativeBusy=false;throw e}return}
 const result=await GF.save(generalHandle,exportHandle,expected,name,bytes,FOLDER);await confirmGeneralSaved(result.hash,result.backup);
});
window.nativeStockGeneralSaved=async(ok,msg,hash,backup)=>{
 const request=pendingSave;pendingSave=null;nativeBusy=false;
 await guard(async()=>{if(!ok||!request){message(msg,!ok);return}if(hash!==request.work)throw Error('Écriture non confirmée. Vérifie le classeur et la sauvegarde avant de réessayer.');await confirmGeneralSaved(hash,backup)});
};

(async()=>{try{let saved;if(native?.loadState){const raw=native.loadState();if(raw.startsWith('ERREUR:'))throw Error(raw);if(raw){saved=JSON.parse(raw);if(saved.template)saved.template=Uint8Array.from(atob(saved.template),c=>c.charCodeAt(0)).buffer;if(saved.generalRaw)saved.generalRaw=Uint8Array.from(atob(saved.generalRaw),c=>c.charCodeAt(0)).buffer;}db=true;}else{db=await openDB();saved=await readDB();}if(saved){state={...state,...saved};if(saved.generalRaw&&!Object.hasOwn(saved,'generalDirty'))state.generalDirty=!!(saved.generalEntries?.length||saved.generalExits?.length)}if(state.generalRaw){try{general=await E.generalRead(state.generalRaw)}catch(e){message('Classeur général local illisible : '+e.message,true)}}$('entryDate').value=today();$('exitDate').value=today();render();if(!native){try{exportHandle=await FOLDER.load(db);folderReady=true}catch(e){renderExportFolder();message('Dossier mémorisé inaccessible : '+e.message,true);return}}else folderReady=true;await refreshExportFolder();if(!native){try{generalHandle=await GF.load(db)}catch{generalHandle=null}}await refreshGeneralFile()}catch(e){fail(e);controls()}})();
if('serviceWorker' in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
