(function(root){
"use strict";
const round=n=>Math.round((Number(n)+Number.EPSILON)*100)/100;
const pct=(n,d)=>d?Math.round(n/d*1000)/10:0;
const match=(r,activity,pass,lot)=>r.activity===activity&&Number(r.pass)===Number(pass)&&r.lotId===lot.id;
const real=(records,activity,pass,lot,date='9999-12-31')=>round(records.filter(r=>match(r,activity,pass,lot)&&r.kind==='REAL'&&r.date<=date).reduce((sum,r)=>sum+Number(r.area),0));
function lotState(records,activity,pass,lot,date){
 const executed=Math.min(lot.area,real(records,activity,pass,lot,date)), allExecuted=real(records,activity,pass,lot);
 const plans=records.filter(r=>match(r,activity,pass,lot)&&r.kind==='PLAN'&&r.date===date);
 const target=plans.length?Number(plans.at(-1).area):executed;
 const projected=Math.max(executed,Math.min(lot.area,target));
 const repaso=round(records.filter(r=>match(r,activity,pass,lot)&&r.kind==='REPASO'&&r.date===date).reduce((s,r)=>s+Number(r.area),0));
 return {executed,allExecuted,pending:round(Math.max(0,lot.area-executed)),available:round(Math.max(0,lot.area-allExecuted)),projected,extra:round(projected-executed),repaso,percent:pct(executed,lot.area)};
}
function aggregate(lots,records,activity,pass,date){
 let total=0,executed=0,projected=0,closed=0;
 lots.forEach(lot=>{const s=lotState(records,activity,pass,lot,date);total+=lot.area;executed+=s.executed;projected+=s.projected;if(s.pending===0)closed++;});
 return {total:round(total),executed:round(executed),projected:round(projected),closed,count:lots.length};
}
const unique=(records)=>Array.from(new Map(records.map(r=>[r.id,r])).values());
const demoLots=[{id:'DEMO/L1',name:'L1',module:'DEMO',area:1,farm:'DEMO'},{id:'DEMO/L2',name:'L2',module:'DEMO',area:2,farm:'DEMO'},{id:'DEMO/L3',name:'L3',module:'DEMO',area:3,farm:'DEMO'}];
const demoActivities=['ACTIVIDAD DE PRUEBA','MANTENIMIENTO DE PRUEBA'];
const demoRecords=[];
const api={round,pct,real,lotState,aggregate,unique,demoLots,demoActivities,demoRecords};
if(typeof module==='object'&&module.exports)module.exports=api;else root.Model=api;
})(globalThis);
