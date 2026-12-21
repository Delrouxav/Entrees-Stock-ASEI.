/* Local folder preference, kept apart from stock data. */
(function(g){
 'use strict';
 function load(db){return new Promise((ok,no)=>{const r=db.transaction('work').objectStore('work').get('exportFolder');r.onsuccess=()=>ok(r.result||null);r.onerror=()=>no(r.error)})}
 function save(db,handle){return new Promise((ok,no)=>{const t=db.transaction('work','readwrite'),s=t.objectStore('work');if(handle)s.put(handle,'exportFolder');else s.delete('exportFolder');t.oncomplete=ok;t.onerror=()=>no(t.error||Error('Mémorisation impossible'));t.onabort=()=>no(t.error||Error('Mémorisation annulée'));})}
 async function permission(handle){if(!handle)return 'absent';try{return await handle.queryPermission({mode:'readwrite'})}catch{return 'denied'}}
 async function write(handle,name,bytes,nonce=()=>g.crypto.randomUUID().replaceAll('-','').slice(0,12)){
   if(await permission(handle)!=='granted')throw Error('Autorise à nouveau le dossier avant d’exporter.');
   let file=null,chosen='';
   for(let i=0;i<8;i++){
     chosen=name.replace(/\.xlsx$/i,'_'+nonce()+'.xlsx');
     try{await handle.getFileHandle(chosen);continue}catch(e){if(e.name!=='NotFoundError')throw e}
     file=await handle.getFileHandle(chosen,{create:true});break;
   }
   if(!file)throw Error('Impossible de créer un nom de fichier unique.');
   let writable;
   try{writable=await file.createWritable();await writable.write(bytes);await writable.close();return chosen}
   catch(e){try{await writable?.abort()}catch{};throw Error('Écriture non confirmée dans le dossier. Vérifie les autorisations et le fichier éventuel avant de réessayer : '+(e.message||e))}
 }
 const api={load,save,permission,write};if(typeof module!=='undefined'&&module.exports)module.exports=api;else g.StockExportFolder=api;
})(globalThis);
