'use strict';
const M=Model, $=id=>document.getElementById(id);
const fmt=n=>Number(n).toLocaleString('es-GT',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Guatemala',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const id=()=>globalThis.crypto?.randomUUID?.()||('id-'+Date.now()+'-'+Math.random().toString(36).slice(2));
const fresh=()=>({connected:false,lots:M.demoLots,activities:M.demoActivities,records:M.demoRecords,pending:[],farmArea:M.demoLots.reduce((n,l)=>n+l.area,0),endpoint:'',token:'',responsible:''});
let state=fresh(), db, mode='REAL', filter='all', pass=1, page='record', activity='', moduleName='', currentLot=null, syncing=false, toastTimer, syncTimer;
const actualDate=()=> $('date').value||today();
const allModules=()=>[...new Set(state.lots.map(l=>l.module))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
const moduleLots=()=>state.lots.filter(l=>l.module===moduleName).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
const allRecords=()=>M.unique([...state.records,...state.pending]);
const getLotState=lot=>M.lotState(allRecords(),activity,pass,lot,actualDate());
const maxPass=()=>Math.max(1,...allRecords().filter(r=>r.activity===activity&&moduleLots().some(l=>l.id===r.lotId)).map(r=>Number(r.pass)));
function toast(message){$('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4000);}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('avances-campo-publicacion-pwa',1);req.onupgradeneeded=()=>req.result.createObjectStore('data');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function readDB(){return new Promise((resolve,reject)=>{const req=db.transaction('data').objectStore('data').get('state');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function save(){return new Promise((resolve,reject)=>{if(!db){reject(new Error('Almacenamiento local no disponible'));return;}const tx=db.transaction('data','readwrite');tx.objectStore('data').put(state,'state');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Guardado interrumpido'));});}
function renderOptions(reset=false){
 const current=activity;const q=$('activitySearch').value.toUpperCase().trim();
 const activities=state.activities.filter(a=>a.toUpperCase().includes(q)||a===current);
 $('activity').innerHTML=activities.map(a=>'<option value="'+esc(a)+'">'+esc(a)+'</option>').join('');
 if(!activities.includes(activity))activity=activities[0]||'';
 $('activity').value=activity;
 const mods=allModules();$('module').innerHTML=mods.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('');
 if(!mods.includes(moduleName))moduleName=mods[0]||'';$('module').value=moduleName;
 if(reset)pass=maxPass();const max=Math.max(maxPass(),pass);
 $('pass').innerHTML=Array.from({length:max},(_,i)=>'<option value="'+(i+1)+'">Pasada '+(i+1)+'</option>').join('');$('pass').value=String(pass);
}
function track(real,projected,total){return '<div class="track"><span style="width:'+Math.min(100,M.pct(real,total))+'%"></span><span class="plan" style="width:'+Math.min(100,M.pct(Math.max(0,projected-real),total))+'%"></span></div>';}
function card(label,value,sub,bar=''){return '<div class="stat"><div class="tag">'+esc(label)+'</div><div class="big">'+value+'</div>'+bar+'<div class="sub">'+sub+'</div></div>';}
function stats(){
 const records=allRecords(), ml=M.aggregate(moduleLots(),records,activity,pass,actualDate()),farm=M.aggregate(state.lots,records,activity,pass,actualDate());
 const target=state.farmArea||farm.total, incomplete=Math.abs(target-farm.total)>.05;
 const dateReal=M.round(records.filter(r=>r.activity===activity&&r.kind==='REAL'&&r.pass===pass&&r.date===actualDate()).reduce((a,b)=>a+b.area,0));
 const html=card('MÓDULO '+moduleName,fmt(ml.executed)+' <small>ha</small>',fmt(ml.total)+' ha · '+M.pct(ml.executed,ml.total)+'% · '+ml.closed+'/'+ml.count+' cerrados'+(ml.projected>ml.executed?' · Prev. '+fmt(ml.projected)+' ha':''),track(ml.executed,ml.projected,ml.total))+
 card('FINCA · PASADA '+pass,fmt(farm.executed)+' <small>ha</small>',M.pct(farm.executed,target)+'% de '+fmt(target)+' ha'+(incomplete?'<br>Catálogo parcial: '+fmt(farm.total)+' ha':''),track(farm.executed,farm.projected,target))+
 card('PROYECCIÓN AL CIERRE',fmt(farm.projected)+' <small>ha</small>','+'+fmt(farm.projected-farm.executed)+' ha previstas · '+M.pct(farm.projected,target)+'% finca · día real '+fmt(dateReal)+' ha',track(farm.executed,farm.projected,target));
 $('stats').innerHTML=html;$('summaryStats').innerHTML=html;
}
function renderLots(){
 const ls=moduleLots(), search=$('lotSearch').value.toUpperCase().trim();let shown=0;
 $('lotTitle').textContent='Lotes de '+(moduleName||'—');$('lotSubtitle').textContent=ls.length+' lotes · '+activity;
 $('lotList').innerHTML=ls.map(lot=>{
  const s=getLotState(lot);if(search&&!lot.name.toUpperCase().includes(search))return '';
  if(filter==='pending'&&!s.pending||filter==='closed'&&s.pending||filter==='planned'&&!s.extra)return '';
  shown++;const badge=s.pending===0?'<span class="pill closed">Cerrado</span>':s.executed?'<span class="pill partial">Parcial</span>':'<span class="pill">Pendiente</span>';
  const plan=s.extra?'<span class="pill planned">Proyectado</span>':'';
  const future=actualDate()>today(), noActivity=!activity, cannotClose=s.pending>s.available, remainingRepaso=M.round(Math.max(0,lot.area-s.repaso));
  const disabledClose=noActivity||(mode==='REAL'&&(future||!s.pending||cannotClose))||(mode==='PLAN'&&(!s.pending||s.projected===lot.area))||(mode==='REPASO'&&(future||!remainingRepaso));
  const disabledPartial=noActivity||(mode==='REAL'&&(future||!s.available))||(mode==='PLAN'&&!s.pending)||(mode==='REPASO'&&(future||!remainingRepaso));
  const mainText=mode==='REAL'?'✓ Cerrar':mode==='PLAN'?'◷ Proyectar':'↻ Repasar';
  const sub=mode==='REAL'?'Parcial':mode==='PLAN'?'Editar plan':'Parcial';
  return '<article class="lot"><div><div class="lot-name"><strong>'+esc(lot.name)+'</strong>'+badge+plan+'</div><small>Área lote: '+fmt(lot.area)+' ha'+(s.repaso?' · Repaso: '+fmt(s.repaso)+' ha':'')+'</small></div><div><div class="progress-caption"><b>'+fmt(s.executed)+' ha</b><span>'+s.percent+'%</span></div>'+track(s.executed,s.projected,lot.area)+'<small>Pendiente: '+fmt(s.pending)+' ha'+(s.extra?' · Previsto: +'+fmt(s.extra):'')+'</small></div><div class="lot-actions"><button data-lot="'+esc(lot.id)+'" data-action="full" class="'+(mode==='PLAN'?'plan-button':'primary')+'" '+(disabledClose?'disabled':'')+'>'+mainText+'</button><button data-lot="'+esc(lot.id)+'" data-action="partial" class="secondary" '+(disabledPartial?'disabled':'')+'>'+sub+'</button></div></article>';
 }).join('');
 $('empty').hidden=shown!==0;
}
function renderSummary(){
 $('summaryLabel').textContent=activity+' · Pasada '+pass+' · '+actualDate();
 const records=allRecords();
 $('moduleSummary').innerHTML=allModules().map(m=>{const a=M.aggregate(state.lots.filter(l=>l.module===m),records,activity,pass,actualDate());return '<div class="summary-row"><strong>'+esc(m)+'</strong><div>'+track(a.executed,a.projected,a.total)+'<small>'+fmt(a.executed)+' / '+fmt(a.total)+' ha · Prev. '+fmt(a.projected)+'</small></div><b>'+M.pct(a.executed,a.total)+'%</b></div>';}).join('');
 const recent=records.filter(r=>r.activity===activity&&r.pass===pass&&r.date<=actualDate()).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,20);
 $('history').innerHTML=recent.length?recent.map(r=>'<div class="history-row"><b>'+esc(r.lotId)+'</b> · '+esc(r.kind==='REAL'?'Ejecutado':r.kind==='PLAN'?'Meta proyectada':'Repaso')+' · '+fmt(r.area)+' ha<br><small>'+esc(r.date)+' · '+esc(r.responsible||'Sin responsable')+'</small></div>').join(''):'<p class="muted">Sin movimientos.</p>';
}
function renderStatus(){
 $('farmLabel').textContent='FINCA · '+fmt(state.farmArea)+' ha';
 $('connection').textContent=!state.connected?'Demo local':syncing?'Sincronizando…':!navigator.onLine?'Sin conexión':state.pending.length?state.pending.length+' por enviar':'Conectado';
 $('cacheInfo').textContent=state.lots.length+' lotes cargados · '+state.pending.length+' por sincronizar · '+(state.connected?'Google Sheets':'Demostración');
 $('sync').disabled=!state.connected||syncing;
 $('connect').disabled=syncing;
}
function render(){stats();renderLots();renderSummary();renderStatus();}
function setMode(m){mode=m;document.querySelectorAll('[data-mode]').forEach(b=>{b.classList.toggle('active',b.dataset.mode===m);b.setAttribute('aria-pressed',b.dataset.mode===m);});$('modeHint').textContent=m==='REAL'?'Registra únicamente lo que ya se realizó.':m==='PLAN'?'Estimación para esta fecha. No modifica el avance ejecutado.':'Trabajo adicional de la misma pasada. No suma cobertura de finca.';renderLots();}
function showPage(p){page=p;['record','summary','settings'].forEach(n=>$(n+'Page').hidden=n!==p);document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===p));if(p==='summary')renderSummary();}
async function addMovement(lot,amount,kind){
 if(!db){toast('No hay almacenamiento local. Abre desde un servidor local o HTTPS.');return false;}
 if(!activity||!actualDate())return false;
 const s=getLotState(lot);amount=M.round(amount);
 if(kind==='REAL'&&(actualDate()>today()||amount<=0||amount>s.available)){toast('Revisa la fecha y las hectáreas disponibles.');return false;}
 if(kind==='PLAN'&&(amount<s.executed||amount>lot.area)){toast('La meta debe estar entre el avance real y el área del lote.');return false;}
 if(kind==='REPASO'&&(actualDate()>today()||amount<=0||amount>M.round(lot.area-s.repaso))){toast('El repaso supera el área disponible del día.');return false;}
 const movement={id:id(),activity,lotId:lot.id,pass,kind,date:actualDate(),area:amount,createdAt:new Date().toISOString(),responsible:$('responsible').value.trim()};
 if(state.connected&&!movement.responsible){toast('Escribe el nombre del responsable.');$('responsible').focus();return false;}
 const destination=state.connected?state.pending:state.records;destination.push(movement);state.responsible=movement.responsible;
 try{await save();}catch(e){destination.splice(destination.indexOf(movement),1);toast('No se pudo guardar el registro local.');return false;}
 render();toast(lot.name+' · '+(kind==='REAL'?'Avance guardado':kind==='PLAN'?'Proyección guardada':'Repaso guardado')+(state.connected?' · pendiente de sincronizar':' · demo'));
 if(state.connected&&navigator.onLine){clearTimeout(syncTimer);syncTimer=setTimeout(()=>sync(),1800);}
 return true;
}
function openPartial(lot){
 currentLot=lot;const s=getLotState(lot);
 $('dialogTitle').textContent=(mode==='PLAN'?'Proyectar ':mode==='REPASO'?'Repaso de ':'Avance de ')+lot.name;
 $('dialogInfo').textContent='Lote: '+fmt(lot.area)+' ha · Ejecutado: '+fmt(s.executed)+' ha · Pendiente: '+fmt(s.pending)+' ha';
 const input=$('amount');input.min=mode==='PLAN'?'0':'0.01';input.max=mode==='PLAN'?s.pending:mode==='REPASO'?M.round(lot.area-s.repaso):s.available;input.value=mode==='PLAN'?s.extra:'';
 $('amountLabel').firstChild.textContent=mode==='PLAN'?'Hectáreas adicionales previstas (0 para quitar plan)':mode==='REPASO'?'Hectáreas repasadas hoy':'Hectáreas adicionales ejecutadas hoy';
 $('partialDialog').showModal();input.focus();
}
function actionURL(url){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!=='script.google.com'||!u.pathname.endsWith('/exec'))throw new Error('Usa la URL oficial de implementación /exec de Google Apps Script.');return u.href;}
async function request(url,token,action,events=[]){
 const ctrl=new AbortController(), timeout=setTimeout(()=>ctrl.abort(),25000);
 try{const res=await fetch(actionURL(url),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({token,action,events}),redirect:'follow',signal:ctrl.signal,credentials:'omit'});
 if(!res.ok)throw new Error('HTTP '+res.status);const data=await res.json();if(!data.ok)throw new Error(data.error||'La API rechazó la solicitud.');return data;
 }finally{clearTimeout(timeout);}
}
function validateSnapshot(s){if(!Array.isArray(s.lots)||!s.lots.length||!Array.isArray(s.activities)||!s.activities.length||!Array.isArray(s.records))throw new Error('La hoja debe contener lotes y actividades habilitadas.');}
async function connect(){
 if(!db){toast('Almacenamiento local no disponible.');return;}
 const url=$('endpoint').value.trim(), token=$('token').value.trim();if(!url||!token){toast('Introduce la URL y la clave.');return;}
 if(state.connected&&state.pending.length&&(url!==state.endpoint||token!==state.token)){toast('Sincroniza los pendientes antes de cambiar la conexión.');return;}
 syncing=true;renderStatus();$('syncText').textContent='Comprobando conexión…';
 try{const s=await request(url,token,'snapshot');validateSnapshot(s);
 const same=state.connected&&state.endpoint===url&&state.token===token;
 state={...state,connected:true,endpoint:url,token,lots:s.lots,activities:s.activities,records:s.records,pending:same?state.pending:[],farmArea:Number(s.farmArea)||s.lots.reduce((n,l)=>n+Number(l.area),0)};
 await save();$('activitySearch').value='';activity='';moduleName='';renderOptions(true);render();$('syncText').textContent='Conectado. '+s.lots.length+' lotes cargados. Los datos demo no se enviaron a Google.';toast('Google Sheets conectado.');
 }catch(e){$('syncText').textContent='No se pudo conectar: '+e.message+' Comprueba implementación, permisos y conexión de red.';}
 finally{syncing=false;renderStatus();}
}
async function sync(){
 if(!state.connected||!navigator.onLine||syncing)return;
 syncing=true;renderStatus();$('syncText').textContent='Sincronizando…';
 try{const snapshot=state.pending.slice(0,500);const s=await request(state.endpoint,state.token,'sync',snapshot);validateSnapshot(s);
 const accepted=new Set(s.accepted||[]);state.pending=state.pending.filter(r=>!accepted.has(r.id));state.records=s.records;state.lots=s.lots;state.activities=s.activities;state.farmArea=Number(s.farmArea)||s.lots.reduce((n,l)=>n+Number(l.area),0);
 await save();renderOptions();render();const rejected=s.rejected||[];
 $('syncText').textContent=rejected.length?'Hay '+rejected.length+' registros pendientes que requieren revisión: '+rejected.map(x=>x.error).join('; '):'Sincronizado: '+new Date().toLocaleString('es-GT');
 if(rejected.length)toast('Revisa los conflictos en Ajustes.');
 }catch(e){$('syncText').textContent='Sin confirmación: '+e.message+'. Los pendientes se conservaron.';}
 finally{syncing=false;renderStatus();}
}
const csvCell=s=>'"'+String(s??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"';
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function exportCSV(){
 const rows=[['Fecha corte','Actividad','Módulo','Lote','Pasada','Área lote','Área ejecutada acumulada','Área pendiente','% Ejecutado','Meta proyectada','Repaso del día','Status']];
 state.lots.forEach(lot=>{const s=getLotState(lot);rows.push([actualDate(),activity,lot.module,lot.name,pass,lot.area,s.executed,s.pending,s.percent,s.projected,s.repaso,s.pending===0?'CERRADO':s.executed?'PARCIAL':s.extra?'PROYECTADO':'PENDIENTE']);});
 download('avances-'+actualDate()+'.csv','\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'text/csv;charset=utf-8');
}
async function init(){
 $('date').value=today();
 try{db=await openDB();state=await readDB()||fresh();await save();}catch(e){db=null;toast('No se pudo iniciar el almacenamiento local; solo vista de prueba.');}
 $('endpoint').value=state.endpoint;$('token').value=state.token;$('responsible').value=state.responsible||'';
 renderOptions(true);setMode('REAL');render();if(state.connected&&navigator.onLine)sync();
}
$('activitySearch').addEventListener('input',()=>{const q=$('activitySearch').value.toUpperCase().trim();const matches=state.activities.filter(a=>a.includes(q));if(matches.length===1){activity=matches[0];renderOptions(true);render();}else renderOptions();});
$('activity').addEventListener('change',()=>{activity=$('activity').value;renderOptions(true);render();});
$('module').addEventListener('change',()=>{moduleName=$('module').value;renderOptions(true);render();});
$('pass').addEventListener('change',()=>{pass=Number($('pass').value);render();});
$('newPass').addEventListener('click',()=>{const n=maxPass()+1;if(confirm('¿Iniciar pasada '+n+' de '+activity+' en '+moduleName+'? El avance se registra por separado. Para repaso, usa la opción Repaso.')){pass=n;renderOptions();render();}});
$('date').addEventListener('change',render);$('lotSearch').addEventListener('input',renderLots);
document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));renderLots();}));
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>showPage(b.dataset.page)));
$('lotList').addEventListener('click',async e=>{const b=e.target.closest('[data-lot]');if(!b||b.disabled)return;const lot=state.lots.find(l=>l.id===b.dataset.lot);if(!lot)return;if(b.dataset.action==='partial'){openPartial(lot);return;}b.disabled=true;const s=getLotState(lot);await addMovement(lot,mode==='PLAN'?lot.area:mode==='REPASO'?M.round(lot.area-s.repaso):s.pending,mode);b.disabled=false;});
$('cancelDialog').addEventListener('click',()=>$('partialDialog').close());
$('partialForm').addEventListener('submit',async e=>{e.preventDefault();const lot=currentLot;if(!lot)return;const btn=$('partialForm').querySelector('[type=submit]');if(btn.disabled)return;btn.disabled=true;try{const n=Number($('amount').value),s=getLotState(lot);const ok=await addMovement(lot,mode==='PLAN'?M.round(s.executed+n):n,mode);if(ok)$('partialDialog').close();}finally{btn.disabled=false;}});
$('connect').addEventListener('click',connect);$('sync').addEventListener('click',sync);$('export').addEventListener('click',exportCSV);
$('backup').addEventListener('click',()=>{const {token,...data}=state;download('respaldo-avances-'+today()+'.json',JSON.stringify(data,null,2),'application/json');});
window.addEventListener('online',()=>{renderStatus();sync();});window.addEventListener('offline',renderStatus);setInterval(()=>{if(state.connected&&navigator.onLine)sync();},60000);
if('serviceWorker'in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./service-worker.js').catch(console.warn);
init();
