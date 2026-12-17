/* v6: the Stairs section of the Campus page. Not part of the original.
   Stairs used to be a page of its own (route 'stair'); it is now a collapsible section, titled "Stairs", under the Observatory
   on the Campus page. The Stairs module (js/v6-stairs.js) still owns the content and the data, unchanged: the same storage
   keys, the same 'stair' / 'pulse' entries, the same ids and actions (st*, wk-*, gv*, pl*), so nothing saved needs a migration.
   * Routes: go('stair') (the Health Hall card, quests, links) and go('pulse') (Heartstone Hall) open the Campus page at the
     top (owner's request, 2026-10-20), with the Observatory's Details showing the logging forms (the workout half for
     'pulse'): logging happens in the Observatory now. This section, collapsed, keeps the history. A plain visit to the
     Campus page, from its door in the Health Hall, is the same without switching to Details. The address #stairs does the
     same as go('stair') (read on load and on change).
   * Collapsing is leaving, as far as the Stairs features go: the rhythm guide and the workout timer stop (the time so far is
     kept), a Stair Sense climb is paused, the camera pulse stops, the GPS card forgets its reading (event 'stairs:closed').
     Opening tells the heart-rate device module it may reconnect (event 'stairs:opened').
   * Nothing is rendered while it is collapsed; the header shows today's steps and the goal, which are the same numbers as before. */
const HWCampusStairs=(()=>{
const D=document,$id=i=>D.getElementById(i),ico=(n,s)=>HWPixel.icon(n,s||1);
let open=false;
const there=()=>S.v==='campus';


// Both maps use the same saved session IDs. Count distinct staircases, not taps.
function visits(){
  const byId=new Map(),day=today();
  for(const row of HWStairs.all()){
    if(!row.sid)continue;
    const item=byId.get(row.sid)||{sessions:0,steps:0,today:false,best:0};
    item.sessions++;item.steps+=row.total;item.best=Math.max(item.best,row.total);
    if(row.d===day)item.today=true;
    byId.set(row.sid,item);
  }
  return byId;
}
function badge(item){
  return item?'<b class="trail-mark">'+(item.today?'Logged today':'Visited')+'</b>':'';
}
function record(id){
  const item=visits().get(id);
  if(!item)return '';
  const rows=HWStairs.all().filter(r=>r.sid===id).sort((a,b)=>(b.d+b.t).localeCompare(a.d+a.t));
  return '<details class="trail-record"><summary>'+badge(item)+' My history · '+item.sessions+(item.sessions===1?' session':' sessions')+'</summary>'
    +'<p>'+item.steps+' total steps · Best session: '+item.best+' steps</p>'
    +'<ol>'+rows.slice(0,5).map(r=>'<li>'+esc(r.d+' '+r.t)+' · '+(r.kind==='workout'?'Workout':'Climb')+' · '+r.total+' steps</li>').join('')+'</ol></details>';
}
function nav(world){
  const tab=(active,action,label)=>'<button type="button" class="g cmpf" aria-pressed="'+active+'" '+(active?'disabled':'data-a="'+action+'"')+'>'+label+'</button>';
  return '<div class="trail-nav cmpfilters" role="group" aria-label="Explore maps">'+tab(!world,'cmpkmku',world?'Return to KMKU':'KMKU campus')+tab(world,'cmpworld','Explore world stairs')
    +(world?'<button type="button" class="g cmpf" data-a="trailquest">Adventure</button>':'')
    +'<button type="button" class="g cmpf" data-a="trailhistory">'+ico('stairs')+' My stairs</button></div>';
}
acts.trailquest=()=>{
  const panel=$id('world-quest')?.closest('details');if(!panel)return;
  panel.open=true;panel.querySelector('summary').focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});
};
acts.trailhistory=()=>{if(!open){openNow();redraw()}reveal('stairs');focusBtn()};
acts.trailjump=d=>{
  if(!['stlog','sthrg','ststudy','world-stage','cmpstage'].includes(d.target))return;
  const target=d.target==='cmpstage'?($id('world-stage')||$id('cmpstage')):$id(d.target);if(!target)return;
  if(d.target==='ststudy')target.querySelector('details').open=true;
  target.tabIndex=-1;target.focus({preventScroll:true});reveal(d.target);
};
function shortcuts(){
  const list=visits(),count=[...list.values()].filter(x=>x.today).length;
  const jump=(id,label)=>'<button type="button" class="g cmpf" data-a="trailjump" data-target="'+id+'">'+label+'</button>';
  return '<div class="trail-total">'+ico('stairs')+'<b>'+list.size+(list.size===1?' distinct staircase':' distinct staircases')+'</b> · '+count+' logged today</div>'
    +'<div class="cmpfilters trail-links">'+jump('stlog','History')+jump('sthrg','Heart rate')+jump('ststudy','Study')+jump('cmpstage','Map')+'</div>';
}
function summary(){const d=today(),R=rng(7),n=sp(d),k=(typeof HWStairs!=='undefined'?HWStairs.all():[]).filter(s=>R.includes(s.d)).length;
  return n+' steps today · '+k+(k===1?' session':' sessions')+' in 7 days'}
function html(){
  const body=open?shortcuts()+pages.stair():'',help=open&&typeof HWHall!=='undefined'?HWHall.panel('stair'):'',q=open&&typeof HWHall!=='undefined'?'<button type="button" class="g sm hwq stsecq" data-a="hwq" data-k="stair" aria-expanded="false" aria-controls="hwh3" aria-label="What is this section for?">?</button>':'';
  return '<section class="stsec" id="stairs" aria-labelledby="stsec-t"><div class="pxp pxn stsech"><h2 class="pxh" id="stsec-t"><button type="button" class="stsecb" id="stsec-btn" data-a="stsec" aria-expanded="'+open+'" aria-controls="stsec-body">'
    +ico('stairs',2)+'<span class="stsect"><b>Stairs</b><small>'+(typeof HWHall!=='undefined'?'ENTERED BY YOU · ':'')+summary()+'</small></span><span class="stsecv" aria-hidden="true"></span></button>'+(typeof HWLuke!=='undefined'?HWLuke.btn('stair'):'')+q+'</h2></div>'
    +'<div id="stsec-body"'+(open?'':' hidden')+'>'+help+body+'</div></section>'}

const redraw=()=>{const y=window.scrollY;render();window.scrollTo(0,y)};
function focusBtn(){const b=$id('stsec-btn');if(b)b.focus({preventScroll:true})}
function openNow(){if(open)return;open=true;HWEvents.emit('stairs:opened',{})}
function closeNow(){if(!open)return;open=false;HWEvents.emit('stairs:closed',{})}
acts.stsec=()=>{if(open)closeNow();else openNow();redraw();focusBtn()};
// OPEN STAIRS (the climbs block of the Observatory): same as the card
acts.stopen=()=>go('stair');

/** Open the section and bring it to the top of the screen (id = what to show first). */
function reveal(id){const e=$id(id)||$id('stairs');if(e)e.scrollIntoView({block:'start'})}

/* ---------- routes: the old Stairs page, and the old Pulse page, are this section ---------- */
{const g0=go;go=function(v){
  if(v==='stair'||v==='pulse'){
    if(typeof HWStairs!=='undefined')HWStairs.arrive(v);
    if(typeof HWCampus!=='undefined')HWCampus.openLog();
    const r=g0.call(this,'campus');window.scrollTo(0,0);return r}
  if(v==='campus'&&S.v!=='campus'){closeNow()} // a plain visit: collapsed
  return g0.apply(this,arguments)}}
HWEvents.on('page:viewed',e=>{if(e.view!=='campus'){open=false;clearHash()}});
HWEvents.on('data:reset',()=>{open=false});

/* ---------- the address #stairs (or #stair) opens the section, like the Health Hall card ---------- */
const hashOn=()=>/^#stairs?$/i.test(location.hash||'');
function clearHash(){if(hashOn())try{history.replaceState(null,'',location.pathname+location.search)}catch(x){}}
const applyHash=()=>{if(hashOn()&&S.v!=='onb'&&!(S.v==='welcome'&&typeof needOnb==='function'&&needOnb()))go('stair')};
addEventListener('hashchange',applyHash);
HWEvents.on('app:ready',()=>setTimeout(applyHash,0)); // once, after the first render

HWUI.css('campusstairs',`
.stsec{scroll-margin-top:8px;margin:14px 0 0}.stsech{margin-bottom:14px;padding:0}.stsech .pxh{margin:0;display:flex;align-items:center;gap:0}
.stsecb{flex:1 1 auto;min-width:0;min-height:56px;margin:0;padding:8px 12px;display:flex;align-items:center;gap:12px;text-align:left;background:none;border:0;box-shadow:none;color:var(--ink);font:inherit;text-transform:none;letter-spacing:0}
.stsect{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}.stsect b{font:var(--px-f2)/1.3 var(--fh);text-transform:uppercase}.stsect small{font:13px/1.4 var(--fn);color:var(--mut);overflow-wrap:anywhere}
.stsecv{flex:0 0 auto;width:12px;height:12px;border-right:4px solid var(--ink);border-bottom:4px solid var(--ink);transform:rotate(45deg);margin:0 6px 4px 0}
.stsecb[aria-expanded="true"] .stsecv{transform:rotate(-135deg);margin:4px 6px 0 0}
.stsecq{flex:0 0 auto;margin:0 8px 0 0}

.trail-nav.cmpfilters,.trail-links.cmpfilters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr));gap:6px;margin:0 0 12px}
.trail-nav .cmpf,.trail-links .cmpf{min-width:0;padding:6px;white-space:normal;line-height:1.3}
.trail-nav .cmpf[disabled]{opacity:1;cursor:default}
.trail-total,.trail-record{border:2px solid var(--ln);background:var(--p2);padding:10px;margin:8px 0;font:14px/1.5 var(--fn)}
.trail-total{border-inline-start:5px solid var(--gold)}
.trail-record summary,.world-stairs>details>summary{cursor:pointer;min-height:44px;line-height:1.5;padding:10px 4px;overflow-wrap:anywhere}
.trail-record{padding:0 10px}.trail-record ol{padding-left:20px}
.trail-mark{color:var(--ink);border-bottom:2px solid var(--grn);font-size:12px}
#stsec-body .ststats{grid-template-columns:repeat(auto-fit,minmax(min(132px,100%),1fr))}
#stsec-body .ststat{min-width:0;overflow-wrap:anywhere;border-top:3px solid var(--ln)}
#stsec-body .ststat:first-child{border-top-color:var(--gold)}
#stsec-body .ststat:last-child:nth-child(odd){grid-column:1/-1}
#stsec-body :is(#stlog,#sthrg,#ststudy),.cmpstage{scroll-margin-top:14px}
#world-results{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:6px;max-height:22rem;overflow:auto;padding:3px;align-items:start}
#world-results .cmpitem{grid-template-columns:auto minmax(0,1fr);min-width:0;white-space:normal;height:auto}
.world-stairs>details{border-top:2px solid var(--ln);padding-block:3px;margin:0}
.world-stairs .world-info{gap:6px}.world-stairs #world-place{min-width:0;max-width:100%}
.world-stairs .world-toolbar{gap:8px;margin:6px 0}
.world-stairs .world-quick-actions,.world-stairs .world-view-actions{flex:1 1 260px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.world-stairs .world-view-actions .world-modes{display:flex;flex-wrap:wrap;max-width:100%;gap:2px}
.world-stairs .world-toolbar button{font-size:13px;padding:6px;white-space:normal;min-width:0;line-height:1.3;margin:0;justify-content:center;flex:1}
.world-stairs .world-menu-panel{max-height:calc(100% - 104px);overflow:auto;overscroll-behavior:contain}
.world-stairs .world-menu-panel .hudgrid{grid-template-columns:repeat(auto-fit,minmax(min(90px,100%),1fr))}
.world-stairs #world-detail{overflow-wrap:anywhere}
.world-stairs #world-detail .world-preview{max-width:100%;max-height:160px;object-fit:contain}
@media(max-width:540px){
 .trail-nav.cmpfilters{grid-template-columns:repeat(3,minmax(0,1fr))}
 .world-stairs .trail-nav.cmpfilters{grid-template-columns:repeat(2,minmax(0,1fr))}
 .trail-links.cmpfilters{grid-template-columns:repeat(2,minmax(0,1fr))}
 .world-stairs .world-toolbar .world-overview{font-size:12px}
 .world-stairs .world-toolbar .cmpmode{padding:4px 2px;font-size:12px}
}
#stsec-body[hidden]{display:none}
`);
return{html,reveal,visits,badge,record,nav,get open(){return open}}})();
