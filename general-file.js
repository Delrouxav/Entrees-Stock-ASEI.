/* Explicit backup-first save of an already selected local workbook. */
(function(g){
 'use strict';
 const MAX=8*1024*1024;
 async function hash(bytes){
   const b=new Uint8Array(bytes);
   if(b.byteLength<4||b.byteLength>MAX||b[0]!==80||b[1]!==75)throw Error('Classeur Excel invalide ou supérieur à 8 Mo.');
   if(g.crypto?.subtle){try{const h=await g.crypto.subtle.digest('SHA-256',b);return Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,'0')).join('')}catch(e){if(!g.NativeStock?.generalHash)throw e}}
   if(g.NativeStock?.generalHash){let s='';const parts=[];for(let i=0;i<b.length;i+=32768)parts.push(String.fromCharCode(...b.subarray(i,i+32768)));s=g.NativeStock.generalHash(btoa(parts.join('')));if(/^[a-f0-9]{64}$/.test(s))return s;throw Error(s)}
   // The ordinary copy/export workflow must remain available when hashing is unsupported.
   throw Error('Vérification SHA-256 indisponible sur cet appareil.');
 }
 async function fileBytes(h){const f=await h.getFile();if(f.size>MAX)throw Error('Classeur supérieur à 8 Mo.');return new Uint8Array(await f.arrayBuffer())}
 function load(db){return new Promise((ok,no)=>{const r=db.transaction('work').objectStore('work').get('generalFile');r.onsuccess=()=>ok(r.result||null);r.onerror=()=>no(r.error)})}
 function remember(db,h){return new Promise((ok,no)=>{const t=db.transaction('work','readwrite');if(h)t.objectStore('work').put(h,'generalFile');else t.objectStore('work').delete('generalFile');t.oncomplete=ok;t.onerror=()=>no(t.error||Error('Mémorisation impossible'));t.onabort=()=>no(t.error||Error('Mémorisation annulée'));})}
 async function save(source,folder,expected,name,bytes,F){
   if(!source||await F.permission(source)!=='granted')throw Error('Autorise le fichier général en écriture.');
   if(!folder||await F.permission(folder)!=='granted')throw Error('Choisis et autorise un dossier d’exports local. Sauvegarde obligatoire.');
   const old=await fileBytes(source),oldHash=await hash(old),nextHash=await hash(bytes);
   if(oldHash!==expected)throw Error('Le fichier général a changé depuis sa lecture. Aucune écriture. Conserve les modifications locales et compare les fichiers avant de continuer.');
   if(nextHash===oldHash)return {hash:nextHash,backup:null};
   const backup=await F.write(folder,name,old);
   const b=await folder.getFileHandle(backup);
   if(await hash(await fileBytes(b))!==oldHash)throw Error('Sauvegarde non vérifiée : original non modifié.');
   if(await hash(await fileBytes(source))!==oldHash)throw Error('Le fichier général a changé pendant la sauvegarde. Aucune écriture. Sauvegarde : '+backup);
   let w;
   try{w=await source.createWritable();await w.write(bytes);await w.close();if(await hash(await fileBytes(source))!==nextHash)throw Error('Vérification après écriture différente.');}
   catch(e){try{await w?.abort()}catch{};throw Error('Écriture du général non confirmée. Ne réessaie pas avant vérification. Sauvegarde vérifiée : '+backup+' — '+e.message)}
   return {hash:nextHash,backup};
 }
 const api={hash,fileBytes,load,remember,save};if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.StockGeneralFile=api;
})(globalThis);
