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
  return '<div class="trail-nav cmpfilters" role="group" aria-label="Explore maps">'+tab(!world,'cmpkmku','Campus')+tab(world,'cmpworld','Worldwide')
    +'<button type="button" class="g cmpf" data-a="trailhistory">My Activity</button></div>';
}
acts.trailquest=()=>{
  const panel=$id('world-quest')?.closest('details');if(!panel)return;
  $id('world-tools').open=true;panel.open=true;panel.querySelector('summary').focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});
};
acts.trailhistory=()=>{if(!open){openNow();redraw()}reveal('stairs');focusBtn()};
acts.trailjump=d=>{
  if(!['stlog','sthrg','ststudy','world-stage','cmpstage'].includes(d.target))return;
  const target=d.target==='cmpstage'?($id('world-stage')||$id('cmpstage')):$id(d.target);if(!target)return;
  if(d.target==='sthrg')target.closest('details').open=true;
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
    +ico('stairs',2)+'<span class="stsect"><b>My Activity</b><small>'+(typeof HWHall!=='undefined'?'ENTERED BY YOU · ':'')+summary()+'</small></span><span class="stsecv" aria-hidden="true"></span></button>'+(typeof HWLuke!=='undefined'?HWLuke.btn('stair'):'')+q+'</h2></div>'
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
    if(typeof HWCampus!=='undefined')HWCampus.openLog(v==='pulse');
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
let period='All',source='All',limit=10;
function activity(card){
 const days=rng(7).slice().sort(),sessions=HWStairs.all(),totals=days.map(d=>sessions.reduce((n,r)=>n+(r.d===d?r.total:0),0));
 const graph=totals.map((v,i)=>'<div><b>'+v+'</b><i style="height:'+Math.max(2,56*v/Math.max(1,...totals))+'px"></i><small>'+days[i].slice(5).replace('-','/')+'</small></div>').join('');
 const chips=(k,items,v)=>'<div class="cmpfilters" role="group" aria-label="'+k+'">'+items.map(x=>'<button type="button" class="g cmpf" data-a="trailfilter" data-k="'+k+'" data-val="'+x+'" aria-pressed="'+(v===x)+'">'+x+'</button>').join('')+'</div>';
 const L=sessions.filter(r=>(period==='All'||(period==='Today'?r.d===today():days.includes(r.d)))&&(source==='All'||(source==='Workout'?r.kind==='workout':source==='Community'?r.sid?.startsWith('shared:'):r.sid&&!r.sid.startsWith('shared:')))).reverse().sort((a,b)=>(b.d+b.t).localeCompare(a.d+a.t));
 return '<div class="card" id="stlog"><h3>'+ico('stairs')+' My Activity</h3><strong>'+totals.reduce((a,b)=>a+b,0)+' steps · Last 7 days</strong><div class="trail-bars">'+graph+'</div>'+chips('Period',['Today','7 days','All'],period)+chips('Sessions',['All','Campus','Community','Workout'],source)+'<p role="status">'+(L.length?Math.min(limit,L.length)+' of '+L.length+' sessions':'No climbs for these filters.')+'</p>'+L.slice(0,limit).map(card).join('')+(limit<L.length?'<button data-a="trailmore">Load more</button>':'')+'</div>';
}
function refreshHistory(more){
 const old=$id('stlog');if(!old)return;
 const y=scrollY;old.outerHTML=activity(HWStairs.sessionCard);
 if(more)scrollTo(0,y);
 else $id('stlog').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
}
acts.trailfilter=d=>{if(d.k==='Period')period=d.val;else source=d.val;limit=10;refreshHistory(false)};
acts.trailmore=()=>{limit+=10;refreshHistory(true)};

function wizard(el,result,distance,resultsFor,pinCoordinates){function advance(step){
    const form=el('submit');if(!form)return;
    const current=Number(form.dataset.step);
    if(current<step){
      for(const field of form.querySelectorAll('section[data-step="'+current+'"] input')){
        if(!field.validity.valid){
          const d=field.closest('details');if(d)d.open=true;
          field.reportValidity();return;
        }
      }
      if(current===2&&form.elements.name.value.trim().length<3){result('submit-result','Enter a name of at least three characters.');return}
    }
    const v=Object.fromEntries(new FormData(form));
    if(step===3){
      const nearby=[...resultsFor(),...HWCampus.points()].find(r=>!r.summary&&distance(r,{lat:+v.lat,lng:+v.lng})<12);
      el('review').textContent=[v.name.trim(),v.lat+', '+v.lng,(v.steps?v.steps+' steps':'Steps unknown')+' · '+(v.intensity||'Unrated'),v.angle?v.angle+'°':'',v.notes,v.camera?.name||v.picture?.name||'No photo',nearby?'Possible duplicate within 12 m. Check the existing pin first.':''].filter(Boolean).join('\n');
    }
    result('submit-result','');
    form.dataset.step=String(step);
    form.querySelectorAll('section[data-step]').forEach(s=>s.hidden=Number(s.dataset.step)!==step);
    el('progress').textContent=step+' of 3 · '+['Location','Stair details','Review'][step-1];
    el('submit-panel').scrollIntoView({block:'start'});
  }
  acts.worldnext=()=>advance(2);
  acts.worldback=()=>advance(1);
  acts.worldreview=()=>advance(3);
  acts.worldeditdetails=()=>advance(2);
  acts.worldgpspin=()=>{
    const f=el('submit'),fail=()=>{if(f.isConnected)result('submit-result','GPS unavailable. Choose on map or type coordinates.')};
    if(!navigator.geolocation)return fail();
    const before=[f.elements.lat.value,f.elements.lng.value].join();
    result('submit-result','Finding your location…');
    navigator.geolocation.getCurrentPosition(({coords:c})=>{
      if(!f.isConnected||f.dataset.step!=='1'||before!==[f.elements.lat.value,f.elements.lng.value].join())return;
      pinCoordinates({lat:c.latitude,lng:c.longitude});
      result('submit-result','GPS accuracy ±'+Math.round(c.accuracy)+' m. Check the entrance before continuing.');
    },fail,{enableHighAccuracy:true,timeout:10000});
  };

return advance}
HWUI.css('trail3',`
.cmpcard .trail-nav.cmpfilters,.world-stairs.cmpcard .trail-nav.cmpfilters,.cmpcard .trail-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin:0 0 8px}
.cmpcard .trail-nav button.cmpf,.cmpcard .trail-tabs button{font:700 clamp(12px,3vw,15px)/1.25 system-ui;min-height:44px;padding:5px 1px;margin:0;overflow-wrap:anywhere;min-width:0}
.trail-search .cmpfind{position:relative;inset:auto;width:100%;--panel:#171332;--ink:white;--line:#8e82ba;--mut:#ded9ff}
.trail-search .cmpfind input{font-size:16px}
.trail-search .cmpfres{position:absolute;width:100%}
#cmpstage:not(.cmpfull),#world-stage:not(.cmpfull){height:clamp(384px,65dvh,740px)}
#cmpstop{inset:auto 0 0;display:grid;grid-template-columns:64px 1fr;grid-template-rows:auto auto auto;justify-items:stretch;align-items:center;max-height:96%;overflow:auto;overscroll-behavior:contain;gap:8px;background:linear-gradient(145deg,#322757,#15132e 65%);border:1px solid #9884ce;border-top:3px solid var(--mc);border-radius:20px 20px 0 0;box-shadow:0 -8px 28px #08041c77;color:white;padding:12px;z-index:30}
#cmpstop *{animation:none!important}
#cmpstop .cmpdisc{grid-area:1/1;width:64px;height:64px;box-shadow:none;padding:2px}
#cmpstop .cmpstoph{grid-area:1/2;text-align:left;padding:0 36px 0 0;touch-action:none;overflow-wrap:anywhere;line-height:1.2}
#cmpstop .cmpstoph small{display:block;margin-top:3px}
#cmpstop .cmpstopbg,#cmpstop .cmpdiscr,#cmpstop .cmpphoto span,#cmpstop .cmpphoto small{display:none}
#cmpstop .cmpstopx{top:6px;right:4px}
#cmpstop .cmpstopa,#cmpstop .trail-quick{grid-column:1/-1}
#cmpstop .trail-quick{display:grid;gap:6px}
#cmpstop button:not(.cmpstopx),#cmpstop input{font:700 14px/1.25 system-ui;margin:0;min-height:42px;min-width:0;padding:5px;border-radius:11px}
#cmpstop .g,#cmpstop input{background:#322958;border:1px solid #9184c3;color:#fff}
#cmpstop .trail-quick [aria-pressed=true],#cmpstop [data-a=trailconfirm],.trail-nav.cmpfilters button.cmpf[disabled]{background:linear-gradient(#ffeba5,#efbc49);color:#291931;border-color:#f9d977;text-shadow:none}
#cmpstop .trail-count{display:grid;grid-template-columns:minmax(0,1fr) minmax(138px,1.4fr);gap:7px}
#cmpstop label{font:600 13px/1.55 system-ui;margin:0;color:white;min-width:0}
.trail-count span{display:grid;grid-template-columns:42px 1fr 42px;gap:3px}
#cmpstop input{width:100%;text-align:center;font-size:16px}
.trail-presets{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
#cmpstop .cmpstopa button{flex:auto;font-size:12px}
#cmpstop.expanded{height:96%}
@media(min-width:760px){#cmpstop{inset:8px 8px 8px auto;width:min(360px,95%);border-radius:18px;align-content:center}}
.trail-bars{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));align-items:end;text-align:center;gap:3px;margin:14px 0;color:#fff;font:12px system-ui}
.trail-bars i{display:block;width:60%;background:linear-gradient(#ffe794,#e69b36);margin:5px auto;border-radius:5px 5px 1px 1px}
.trail-bars b{display:block;overflow-wrap:anywhere}
.trail-heart summary,#world-tools>summary{font-weight:bold;padding:12px;cursor:pointer}
#world-submit [hidden],#world-catalog [hidden]{display:none!important}
#world-review{white-space:pre-line;overflow-wrap:anywhere;padding:14px;background:#171332;color:white;border-radius:14px}
#world-catalog article img{width:54px;height:54px;object-fit:cover;float:left;border-radius:12px;margin-right:10px}
#world-catalog article{display:flow-root}
#world-catalog select{min-width:0;max-width:100%}
#world-directory-search{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px;margin:5px 0}
#world-directory-search>*{margin:0;min-width:0;font-size:14px}
#world-catalog .row>*{flex:1 1 90px}
#world-submit section>button{margin:6px 4px 6px 0}
#world-progress{font-weight:700;color:#ffdf93}
#world-submit-panel{scroll-margin-top:15px}
@media(min-width:900px){.world-stairs #world-directory-search{width:48%;margin-left:auto}.world-stairs .world-info:has(+ #world-place-results:empty){float:left;width:49%}.world-toolbar{clear:both}}
.world-stairs.cmpcard .world-toolbar{display:grid;grid-template-columns:minmax(0,2fr) minmax(80px,1fr);gap:4px}
.world-stairs.cmpcard .world-view-actions{display:block}
.world-stairs .world-quick-actions button,.world-stairs .world-modes button{font-size:12px;padding:3px 1px}
.world-stairs .world-info{margin:5px 0}
.world-stairs #world-place input,#world-directory-search input,#trailfind{padding:8px 10px;font:16px system-ui;color:white;background:#14132d;border:1px solid #9387bb}
.world-stairs #world-place input::placeholder,#world-directory-search input::placeholder,#trailfind::placeholder{color:#c9c6e0}
#world-directory-search button,#world-place button{width:76px;font:600 14px system-ui;padding:5px}
#world-submit [data-a=worldnext],#world-submit [data-a=worldreview]{background:#ffce66;color:#241734}
#cmpstop .cmpstoph small{opacity:1;color:#f2eafa}
#cmpcard .cmpwrap .cmppanel .cmpitem{min-height:48px}
#cmpcard .trail-search .cmpfres{z-index:20}
#cmpstop .trail-count input{appearance:textfield}
#cmpstop input::-webkit-inner-spin-button{appearance:none}
#world-tools .world-weather{padding:8px 0}
.cmpstage:has(#cmpstop) .cmppill{display:none}
.cmpcard .trail-nav{scroll-margin-top:56px}
#cmpstop .trail-quick small{font-size:13px;color:#dedaf0}
#cmpstop .trail-quick button[data-a=trailconfirm]{font-size:15px;min-height:46px}
#cmpstop .cmpstopa button{font-size:13px}
`);
return{wizard,distanceLabel:m=>m<1000?Math.round(m)+' m':(m/1000).toFixed(1)+' km',activity,html,reveal,visits,badge,record,nav,get open(){return open}}})();
