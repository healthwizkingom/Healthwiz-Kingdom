/* v6: the campus map's landmarks, journal, layers, feedback and sigils (owner's request, 2026-10-20). Not part of the original.
   * Landmarks (observatory/landmarks.js): optional markers for places MAPPED in the OpenStreetMap export (the gate, the named
     buildings, the squares and the Astaka, the pitches, the water towers). Tapping one opens a card: what it is, its OSM
     id, its level on the illustrative terrain, the nearest staircases. The first time, a discovery animation plays.
   * Discovery and explored areas: a device-only record (localStorage 'hw_obs_found': {landmark id: date}), apart from the
     save and from health records. Exploring is opening a place on the map; it is never treated as a climb, and it gives no
     XP, badges or sigils. The Map journal lists what was discovered and which of the four areas (the base and the three
     raised levels of data/elevation-zones.geojson) the discoveries cover.
   * Layers (device preference 'hw_obs_layers'): staircase markers, landmarks, building labels, terrain contours, paths and
     the decorative effects can each be hidden.
   * A saved stair session (entry:added with a staircase) lights a sigil over its marker; in Fantasy, sparks and a pulse of
     light along the nearest path (observatory/map.js celebrate). Feedback for a real save only, never a loop.
   * Staircase sigils: original badges for recorded stair sessions only (HWStairs.all(), the saved entries): 1, 5, 10, 25
     and 50 sessions, and 3 and 8 different campus staircases. At most two sessions a day count, so climbing more in one
     day earns nothing; no XP, no streaks, nothing to keep up.
   * Arcane controls: the map's buttons as small instruments (a compass whose needle shows north, rotate, zoom, 2D/3D,
     layers), with familiar symbols; their look is in js/v6-campus-css.js and here. */
const HWCampusMagic=(()=>{
const FK='hw_obs_found',LK='hw_obs_layers';
const LAY=[['stairs','Staircase markers'],['landmarks','Landmarks'],['labels','Building labels'],['contours','Terrain contours'],['paths','Paths'],['effects','Decorative effects']];
const AREAS=[['base','The base (no raised level)'],['upper-cluster','Upper cluster (middle level)'],['south-terrace','Blok C terrace'],['southern-region','Southern region (highest level)']];
const ls={get(k,d){try{const v=JSON.parse(localStorage.getItem(k)||'null');return v&&typeof v==='object'?v:d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const found=()=>ls.get(FK,{});
const layState=()=>{const o=ls.get(LK,{}),r={};LAY.forEach(([k])=>{r[k]=o[k]!==false});return r};
let open=null,panel=false,fresh=null;
const ctl=()=>typeof HWCampus!=='undefined'?HWCampus.map:null;
const list=()=>{const c=ctl();return c&&c.landmarks?c.landmarks:[]};
const facts=l=>{try{return window.HWObsMap&&window.HWObsMap.facts?window.HWObsMap.facts(l.lng,l.lat):null}catch(e){return null}};
const areaOf=l=>{const f=facts(l);return f&&f.zone?f.zone.id:'base'};
const dist=(a,b,c,d)=>{const R=6371008.8,k=Math.PI/180,x=(d-b)*k*Math.cos((a+c)/2*k),y=(c-a)*k;return Math.hypot(x,y)*R};
const keepY=()=>{const y=scrollY;render();scrollTo(0,y)};

/* ---------- the stage: the layers button and panel, the landmark card ---------- */
function layerBtn(b){return b('cmplay','Map layers: show or hide markers, labels, contours, paths and effects','<svg viewBox="0 0 24 24" aria-hidden="true" class="cmpsv2"><path d="m12 4 9 5-9 5-9-5Z"/><path d="m3 14 9 5 9-5"/></svg>',' id="cmplayb" aria-expanded="'+panel+'" aria-controls="cmplayp"')}
function stage(){let h='';const st=layState();
  if(panel)h+='<div class="cmplayp" id="cmplayp" role="group" aria-label="Map layers"><b>Layers</b>'+LAY.map(([k,n])=>'<button type="button" class="cmpsb" data-a="cmplayt" data-k="'+k+'" aria-pressed="'+st[k]+'">'+n+'</button>').join('')+'<small>Kept on this device.</small></div>';
  const l=open&&list().find(x=>x.id===open);
  if(l){const F=found(),f=facts(l),z=f&&f.zone,P=typeof HWCampus!=='undefined'?HWCampus.points():[];
    const near=P.map(g=>({g,d:dist(l.lat,l.lng,g.lat,g.lng)})).sort((a,b)=>a.d-b.d).slice(0,2);
    h+='<div class="cmplmk'+(fresh===l.id?' new':'')+'" id="cmplmk" role="dialog" aria-modal="false" aria-labelledby="cmplmk-t">'
      +'<button type="button" class="cmpsx" data-a="cmplmkx" aria-label="Close">×</button>'
      +(fresh===l.id?'<p class="cmplmkd" role="status">New landmark discovered</p>':'')
      +'<b id="cmplmk-t">'+esc(l.name)+'</b><small>'+esc(l.kindName)+' · mapped in OpenStreetMap ('+esc(l.osm.join(', '))+')'+(l.named?'':'; not named there, so called by what it is and the nearest named building')+'</small>'
      +'<p>'+(z?'On the '+esc(z.name)+' level ('+esc(z.region)+'), illustrative height.':'On the base level of the map.')+'</p>'
      +(near.length?'<p>Nearest staircases: '+near.map(n=>'<button type="button" class="cmplnk" data-a="cmppick" data-id="'+n.g.items[0].id+'">'+esc(n.g.items[0].name)+'</button> (about '+Math.round(n.d/5)*5+' m, real location)').join(', ')+'.</p>':'')
      +'<p class="mut">'+(F[l.id]?'Discovered on '+esc(F[l.id])+'.':'')+' Exploring the map is not a climb: it adds nothing to your health records.</p></div>'}
  return h}

/* ---------- below the map: staircase sigils and the map journal ---------- */
const SIG=[['first','First Step',1,'s'],['five','Five Ascents',5,'s'],['ten','Ten Ascents',10,'s'],['tf','Twenty-five Ascents',25,'s'],['fifty','Fifty Ascents',50,'s'],['way','Wayfarer',3,'d'],['path','Pathfinder',8,'d']];
/** Counted sessions (at most 2 a day) and the different staircases, from saved stair sessions only. */
function counts(){const L=typeof HWStairs!=='undefined'?HWStairs.all():[],per={},ids=new Set();let n=0;
  for(const s of L){per[s.d]=(per[s.d]||0)+1;if(per[s.d]<=2)n++;if(s.sid)ids.add(s.sid)}
  return{s:n,d:ids.size,all:L.length}}
function sigilSvg(i,on){const shape=['<circle cx="20" cy="20" r="17"/>','<path d="M20 3l15 8.5v17L20 37 5 28.5v-17Z"/>','<path d="M13 3h14l10 10v14L27 37H13L3 27V13Z"/>','<path d="M20 2l4.5 9.5L35 13l-7.5 7.5L30 31l-10-5-10 5 2-10.5L5 13l10.5-1.5Z"/>','<path d="M20 2 38 20 20 38 2 20Z"/>','<circle cx="20" cy="20" r="17"/><circle cx="20" cy="20" r="12"/>','<path d="M20 3l15 8.5v17L20 37 5 28.5v-17Z"/><circle cx="20" cy="20" r="9"/>'][i];
  return '<svg viewBox="0 0 40 40" class="cmpsig'+(on?' on':'')+'" aria-hidden="true" focusable="false"><g class="sg1">'+shape+'</g><path class="sg2" d="M12 27h5v-4h5v-4h5v-4h3"/></svg>'}
function sigils(){const c=counts();
  return '<div class="cmpwx cmpsigs" id="cmpsigs"><b>'+HWPixel.icon('achievement',1)+' Staircase sigils</b><ul>'+SIG.map(([id,name,need,k],i)=>{const have=k==='s'?c.s:c.d,on=have>=need;
    return '<li class="'+(on?'on':'')+'" data-sig="'+id+'">'+sigilSvg(i,on)+'<span><b>'+name+'</b><small>'+(k==='s'?need+' recorded stair session'+(need>1?'s':''):need+' different campus staircases')+' · '+(on?'earned':Math.min(have,need)+' of '+need)+'</small></span></li>'}).join('')+'</ul>'
    +'<p class="mut cmpsmall">From your saved stair sessions only: viewing or tapping the map never counts. At most two sessions a day count, so there is nothing to gain from climbing more in one day; rest days are part of training. Sigils give no XP.</p></div>'}
function journal(){const L=list(),F=found();
  if(!L.length)return '<div class="cmpwx" id="cmpjournal"><b>'+HWPixel.icon('map',1)+' Map journal</b><p class="mut">The landmarks appear with the map (open the app from its web address).</p></div>';
  const got=L.filter(l=>F[l.id]),areas=new Set(got.map(areaOf));
  return '<div class="cmpwx" id="cmpjournal"><b>'+HWPixel.icon('map',1)+' Map journal</b><p>Landmarks discovered: <b>'+got.length+'</b> of '+L.length+' · Areas explored: <b>'+areas.size+'</b> of '+AREAS.length+'</p>'
    +'<ul class="cmpareas">'+AREAS.map(([k,n])=>'<li class="'+(areas.has(k)?'on':'')+'">'+n+'</li>').join('')+'</ul>'
    +'<div class="cmplmks">'+L.map(l=>'<button type="button" class="sm cmplmkb'+(F[l.id]?' on':' g')+'" data-a="cmplmk" data-id="'+l.id+'">'+(F[l.id]?esc(l.name):'Undiscovered '+esc(l.kindName.toLowerCase()))+'</button>').join('')+'</div>'
    +'<p class="mut cmpsmall">A place is discovered when you open it on the map. That is exploring, not climbing: it adds nothing to your health records, XP, badges or sigils. Kept on this device only.</p>'
    +(got.length?'<button type="button" class="g sm" data-a="cmplmkreset">FORGET DISCOVERIES</button>':'')+'</div>'}
function below(){return sigils()+journal()}

/* ---------- actions ---------- */
acts.cmplay=()=>{panel=!panel;keepY()};
acts.cmplayt=d=>{const st=layState();if(!(d.k in st))return;st[d.k]=!st[d.k];ls.set(LK,st);const c=ctl();if(c&&c.layers)c.layers(st);nameLayers.get(c?.map)?.show(st.labels);keepY()};
function openLm(id,fly){const c=ctl(),l=list().find(x=>x.id===id);if(!l)return;const F=found();fresh=null;
  if(!F[id]){F[id]=today();ls.set(FK,F);fresh=id;if(c)c.discover(id);toast('New landmark discovered: '+l.name)}
  open=id;const layer=nameLayers.get(c?.map);if(layer)layer.highlight(layer.buildings.find(b=>l.osm?.includes(b.osm)));if(c){c.selectLandmark(id);if(fly)c.flyTo(l.lng,l.lat)}keepY()}
acts.cmplmk=d=>openLm(d.id,true);
acts.cmplmkx=()=>{open=null;fresh=null;const c=ctl();if(c)c.selectLandmark(null);keepY()};
acts.cmplmkreset=()=>{if(!confirm('Forget the landmarks you discovered on this device? Your health records are not touched.'))return;ls.set(FK,{});const c=ctl();if(c)c.landmarkFound([]);open=null;keepY()};
// a stair session saved for a staircase on the map: the feedback on its marker
HWEvents.on('entry:added',e=>{const x=e&&e.entry;if(!x||x.c!=='stair'||!x.m||!x.m.sid||S.v!=='campus')return;
  setTimeout(()=>{const c=ctl();if(!c||!c.ready||typeof HWCampus==='undefined')return;const g=HWCampus.points().find(p=>p.items.some(s=>s.id===x.m.sid));if(g)c.celebrate(g.key)},60)});
HWEvents.on('data:reset',()=>{open=null;fresh=null});
/** The map is ready: its compass needle follows the bearing. */

/* Upright screen-space labels. Use only the campus geometry already loaded by MapLibre. */
const nameLayers=new WeakMap();
function campusNames(c){
 const m=c.map;if(!m.getContainer||nameLayers.has(m))return;
 const geo=m.getSource?.('osm')?.serialize?.()?.data || m.getStyle?.()?.sources?.osm?.data;
 if(!Array.isArray(geo?.features))return;
 const host=m.getContainer(),canvas=document.createElement('canvas'),pen=canvas.getContext('2d');
 if(!pen||!pen.roundRect)return;
 canvas.className='hwCampusNames';canvas.setAttribute('aria-hidden','true');
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 let target=null,frame=0,removed=false,enabled=layState().labels;
function inside(x,y,r){
 let yes=false;
 for(let i=1;i<r.length;i++){
 const [a,b]=r[i-1],[c,d]=r[i];
 if((b>y)!=(d>y)&&x<(c-a)*(y-b)/(d-b)+a)yes=!yes
 }return yes
}
function anchor(r){
 // Polygon centroid, or a point inside the widest interior strip for a concave outline.
 let area=0,sx=0,sy=0;
 for(let i=1;i<r.length;i++){
 const [a,b]=r[i-1],[c,d]=r[i],v=a*d-b*c;area+=v;sx+=(a+c)*v;sy+=(b+d)*v
 }
 let lng=sx/(3*area),lat=sy/(3*area);
 if(!inside(lng,lat,r)){
 let a=Math.min(...r.map(p=>p[1])),b=Math.max(...r.map(p=>p[1])),best=0;
 for(let j=1;j<24;j++){
 let y=a+(b-a)*j/24,xs=[];
 for(let i=1;i<r.length;i++){const [u,v]=r[i-1],[x,t]=r[i];if((v>y)!=(t>y))xs.push(u+(x-u)*(y-v)/(t-v))}
 xs.sort((x,y)=>x-y);
 for(let k=1;k<xs.length;k+=2)if(xs[k]-xs[k-1]>best){lng=(xs[k]+xs[k-1])/2;lat=y;best=xs[k]-xs[k-1]}
 }}
 return {lng,lat}
}
const buildings=geo.features.filter(f=>f.geometry.type==='Polygon'&&(f.properties.kind==='building'||f.properties.kind==='sport'&&f.properties.name)).map((f,i)=>{
 let p=f.properties,ref='B'+String(i+1).padStart(2,'0');
 return {...anchor(f.geometry.coordinates[0]),name:p.name||ref,ref,known:!!p.name,sport:p.kind==='sport',osm:p.osm}
});

 let lastPaint=-Infinity;
 function refresh(){if(!frame&&!removed)frame=requestAnimationFrame(t=>{frame=0;if(m.isMoving?.()&&t-lastPaint<32)return;lastPaint=t;paintNames()})}
 function paintNames(){
 canvas.hidden=!enabled;
 if(!enabled||!host.isConnected)return;
 const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;
 const ratio=Math.min(m.isMoving?.()?1.25:2,window.devicePixelRatio||1),W=Math.round(w*ratio),H=Math.round(h*ratio);
 if(canvas.width!==W||canvas.height!==H){canvas.width=W;canvas.height=H}
 pen.setTransform(ratio,0,0,ratio,0,0);pen.clearRect(0,0,w,h);
 const zoom=m.getZoom()+1,box=host.getBoundingClientRect(),taken=[];
 const stage=host.closest('.cmpstage')||host;
 for(const el of stage.querySelectorAll('.stm,.clu,.lmk,.mydot,.asthud,.cmpmodes,.cmpmap>a,.hudbtn,.hudwavebtn,.cmpfsb,.maplibregl-ctrl')){
 const r=el.getBoundingClientRect();if(r.width&&r.height)taken.push([r.left-box.left-3,r.top-box.top-3,r.right-box.left+3,r.bottom-box.top+3])
 }
 if(m.pinBoxes)taken.push(...m.pinBoxes());
 const project=p=>{const q=m.project([p.lng,p.lat]);return [q.x,q.y]};
 const planned=[],used=new Set();
 const candidates=buildings.filter(b=>b.known||zoom>=18.6||target===b).map(b=>{let [x,y]=project(b);return {b,x,y,weight:(target===b?-100:b.known?0:20)+Math.hypot(x-w/2,y-h/2)/Math.max(w,h)}}).sort((a,b)=>a.weight-b.weight);
 for(let {b,x,y} of candidates){
 if(x<0||x>w||y<0||y>h||zoom<18&&used.has(b.name))continue;
 const active=b===target,fs=active?16:zoom<17.5?13:15;
 const font='bold '+fs+'px system-ui, sans-serif';pen.font=font;
 const lines=b.name.startsWith('Asrama ')&&zoom<18.5?['Asrama',b.name.slice(7)]:[b.name];
 let width=Math.ceil(Math.max(...lines.map(t=>pen.measureText(t).width)))+16,height=lines.length*(fs+3)+8;
 const positions=[[0,0],[0,-height/2-17],[0,height/2+16],[width/2+15,0],[-width/2-15,0]];
 for(let dy of [-1,1])for(let dx of [-1,1])positions.push([dx*(width/2+8),dy*(height/2+18)]);
 if(b.known)for(let dy of [-1,1])for(let dx of [0,-1,1])positions.push([dx*width*.56,dy*(height/2+48)]);
 for(let [dx,dy] of positions){
 const l=Math.round(x+dx-width/2),t=Math.round(y+dy-height/2),r=l+width,d=t+height;
 if(l<4||r>w-4||t<4||d>h-4||taken.some(([a,b,c,e])=>a<r+2&&c>l-2&&b<d+2&&e>t-2))continue;
 taken.push([l-4,t-4,r+4,d+4]);used.add(b.name);
 planned.push({b,font,fs,lines,l,t,width,height,active});
 if(dx||dy){pen.beginPath();pen.moveTo(x,y);pen.lineTo(clamp(x,l,r),clamp(y,t,d));pen.lineWidth=3;pen.strokeStyle='white';pen.stroke();pen.lineWidth=1.5;pen.strokeStyle='#241739';pen.stroke()}
 break
 }}
 if(m.pinBoxes)for(const [x,y,r,d] of m.pinBoxes())pen.clearRect(x,y,r-x,d-y);
 for(const {b,font,fs,lines,l,t,width,height,active} of planned){
 pen.beginPath();pen.roundRect(l,t,width,height,7);pen.fillStyle=active?'#ffdc85':b.known?'#211633':'#374354';pen.fill();
 pen.strokeStyle=active?'#211633':b.known?'#ffdb8a':'#fff';pen.lineWidth=1.5;pen.stroke();
 pen.font=font;pen.textAlign='center';pen.textBaseline='middle';pen.fillStyle=active?'#211633':'white';
 lines.forEach((line,i)=>pen.fillText(line,l+width/2,t+height/2+1+(i-(lines.length-1)/2)*(fs+3)))
 }
}

 const listeners=['move','moveend','resize','idle'];
 nameLayers.set(m,{buildings,refresh,show(on){enabled=on;canvas.hidden=!on;refresh()},highlight(b){target=b;refresh()}});
 host.append(canvas);host.classList.add('hwNamesOn');
 for(const event of listeners)m.on(event,refresh);
 m.on('remove',()=>{removed=true;cancelAnimationFrame(frame);canvas.remove();host.classList.remove('hwNamesOn');nameLayers.delete(m)});
 refresh()
}
function buildingResults(q){
 const layer=nameLayers.get(ctl()?.map);if(!layer)return '';
 const words=q.toLowerCase().split(/\s+/);
 return layer.buildings.filter(b=>words.every(v=>(b.ref+' '+b.name).toLowerCase().includes(v))).slice(0,6).map(b=>
 '<li><button type="button" class="cmpfr" data-a="cmpbuilding" data-ref="'+b.ref+'">'+HWPixel.icon('map',1)+'<span><b>'+esc(b.name)+'</b><small>'+(b.known?'Campus · '+esc(b.osm):'Temporary reference · name unavailable')+'</small></span></button></li>').join('')
}
acts.cmpbuilding=d=>{
 const c=ctl(),layer=nameLayers.get(c?.map),b=layer?.buildings.find(x=>x.ref===d.ref);if(!b)return;
 if(HWCampusHud.state.menu)acts.hudmenu();
 acts.cmpqx();layer.highlight(b);c.map.easeTo({center:[b.lng,b.lat],zoom:18.7,duration:HWUI.reduced()?0:400});
 if(!layState().labels)toast('Turn on Building labels in Layers to show names.')
};
HWUI.css('campusnames',`
.cmpmap .hwCampusNames{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2}
.cmpmap.hwNamesOn .blab,.cmpmap.hwNamesOn .lmk .lmkn{display:none!important}
.cmpmap .lmk .lmkn,.cmpmap .blab{color:white!important;background:#211633!important;border:1px solid #ffcf69!important;font:700 15px/1.3 system-ui,sans-serif!important;text-shadow:none!important;border-radius:7px;padding:4px 8px}
.cmpmap .lmk .lmkn{transform:translateX(-50%)!important}
.cmpmap button.lmk{min-height:0;padding:0;border-radius:50%}
.cmpmap button.lmk .lmki{transform:none}
`);

function ready(c){const m=c&&c.map;if(!m)return;const set=()=>{const n=document.getElementById('cmpcomp');if(n)n.style.setProperty('--b',(-m.getBearing())+'deg')};m.on('rotate',set);set();campusNames(c)}
{const p=pages.campus;if(p)pages.campus=function(){const h=p.apply(this,arguments);Promise.resolve().then(()=>{const c=ctl();if(c&&c.map){const n=document.getElementById('cmpcomp');if(n)n.style.setProperty('--b',(-c.map.getBearing())+'deg')}});return h}}

HWUI.css('campusmagic',`
.cmplayp{position:absolute;right:58px;top:10px;z-index:7;display:flex;flex-wrap:wrap;gap:6px;max-width:min(300px,calc(100% - 80px));padding:8px 10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);color:var(--ink)}
.cmplayp b{width:100%;font-size:13px}.cmplayp small{width:100%;color:var(--mut);font-size:12px}.cmplayp .cmpsb{min-height:36px}.cmplayp .cmpsb[aria-pressed="true"]{outline:2px solid var(--acc,#f2c14e)}.cmplayp .cmpsb[aria-pressed="false"]{opacity:.7;text-decoration:line-through}
.cmplmk{position:absolute;left:10px;bottom:62px;z-index:7;width:min(320px,calc(100% - 80px));padding:10px 12px;background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);color:var(--ink);font-size:14px}
.cmplmk>b{display:block;font-size:16px;padding-right:28px}.cmplmk small{display:block;color:var(--mut);font-size:12px;margin:2px 0 6px}.cmplmk p{margin:6px 0}.cmplmk .cmpsx{position:absolute;right:6px;top:6px}
.cmplmkd{margin:0 0 4px!important;font:700 12px var(--fl,inherit);letter-spacing:.06em;color:#b8862a;text-transform:uppercase}
.cmpcard[data-mode="fantasy"] .cmplmk{border-color:#8f7fd8;box-shadow:0 0 0 1px rgba(242,193,78,.25),0 0 22px rgba(143,127,216,.35)}
.cmpcard[data-mode="fantasy"] .cmplmkd{color:#ffd36a;text-shadow:0 0 8px rgba(255,211,106,.7)}
.cmplmk.new{animation:cmplmkin .6s ease-out}@keyframes cmplmkin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
html.hw-rm .cmplmk.new,html.hw-still .cmplmk.new{animation:none}
.cmpsigs ul{list-style:none;margin:8px 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}
.cmpsigs li{display:flex;gap:8px;align-items:center;opacity:.6}.cmpsigs li.on{opacity:1}.cmpsigs li span{display:flex;flex-direction:column}.cmpsigs small{color:var(--mut);font-size:12px}
.cmpsig{flex:0 0 40px;width:40px;height:40px}.cmpsig .sg1{fill:var(--p2,#eee);stroke:var(--mut,#888);stroke-width:2}.cmpsig .sg2{fill:none;stroke:var(--mut,#888);stroke-width:2.5;stroke-linejoin:round}
.cmpsig.on .sg1{fill:#3a2a12;stroke:#ffd36a}.cmpsig.on .sg2{stroke:#ffe9a8}.cmpsig.on{filter:drop-shadow(0 0 4px rgba(255,211,106,.6))}
.cmplg.lmkl{border-radius:50% 50% 50% 2px;transform:rotate(-45deg);background:#b8862a}
.cmpareas{list-style:none;margin:6px 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}.cmpareas li{font-size:12px;padding:2px 8px;border-radius:10px;border:1px dashed var(--line);color:var(--mut)}.cmpareas li.on{border-style:solid;border-color:#b8862a;color:var(--ink)}
.cmplmks{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.cmplmkb{min-height:36px;margin:0;font-size:13px;opacity:.75}.cmplmkb.on{opacity:1;border-color:#b8862a}
/* arcane controls: the map's buttons as small brass-ringed instruments (Fantasy); the same familiar symbols */
.cmpsv2{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.cmpcomp{position:relative;display:inline-grid;place-items:center;width:26px;height:26px}.cmpcomp b{position:relative;font-size:10px;line-height:1;margin-top:13px}
.cmpcomp i{position:absolute;left:50%;top:1px;width:0;height:0;margin-left:-4px;border:4px solid transparent;border-bottom:11px solid #d9453d;transform-origin:4px 12px;transform:rotate(var(--b,0deg));transition:transform .15s}
.cmpcard[data-mode="fantasy"] .cmpctls .cmpctl{border-radius:50%;background:radial-gradient(circle at 50% 35%,#2b3a7c,#121a44 70%);color:#ffe9a8;border:2px solid #c99a3c;
  box-shadow:inset 0 0 0 2px #121a44,inset 0 0 0 3px rgba(255,233,168,.35),0 0 10px rgba(143,127,216,.45)}
.cmpcard[data-mode="fantasy"] .cmpctls .cmpctl:hover{box-shadow:inset 0 0 0 2px #121a44,inset 0 0 0 3px rgba(255,233,168,.6),0 0 14px rgba(255,211,106,.6)}
.cmpcard[data-mode="fantasy"] .cmpctls .cmpctl[aria-pressed="true"],.cmpcard[data-mode="fantasy"] .cmpctls .cmpctl[aria-expanded="true"]{background:radial-gradient(circle at 50% 35%,#f2c14e,#a5741f 75%);color:#1a1430}
.cmpcard[data-mode="fantasy"] .cmpcomp i{border-bottom-color:#ffd36a;filter:drop-shadow(0 0 3px #ffd36a)}
`);
function bar(light){
 return '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;margin:6px 0">'+
 [['cmpdimension',light?'Open 3D':'Back to 2D'],['cmpme','Me','Find my location'],['cmpfit','Fit'],['cmpzout','&minus;','Zoom out'],['cmpzin','+','Zoom in']].map(([a,t,l])=>'<button type="button" data-a="'+a+'" aria-label="'+(l||t)+'" style="min-width:40px;min-height:40px;padding:4px 9px;border-radius:13px;background:#241c44;border:1px solid #9885c0;color:#ffdf93;font:bold 14px system-ui">'+t+'</button>').join('')+'</div>'
}
// The same geographic points and selection handlers drive both renderers.
let cachedGeo;
async function lightweight(opts){
 if(!cachedGeo)cachedGeo=fetch('data/campus-osm.geojson').then(res=>{
   if(!res.ok)throw Error('Campus data unavailable');
   return res.json()
 }).catch(e=>{cachedGeo=null;throw e});
 const geo=await cachedGeo;
 if(opts.cancelled())throw Error('Cancelled');
 const home={lat:5.3511,lng:100.53845},host=opts.container,C=document.createElement('canvas'),ctx=C.getContext('2d');
 C.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none';
 const credit=document.createElement('a');credit.href='https://www.openstreetmap.org/copyright';credit.textContent='© OpenStreetMap contributors';credit.target='_blank';credit.rel='noopener';
 credit.style.cssText='position:absolute;right:0;bottom:0;background:#ffffffde;color:#182741;font:11px system-ui;padding:2px 5px';
 host.append(C,credit);
 let center={...home},z=17,w,h,frame,pins=[],me=null,focus,filter,mode=opts.mode,layers=opts.layers,groups=opts.groups,timer;
const clamp=(n,l,r)=>Math.min(r,Math.max(l,n)),rad=Math.PI/180,wrap=x=>((x+540)%360+360)%360-180,zoomSize=()=>256*2**z;
function xy(p){return [(p.lng+180)/360,(1-Math.asinh(Math.tan(clamp(p.lat,-85.05,85.05)*rad))/Math.PI)/2]}
function ll(x,y){return {lng:wrap(x*360-180),lat:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,1))))/rad}}
function at(p){let [x,y]=xy(p),[a,b]=xy(center);return [w/2+(x-a-Math.round(x-a))*zoomSize(),h/2+(y-b)*zoomSize()]}
function under(x,y){let [a,b]=xy(center);return ll(a+(x-w/2)/zoomSize(),b+(y-h/2)/zoomSize())}
function limit(){center.lat=clamp(center.lat,geo.bounds[1],geo.bounds[3]);center.lng=clamp(center.lng,geo.bounds[0],geo.bounds[2])}
function fit(){center={...home};z=clamp(Math.log2(Math.min(Math.max(60,w-42)/.00435,Math.max(80,h-166)/.006)*360/256),15,18);draw()}
const order=['campus','sport','square','road_major','road','footway_covered','building','roof','water_tower'];
const shapes=geo.features.filter(f=>order.includes(f.properties.kind)).sort((a,b)=>order.indexOf(a.properties.kind)-order.indexOf(b.properties.kind));
function ground(){
 ctx.lineJoin='round';ctx.lineCap='round';
 for(const f of shapes){const k=f.properties.kind,poly=f.geometry.type==='Polygon',pts=(poly?f.geometry.coordinates[0]:f.geometry.coordinates).map(([lng,lat])=>at({lng,lat}));
 if(!layers.paths&&k==="footway_covered")continue;ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
 if(poly){ctx.closePath();ctx.fillStyle=({campus:mode==='fantasy'?'#d7e8cb':'#eff2e9',sport:'#9ecc9a',square:'#efe2c9',building:mode==='fantasy'?'#edd0a6':'#ced7df',roof:'#c8bdcf',water_tower:'#97cddd'})[k];ctx.fill();ctx.strokeStyle=k==='campus'?'#72a985':k==='building'?'#b79076':'#98a997';ctx.lineWidth=k==='campus'?2:1;ctx.stroke()}
 else{let b=clamp(2**(z-17),.5,5)*(k==='road_major'?10:k==='road'?5:2);ctx.strokeStyle='#b2b6a8';ctx.lineWidth=b+1.7;ctx.stroke();ctx.lineWidth=b;ctx.strokeStyle=k==='road_major'?'#ffdc96':'#fffdf3';ctx.stroke()}
 }
}
function visible(){return groups.filter(s=>{const [x,y]=at(s);return layers.stairs&&(!filter||filter.has(s.key))&&x>=0&&y>=0&&x<w&&y<h})}
let visits=new Map();
function paint(){
 ctx.fillStyle=mode==='fantasy'?'#b4d4b4':'#e3e9de';ctx.fillRect(0,0,w,h);ground();
 pins=[];for(let s of visible()){let [x,y]=at(s),p=pins.find(p=>Math.hypot(p.x-x,p.y-y)<33);
 if(p){p.a.push(s);if(s.key===focus)Object.assign(p,{x,y})}else pins.push({x,y,a:[s]})}
 if(me){let [x,y]=at(me);ctx.beginPath();ctx.arc(x,y,9,0,7);ctx.fillStyle='#137ce7';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=3;ctx.stroke()}
 for(let {x,y,a} of pins){ctx.save();ctx.translate(x,y);let active=a.some(g=>g.key===focus),count=a.reduce((n,g)=>n+g.items.length,0);
 ctx.fillStyle=active?'#ffcf69':'#31234f';ctx.strokeStyle=active?'#52266a':'white';ctx.lineWidth=2;ctx.shadowColor='#20163455';ctx.shadowBlur=5;
 ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-12,-13);ctx.arc(0,-21,14,2.55,6.88);ctx.closePath();ctx.fill();ctx.stroke();ctx.shadowBlur=0;
 ctx.font=count>1?'bold 14px system-ui':'bold 19px system-ui';ctx.textAlign='center';const s=a[0].items[0],tone={MILD:'#74efaf',MODERATE:'#ffda73',VIGOROUS:'#ff867f'}[s.appCategory];
 ctx.fillStyle=active?'#311848':count>1?'white':tone||'#ff88a5';ctx.fillText(count>1?count:'\u2665',0,-16);
 if(count===1&&visits.has(s.id)){ctx.fillStyle='#115447';ctx.beginPath();ctx.arc(11,-31,8,0,7);ctx.fill();ctx.fillStyle='white';ctx.font='bold 12px system-ui';ctx.fillText('✓',11,-27)}
 ctx.restore()}
}
function zoom(d,x=w/2,y=h/2){let anchor=under(x,y);z=clamp(z+d,15,21);center=anchor;center=under(w-x,h-y);limit();draw()}
let touches=new Map(),distance,moved=false,start;
function point(e){let r=C.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
C.onpointerdown=e=>{C.setPointerCapture(e.pointerId);let p=point(e);touches.set(e.pointerId,p);if(touches.size===1){moved=false;start=p}else moved=true};
C.onpointermove=e=>{if(!touches.has(e.pointerId))return;let [a,b]=touches.get(e.pointerId),[x,y]=point(e);touches.set(e.pointerId,[x,y]);if(touches.size>1){opts.onUserMove();let [p,q]=touches.values(),d=Math.hypot(p[0]-q[0],p[1]-q[1]);if(distance&&d)zoom(Math.log2(d/distance),(p[0]+q[0])/2,(p[1]+q[1])/2);distance=d;return}
 if(Math.hypot(x-start[0],y-start[1])>4)moved=true;if(moved){opts.onUserMove();center=under(w/2+a-x,h/2+b-y);limit();draw()}};
C.onpointercancel=e=>{touches.delete(e.pointerId);moved=true;distance=0};
C.onpointerup=e=>{touches.delete(e.pointerId);distance=0;if(moved)return;let [x,y]=point(e),p=pins.map(p=>({...p,d:Math.hypot(p.x-x,p.y-19-y)})).sort((a,b)=>a.d-b.d)[0];if(p&&p.d<=24)choose(p.a)};
C.onwheel=e=>{e.preventDefault();zoom(clamp(-e.deltaY/260,-1,1),...point(e))};

 const events=new Map(),emit=k=>events.get(k)?.forEach(f=>f());
 const camera=()=>({c:[center.lng,center.lat],z:z-1,b:0,p:0});
 function draw(){
 if(frame)return;
 frame=requestAnimationFrame(()=>{frame=0;paint();emit('move');clearTimeout(timer);timer=setTimeout(()=>opts.onCamera(camera()),160)})
 }
 function resize(){
 const d=Math.min(devicePixelRatio||1,2);w=host.clientWidth;h=host.clientHeight;
 C.width=Math.round(w*d);C.height=Math.round(h*d);ctx.setTransform(d,0,0,d,0,0);draw()
 }
 function fly(p,zoom){center={lng:p.lng,lat:p.lat};z=clamp(zoom,15,21);limit();draw()}
 function choose(a){
 if(a.length>1&&z<21){fly(a[0],z+1.8);return}
 if(a.length>1){
 const box=document.createElement('dialog');box.style.cssText='max-width:85%;max-height:60%;background:#231b40;color:white;border:1px solid #ffd480;border-radius:16px';
 box.textContent='Choose a staircase';
 for(const s of [...a.flatMap(g=>g.items),null]){
 const b=document.createElement('button');b.textContent=s?s.id+' · '+s.name:'Cancel';b.style.cssText='display:block;width:100%;padding:12px;margin-top:6px';
 b.onclick=()=>{box.close();if(s)opts.onSelect({id:s.id})};box.append(b)}
 box.onclose=()=>box.remove();host.append(box);box.showModal();return}
 const g=a[0];opts.onSelect(g.items.length>1?{group:g.key}:{id:g.items[0].id})
 }
 const map={getContainer:()=>host,getSource:()=>({serialize:()=>({data:geo})}),getPitch:()=>0,getBearing:()=>0,getZoom:()=>z-1,
 pinBoxes:()=>pins.map(p=>[p.x-18,p.y-39,p.x+18,p.y+4]),
 project:([lng,lat])=>{const [x,y]=at({lng,lat});return{x,y}},
 easeTo:({center:[lng,lat],zoom})=>fly({lng,lat},zoom+1),
 on(k,f){if(!events.has(k))events.set(k,new Set());events.get(k).add(f)}};
 const observer=new ResizeObserver(resize);observer.observe(host);resize();
 const cam=opts.cam;
 if(cam?.c?.length===2&&Number.isFinite(cam.z))fly({lng:cam.c[0],lat:cam.c[1]},cam.z+1);else fit();
 const group=k=>groups.find(g=>g.key===k);
 return {map,ready:true,resize,zoom,fit,camera,
 only(keys){visits=HWCampusStairs.visits();groups=HWCampus.points();filter=keys?new Set(keys):null;draw()},
 select(k){focus=k;draw()},celebrate(k){focus=k;draw()},
 screenOf(k){const g=group(k);return g&&map.project([g.lng,g.lat])},
 flyToGroup(k){const g=group(k);if(g)fly(g,Math.max(z,19.5))},
 me(f){me=f;draw()},followMe(f){fly(f,Math.max(z,18))},
 near(lng,lat){const [a,b,c,d]=geo.bounds;return lng>=a&&lng<=c&&lat>=b&&lat<=d},
 layers(l){layers=l;draw()},setMode(m){mode=m;draw()},
 destroy(){observer.disconnect();cancelAnimationFrame(frame);clearTimeout(timer);emit('remove');C.remove();credit.remove()}}
}
return{bar,lightweight,stage,buildingResults,below,layerBtn,layers:layState,foundIds:()=>Object.keys(found()),open:id=>openLm(id,false),ready,counts,get current(){return open}}})();
