/* v6 (stairs refactor): casual stair climbing, workouts and heart rate. Not part of the original.
   Logging lives in the Campus Health Observatory (owner's request, 2026-10-20: "users need to log stairs data inside the
   observatory section"): the player picks a staircase on the map (a marker, or the search on the map), and its Details
   show logPanel(): GPS check-in, a climb logged by hand, and the workout with heart rate, for that staircase. There is
   no stairway list to scroll any more. The Stairs section under the Observatory (js/v6-campus-stairs.js) keeps the
   history: today's summary, the heart-rate chart, the Group 14 measured stairways and the Session Chronicle.
   The old Pulse page is retired from the navigation (its route, Heartstone Hall, opens the heart-rate card here) and
   Running moved to the Training Hall (js/v6-exercise.js shows the RUNNING ROAD section; the 'run' route opens it).

   The page shows two halves side by side, switched like Nutrition and Water (js/v6-provisions.js): CASUAL STAIRS and
   WORKOUT & HEART RATE. Below them, the Session Chronicle lists every stair session.
     1. CASUAL STAIRS · GPS check-in first (js/v6-gps.js), then logging a climb by hand, then the measured stairways.
     2. WORKOUT & HEART RATE · Pace & Breathe (the original rhythm guide, also the workout timer), heart rate BEFORE and
        AFTER with a LOG BPM button for each, the heart-rate chart, and SEAL THE WORKOUT. Energy estimates (the
        MET + heart-rate estimate and our project's VO2 method) stay behind a "?" button and are never saved.

   Logged BPM (Heartstone Hall): LOG BEFORE / LOG AFTER saves a 'pulse' entry {v: BPM, m: {when: 'before'|'after',
   st, src: 'manual'|'device'|'camera'}}. A camera pulse (Pulse Wave Lab) also carries m.ppg {beats, secs, q:'good'}. These are the numbers counted for the Hall, the hub tile, quests, badges and the score
   (hrv / hrS / hrLast in js/hw-02-core.js). Sealing a workout links the logs it used (m.sess = the session id), so a
   reading is never counted twice. Old 'pulse' entries (no m.when) stay in the save untouched and are not read.

   One data model. Every session, however it was logged, is a normal 'stair' entry in st.e (value = total steps):
     m = {sid, loc, diff, floor, angle, lat, lng,      the stairway (STAIRS); lat/lng only when the stairway has them
          steps, climbs,                               steps per climb × number of climbs
          kind: 'casual' | 'workout', src: 'gps' | 'manual'  (chk:'gps' kept for older readers)
          pace, dur (min, 0 = not recorded),           workouts: pace chosen, minutes from the timer or typed
          hrB, hrA (BPM | null), hrS: 'manual' | 'device' | 'camera' | 'mixed',  heart rate before / after: typed in, a steady
                                                       average from a Bluetooth heart-rate device (js/v6-hr.js), or a camera
                                                       estimate the user chose to use (js/v6-ppg.js); 'mixed' = any combination
          hrR1 (BPM, optional),                        heart rate 1 minute after stopping, typed in (heart-rate recovery); absent on older entries
          hrLo, hrAv, hrHi (BPM | null),               optional: lowest / average / highest during the climb (recorded
                                                       from the device while the timer runs, or typed in)
          hrPct (number | null),                       peak (highest of hrHi / hrA) as % of 220 − age at save time (rough)
          hrDev: {b, a, c} (only when a device was used): which numbers came from the device; such entries also
                                                       carry src: 'device' and show a pixel watch icon (Bluetooth only)
          hrCam: {b, a, r} (only when the camera was used): which numbers (before, after, 1 minute after) are camera
                                                       estimates; shown with a pixel camera icon. Older entries have neither
          kcal: {v, lo, hi, m} | null}                 calorie estimate at save time (method m, see estimate())
   Older entries are read through session(), which infers kind and src from the fields they have, so nothing is
   rewritten in storage. Sessions do not create pulse entries (only LOG BPM does); old 'pulse' entries stay in the save (and backups)
   untouched but are not read. Heart rate shown anywhere comes from stair sessions and from logged BPM (above).

   Never fabricated: a heart rate is only shown when the user typed it in or chose USE AS BEFORE / AFTER on a reading; the calorie estimate appears only when the
   profile (age, sex, height, weight) has been confirmed by the user and a workout time exists. */
const HWStairs=(()=>{
const isO=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const num=v=>v==null||v===''||!isFinite(+v)?null:+v;
const okHR=v=>{v=num(v);return v!=null&&v>=30&&v<=220?Math.round(v):null};
const hasHR=typeof HWHR!=='undefined',hasPPG=typeof HWPPG!=='undefined';
// 2024 Adult Compendium of Physical Activities: 17133 stair climbing slow pace 4.5, 17131 general 6.8, 17134 fast pace 9.3
const MET={Easy:4.5,Moderate:6.8,Vigorous:9.3};
const PN=()=>PACES.map(p=>p[1]);
const DK='hw_wk_draft'; // the workout being prepared: this tab only (sessionStorage), cleared on save

/* ---------- the unified session ---------- */
/** Any stair entry, old or new → one shape. */
function session(e){const m=isO(e&&e.m)?e.m:{},dur=num(m.dur)>0?+m.dur:0,hrB=okHR(m.hrB),hrA=okHR(m.hrA);
  const kind=m.kind==='workout'||m.kind==='casual'?m.kind:(hrB||hrA||dur?'workout':'casual');
  return{id:e.id,d:e.d,t:e.t,kind,src:m.src==='gps'||m.chk==='gps'?'gps':'manual',sid:m.sid||null,loc:m.loc||'Stairway',diff:m.diff||null,
    floor:m.floor||'',angle:num(m.angle),lat:num(m.lat),lng:num(m.lng),steps:+m.steps||0,climbs:+m.climbs||0,total:+e.v||0,dur,
    pace:PN().includes(m.pace)?m.pace:null,hrB,hrA,hrR1:okHR(m.hrR1),kcal:isO(m.kcal)&&+m.kcal.v>0?m.kcal:null,
    hrLo:okHR(m.hrLo),hrAv:okHR(m.hrAv),hrHi:okHR(m.hrHi),hrPct:num(m.hrPct),dev:isO(m.hrDev)?m.hrDev:m.src==='device'?{b:1,a:1}:null,cam:isO(m.hrCam)?m.hrCam:null}}
const all=()=>LC('stair').map(session);
/** The record for a new session: the stairway, the counts, and only the fields that were really given. */
function record(q,o){return{sid:q.id,loc:q.name,diff:q.cat,floor:q.floor,angle:q.angle,lat:q.lat,lng:q.lng,steps:o.steps,climbs:o.climbs,
  kind:o.kind,src:o.src,chk:o.src==='gps'?'gps':undefined,pace:o.pace||null,dur:o.dur||0,hrB:o.hrB||null,hrA:o.hrA||null,
  hrS:o.hrS||(o.hrB||o.hrA?'manual':undefined),hrR1:o.hrR1||undefined,kcal:o.kcal||null,
  hrLo:o.hrLo||undefined,hrAv:o.hrAv||undefined,hrHi:o.hrHi||undefined,hrPct:o.hrPct||undefined,hrDev:o.hrDev||undefined,hrCam:o.hrCam||undefined}}

/* ---------- profile + calorie estimate ---------- */
/** The user's confirmed body data, or null. Confirmed = sealed in onboarding or saved on this page; app defaults never count. */
function profile(){const p=st.p||{},ok=!!(st.s.onb||p.cfm),a=+p.age,w=+p.w,h=+p.h;
  return ok&&a>=10&&a<=100&&w>=20&&w<=300&&h>=100&&h<=230&&(p.sex==='m'||p.sex==='f')?{age:a,w,h,sex:p.sex}:null}
/** Estimated kcal for a stair workout.
    A: MET (stair climbing at the chosen pace) × the user's resting energy per minute (Mifflin-St Jeor BMR ÷ 1440) × minutes.
    B (only with an after-workout heart rate of 90–180 BPM): Keytel et al. 2005, J Sports Sci 23:289, kJ/min from heart
    rate, weight, age and sex, ÷ 4.184. The estimate is the mean of the methods used; lo–hi is their spread.
    → {v, lo, hi, m:'met'|'met+hr', minor} or {need:'profile'|'duration'|'pace'}. */
function estimate(o,P){P=P===undefined?profile():P;if(!P)return{need:'profile'};if(!(+o.dur>0))return{need:'duration'};const met=MET[o.pace];if(!met)return{need:'pace'};
  const bmr=10*P.w+6.25*P.h-5*P.age+(P.sex==='m'?5:-161),a=met*bmr/1440*o.dur,hr=okHR(o.hrA);let b=null;
  if(hr&&hr>=90&&hr<=180){const kj=P.sex==='m'?-55.0969+.6309*hr+.1988*P.w+.2017*P.age:-20.4022+.4472*hr-.1263*P.w+.074*P.age;if(kj>0)b=kj/4.184*o.dur}
  const v=b==null?[a]:[a,b];return{v:Math.round(avg(v)),lo:Math.round(Math.min(...v)),hi:Math.round(Math.max(...v)),m:b==null?'met':'met+hr',minor:P.age<18}}

/** Our project's method (Group 14 report), shown beside the MET + Keytel estimate and never saved or scored.
    VO2 (mL/kg/min) = 15.3 × pulse after ÷ pulse at rest (Uth et al., 2004, a VO2max-style estimate); VO2 (L/min) = VO2 × kg ÷ 1000;
    energy (kJ) = VO2 (L/min) × minutes × 20.1 kJ/L O2 (mixed diet, RER ≈ 0.8); kcal = kJ ÷ 4.184.
    → {ml, lmin, dur, kj, kcal} (kj/kcal null without a duration) or null when a heart rate or the profile weight is missing. */
const UTH=15.3,KJ_PER_L=20.1,KJ_PER_KCAL=4.184;
function projectVO2(o,P){P=P===undefined?profile():P;const b=okHR(o.hrB),a=okHR(o.hrA);if(!P||!b||!a)return null;
  const ml=UTH*a/b,lmin=ml*P.w/1000,dur=+o.dur>0?+o.dur:0,kj=dur?lmin*dur*KJ_PER_L:null;return{ml,lmin,dur,kj,kcal:kj==null?null:kj/KJ_PER_KCAL,valid:a>=b}}
/** The pulse as a periodic motion (SHM): f = BPM ÷ 60 (Hz), T = 1 ÷ f (s), ω = 2πf (rad/s). */
function pulseSHM(bpm){bpm=okHR(bpm);if(!bpm)return null;const f=bpm/60;return{f,T:1/f,w:2*Math.PI*f}}
const shmTxt=m=>m.f.toFixed(2)+' Hz · T '+m.T.toFixed(2)+' s · ω '+m.w.toFixed(2)+' rad/s';
const vo2Txt=v=>'VO₂ ≈ '+v.ml.toFixed(1)+' mL/kg/min ('+v.lmin.toFixed(2)+' L/min)';
const kjTxt=v=>v.kj==null?'':Math.round(v.kj)+' kJ ('+Math.round(v.kcal)+' kcal) in '+v.dur+' min';
// the three stairways measured for the Group 14 report (tan θ = rise ÷ run); θ as written in the report and stored in STAIRS
const STUDY=[{k:'A',n:'Generator stairs',id:'ST20',rise:.169,run:.311,hyp:.354,th:28.52,rank:'Vigorous'},
  {k:'C',n:'Block Aisyah stairs',id:'ST19',rise:.157,run:.305,hyp:.343,th:27.23,rank:'Moderate'},
  {k:'B',n:'Block Kenanga stairs',id:'ST14',rise:.149,run:.300,hyp:.335,th:26.43,rank:'Mild'}];

/* ---------- page state (memory; the workout draft also survives a refresh of this tab) ---------- */
let sharedStop=null;
let pick=null; // id of the stairway the user chose (or checked in at); nothing is pre-selected
let half='casual'; // which half of the page is shown: 'casual' | 'workout'
const C={steps:'',climbs:'',d:'',t:'',r:null};
// lgB/lgA: id of the BPM log entry made from the field (linked to the session when it is sealed); prof: the profile form is open
// hrBd/hrAd: that number came from the device; hrBc/hrAc/hrR1c: from the camera ({n: beats, s: seconds} or 0); cLo/cAv/cHi: climb heart rate (cSet: typed in, cDev: recorded, cl: running tally)
const W0=()=>({lgB:'',lgA:'',prof:0,hrB:'',hrA:'',hrR1:'',steps:'',climbs:'',r:null,dur:'',durSet:0,ms:0,since:null,hrBd:0,hrAd:0,hrBc:0,hrAc:0,hrR1c:0,cLo:'',cAv:'',cHi:'',cSet:0,cDev:0,cl:null});
let W=(()=>{try{const o=JSON.parse(sessionStorage.getItem(DK)||'null');return isO(o)?Object.assign(W0(),o,{since:null}):W0()}catch(e){return W0()}})();
const keepW=()=>{try{sessionStorage.setItem(DK,JSON.stringify(W))}catch(e){}};
const stair=()=>sharedStop?.id===pick?sharedStop:STAIRS.find(s=>s.id===pick)||null;
const secsW=()=>(W.ms+(W.since?Date.now()-W.since:0))/1000;
const mins=s=>Math.round(s/30)/2; // whole half-minutes
const two=n=>(n<10?'0':'')+n,clock=s=>{s=Math.floor(s);return Math.floor(s/60)+':'+two(s%60)};
const durW=()=>W.durSet?num(W.dur):(secsW()>=30?mins(secsW()):null);
const ico=(n,s)=>HWPixel.icon(n,s||1);
const btn=(a,t,cls,x)=>'<button class="'+(cls||'')+'" data-a="'+a+'"'+(x||'')+'>'+t+'</button>';
// the STAIR SENSE button beside a "Steps per climb" field: counts the steps with the phone and fills the field (js/v6-gravity.js)
const ssBtn=k=>typeof HWGravity==='undefined'?'':'<button type="button" class="g sm gvbtn" data-a="gvgo" data-k="'+k+'" aria-label="Stair Sense: count the steps with your phone and fill in Steps per climb">'+ico('wizard')+' STAIR SENSE</button>';
const CATN={MILD:'Mild',MODERATE:'Moderate',VIGOROUS:'Vigorous'};
// intensity band from a stairway's stored angle θ (degrees): mild < 26°, moderate 26–31.2°, vigorous > 31.2°
const BAND_RANGE={MILD:'< 26°',MODERATE:'26–31.2°',VIGOROUS:'> 31.2°'};
const bandOf=a=>a<26?'MILD':a<=31.2?'MODERATE':'VIGOROUS';
const deg=a=>(+a).toFixed(2)+'°';
const GOAL=100; // steps a day: this app's default personal goal, not a health measurement or guideline

/* ---------- pieces ---------- */
function hud(){const d=today(),R=rng(7),L=all(),wk=L.filter(s=>R.includes(s.d)),n=sp(d),last=hrLast();
  const t=(ic,v,u,l)=>'<div class="ststat"><span class="stsv">'+ico(ic)+'<b>'+v+'</b> <small>'+u+'</small></span><span class="stsl">'+l+'</span></div>';
  return '<div class="ststats" role="group" aria-label="Stair activity summary">'
    +t('stairs',n,'steps','Today')+t('quest',wk.length,'sessions','Last 7 days')+t('energy',wk.filter(s=>s.kind==='workout').length,'workouts','Last 7 days')
    +t('heart',last?(last.b||'–')+' → '+(last.a||'–'):'–','BPM','Last counted: before → after')+recAvg(wk)+'</div>'
    +'<div class="stgoal"><small>Personal goal: '+Math.min(n,GOAL)+' of '+GOAL+' steps today. Source: default set by this app. It is not a health measurement or a recommendation.</small>'+bar(n/GOAL*100,'var(--grn)')+'</div>'}
// the two halves, side by side like Nutrition and Water (js/v6-provisions.js): each card is the switch to its half
function tabs(){const d=today(),R=rng(7),L=all().filter(s=>R.includes(s.d)),n=sp(d),h=hrLast(),c=L.filter(s=>s.kind==='casual').length,w=L.filter(s=>s.kind==='workout').length;
  const b=(v,ic,name,val,br,line)=>'<button type="button" class="nst'+(half===v?' on':'')+'" id="stt-'+v+'" data-a="sthalf" data-v="'+v+'"'+(half===v?' aria-current="page"':'')+'><span class="nstl">'+ico(ic)+name+'</span><span class="nstv">'+val+'</span>'+br+'<small>'+line+'</small></button>';
  return '<div class="nstabs sttabs" role="group" aria-label="Stair sections">'
    +b('casual','stairs','Casual stairs','<b>'+n+'</b> / '+GOAL+' steps today',bar(Math.min(100,n/GOAL*100),'var(--grn)'),c+(c===1?' casual climb':' casual climbs')+' in 7 days')
    +b('workout','energy','Workout & heart',h?'<b>'+(h.b||'–')+' → '+(h.a||'–')+'</b> BPM':'<b>–</b> BPM','',w+(w===1?' workout':' workouts')+' in 7 days')+'</div>'}
/** Average heart-rate recovery (after − 1 minute after) of the given sessions; needs at least 2 with both numbers, else null. Not scored, no XP. */
function recAvg(L){const D=L.filter(s=>s.kind==='workout'&&s.hrA&&s.hrR1).map(s=>s.hrA-s.hrR1);if(D.length<2)return'';const n=Math.round(D.reduce((a,b)=>a+b,0)/D.length);
  return'<div class="ststat" id="st-recavg"><span class="stsv">'+ico('heart')+(n>0?'<b>'+n+'</b> <small>BPM drop</small>':'<b>No drop</b>')+'</span><span class="stsl">Average recovery, last 7 days</span></div>'}

/** The staircase these forms log for: the one picked on the Observatory map (no list to scroll). */
function picker(){const q=stair();
  if(q?.shared)return '<p class="stloc"><b>'+esc(q.name)+'</b> · Community staircase · '+(q.angle==null?'Angle unavailable':deg(q.angle)+' (community-reported) · '+CATN[bandOf(q.angle)])+'.</p>';
  return '<p class="stloc">'+ico('map')+' '+(q?'<b>'+esc(q.name)+'</b> · '+CATN[bandOf(q.angle)]+' · θ '+deg(q.angle)+' (real) · '+(hasXY(q)?q.lat.toFixed(5)+', '+q.lng.toFixed(5):'no map coordinates')
    :'<span class="mut">No staircase picked yet. Tap one on the map, or search for it on the map, or check in by GPS.</span>')+'</p>'
    +'<p class="stnote mut">'+STAIRS.length+' stairways at Kolej MARA Kulim: '+CATS.map(c=>CATN[c[1]]+' '+stairsOf(c[1]).length).join(' + ')+'. Bands by angle: '+CATS.map(c=>CATN[c[1]]+' '+BAND_RANGE[c[1]]).join(', ')+'. θ = tan⁻¹(rise ÷ run), from the stairway\'s stored data.</p>'}
function study(){
  const row=r=>{const q=STAIRS.find(x=>x.id===r.id);return '<tr><td>'+r.k+' · '+esc(r.n)+' <small class="mut">('+r.id+')</small></td><td>'+r.rise.toFixed(3)+'</td><td>'+r.run.toFixed(3)+'</td><td>'+r.hyp.toFixed(3)+'</td><td>'+r.th.toFixed(2)+'</td><td>'+r.rank+'</td><td>'+CATN[bandOf(q?q.angle:r.th)]+'</td></tr>'};
  return '<div class="card stcard" id="ststudy"><details><summary><b>'+ico('chart')+' OUR MEASURED STAIRWAYS (GROUP 14 STUDY)</b></summary>'
    +'<div class="tscroll"><table class="tbl sttab"><thead><tr><th>Stairway</th><th>rise<br>(m)</th><th>run<br>(m)</th><th>hypotenuse<br>(m)</th><th>θ<br>(°)</th><th>report<br>rank</th><th>app<br>band</th></tr></thead><tbody>'+STUDY.map(row).join('')+'</tbody></table></div>'
    +'<small class="mut">Measured with tan θ = rise ÷ run. The report ranks these three stairs against each other. The app uses fixed bands for all '+STAIRS.length+' campus stairways (mild &lt; 26°, moderate 26–31.2°, vigorous &gt; 31.2°), so all three are moderate here.</small></details></div>'}
/* ---------- steps per climb as ranges, number of climbs as quick numbers ----------
   Tap a range (its midpoint becomes the default, which can be changed in the number box) and a climb count, then save.
   Custom opens the number box for an exact count. The saved record is unchanged: steps (1–1000) and climbs (1–500). */
const RNG=[[1,5],[6,10],[11,15],[16,20],[21,25],[26,30],[31,40],[41,50],[51,100]],CLIMBS=[1,2,3,4,5,6,8,10];
const mid=r=>Math.round((r[0]+r[1])/2); // 6–10 → 8; a .5 midpoint rounds up (31–40 → 36)
const inRng=v=>RNG.findIndex(r=>v>=r[0]&&v<=r[1]);
const CK={c:{s:'ss',c:'sc',i:'stc',t:'tot'},w:{s:'wk-s',c:'wk-c',i:'stw',t:'wk-tot'}};
const cobj=k=>k==='w'?W:C;
const showBox=(o)=>o.r==='c'||(o.r==null&&o.steps!=='')||(typeof o.r==='number');
const totTxt=(s,c)=>s>0&&c>0?s+' steps × '+c+' climbs = <b>'+s*c+' steps</b>':'<span class="mut">Pick steps per climb and number of climbs to see the total.</span>';
/* Fixed steps (owner's request, 2026-10-24): each STAIRS record lists its steps per flight (survey, data/stair-survey.json), so a climb
   needs no step range. One climb is the whole staircase; on a staircase of more than 2 flights the user also picks how many levels
   (flights) the climb covered. The record saved is unchanged: steps (the fixed count) × climbs. Without a stair picked there is no count yet. */
const fixOf=()=>{const q=stair();return q&&Array.isArray(q.steps)&&q.steps.length?q:null};
const sumTo=(q,n)=>q.steps.slice(0,n).reduce((a,b)=>a+b,0);
function applyFix(k,q){const o=cobj(k);if(o.lvFor!==q.id||!(o.lv>=1&&o.lv<=q.steps.length)){o.lv=q.steps.length;o.lvFor=q.id}o.steps=String(sumTo(q,o.lv));return o}
const fixTxt=(q,lv)=>{const n=q.steps.length,t=sumTo(q,lv);return '<b>'+t+' steps</b> per climb'+(n>1?(lv===n?' ('+n+' flights':' ('+lv+' of '+n+' flights')+(q.steps.every(x=>x===q.steps[0])?' of '+q.steps[0]:'')+')':'')};
function counterFixed(k,q){const m=CK[k],o=q?applyFix(k,q):cobj(k),cv=+o.climbs||0,sv=q?+o.steps:0;if(!q){o.steps='';o.lvFor=null}
  const chip=(a,t,on,x)=>'<button type="button" class="chip stchip'+(on?' on':'')+'" data-a="'+a+'" data-k="'+k+'"'+x+' aria-pressed="'+(on?'true':'false')+'">'+t+'</button>';
  return '<div class="stcnt" id="stcnt-'+k+'"><p class="stfix" id="stfix-'+k+'">'+(q?'Steps per climb: '+fixTxt(q,o.lv)+' <small class="mut">(fixed for this staircase)</small>':'<span class="mut">Pick a staircase: its number of steps is filled in for you.</span>')+'</p>'
    +(q&&q.steps.length>2?'<b class="stlab" id="stl-'+k+'v">Levels (flights) climbed in one climb</b><div class="stchips" role="group" aria-labelledby="stl-'+k+'v">'+q.steps.map((_,i)=>chip('stlv',String(i+1),o.lv===i+1,' data-n="'+(i+1)+'"')).join('')+'</div>':'')
    +'<input type="hidden" id="'+m.s+'" data-in="'+m.i+'" value="'+esc(o.steps)+'">'
    +'<b class="stlab" id="stl-'+k+'c">Number of climbs</b>'
    +'<div class="stchips" role="group" aria-labelledby="stl-'+k+'c">'+CLIMBS.map(n=>chip('stcl',String(n),cv===n,' data-n="'+n+'"')).join('')+'</div>'
    +'<label>Or type the number of climbs<input id="'+m.c+'" data-in="'+m.i+'" type="number" min="1" max="500" inputmode="numeric" value="'+esc(o.climbs)+'"></label>'
    +'<p class="stot" id="'+m.t+'" role="status">'+totTxt(sv,cv)+'</p></div>'}
acts.stlv=d=>{const k=d.k==='w'?'w':'c',q=fixOf();if(!q)return;const o=cobj(k),n=+d.n;if(!(n>=1&&n<=q.steps.length))return;o.lv=n;o.lvFor=q.id;o.steps=String(sumTo(q,n));
  const h=$id(CK[k].s);if(h)h.value=o.steps;const f=$id('stfix-'+k);if(f)f.innerHTML='Steps per climb: '+fixTxt(q,n)+' <small class="mut">(fixed for this staircase)</small>';
  document.querySelectorAll('#stcnt-'+k+' [data-a="stlv"]').forEach(b=>{const on=+b.dataset.n===n;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false')});
  k==='w'?INP.stw(h):INP.stc();syncCnt(k)};
function counter(k){const q=fixOf();if(q||!stair())return counterFixed(k,q);
  if(stair().shared){
    const m=CK[k],o=cobj(k);
    if(o.sharedFor!==pick){o.sharedFor=pick;o.steps=String(stair().steps??'');o.climbs='';o.r='c'}
    return '<div class="stcnt" id="stcnt-'+k+'"><label>Steps per climb<input id="'+m.s+'" data-in="'+m.i+'" type="number" min="1" max="1000" value="'+esc(o.steps)+'"></label>'
      +'<label>Number of climbs<input id="'+m.c+'" data-in="'+m.i+'" type="number" min="1" max="500" value="'+esc(o.climbs)+'"></label>'
      +'<p id="'+m.t+'" role="status">'+totTxt(+o.steps,+o.climbs)+'</p></div>';
  }
  const m=CK[k],o=cobj(k),sv=+o.steps||0,cv=+o.climbs||0,v=o.steps!==''?+o.steps:null,ri=o.r==='c'?-1:v!=null?inRng(v):-1;
  const chip=(a,t,on,x)=>'<button type="button" class="chip stchip'+(on?' on':'')+'" data-a="'+a+'" data-k="'+k+'"'+x+' aria-pressed="'+(on?'true':'false')+'">'+t+'</button>';
  return '<div class="stcnt" id="stcnt-'+k+'"><div class="stlabr"><b class="stlab" id="stl-'+k+'s">Steps per climb</b>'+ssBtn(k)+'</div><small class="mut">Count the steps from the bottom to the top of one climb. Pick the range that fits.</small>'
    +'<div class="stchips" role="group" aria-labelledby="stl-'+k+'s">'+RNG.map((r,i)=>chip('strng',r[0]+'–'+r[1],i===ri,' data-r="'+i+'"')).join('')+chip('strng','Custom',o.r==='c'||(v!=null&&ri<0),' data-r="c"')+'</div>'
    +'<label class="stbox" id="'+m.s+'-w"'+(showBox(o)?'':' hidden')+'>Steps per climb <small class="mut">(change it if you counted exactly)</small><input id="'+m.s+'" data-in="'+m.i+'" type="number" min="1" max="1000" inputmode="numeric" value="'+esc(o.steps)+'"></label>'
    +'<b class="stlab" id="stl-'+k+'c">Number of climbs</b>'
    +'<div class="stchips" role="group" aria-labelledby="stl-'+k+'c">'+CLIMBS.map(n=>chip('stcl',String(n),cv===n,' data-n="'+n+'"')).join('')+'</div>'
    +'<label>Or type the number of climbs<input id="'+m.c+'" data-in="'+m.i+'" type="number" min="1" max="500" inputmode="numeric" value="'+esc(o.climbs)+'"></label>'
    +'<p class="stot" id="'+m.t+'" role="status">'+totTxt(sv,cv)+'</p></div>'}
// in-place refresh after a tap or a typed number: keeps every other field on the page as it is
function syncCnt(k){const m=CK[k],o=cobj(k),root=$id('stcnt-'+k);if(!root)return;const sv=+o.steps||0,cv=+o.climbs||0,v=o.steps!==''?+o.steps:null,ri=o.r==='c'?-1:v!=null?inRng(v):-1;
  root.querySelectorAll('[data-a="strng"]').forEach(b=>{const on=b.dataset.r==='c'?(o.r==='c'||(v!=null&&ri<0)):+b.dataset.r===ri;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false')});
  root.querySelectorAll('[data-a="stcl"]').forEach(b=>{const on=+b.dataset.n===cv;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false')});
  const bx=$id(m.s+'-w');if(bx)bx.hidden=!showBox(o);[m.s,m.c].forEach(i=>{const e=$id('hwe-'+i);if(e)e.hidden=($id(i)||{}).value!==''});const t=$id(m.t);if(t)t.innerHTML=totTxt(sv,cv)}
acts.strng=d=>{const k=d.k==='w'?'w':'c',m=CK[k],o=cobj(k),inp=$id(m.s);if(!inp)return;
  if(d.r==='c'){o.r='c';const w=$id(m.s+'-w');if(w)w.hidden=false;syncCnt(k);inp.focus();return}
  const r=RNG[+d.r];if(!r)return;o.r=+d.r;o.steps=String(mid(r));inp.value=o.steps;k==='w'?INP.stw(inp):INP.stc();syncCnt(k)};
acts.stcl=d=>{const k=d.k==='w'?'w':'c',m=CK[k],o=cobj(k),inp=$id(m.c);if(!inp)return;o.climbs=String(+d.n);inp.value=o.climbs;k==='w'?INP.stw(inp):INP.stc();syncCnt(k)};
function casual(){
  return '<div class="card stcard" id="stman"><h3>'+ico('scroll')+' OR LOG A CLIMB BY HAND</h3><div class="sqlist" tabindex="-1">'+picker()+'</div>'
    +counter('c')
    +HWWhen.html({id:'stair',cats:['stair']})
    +btn('savestair','SAVE CLIMB','stsave')+'</div>'}

// the camera button beside a BPM field: opens CAMERA PULSE (js/v6-ppg.js) with this field as the target
const camBtn=(k,t)=>hasPPG&&HWPPG.supported()?btn('ppgopen',ico('camera')+' '+t,'g stcam',' data-k="'+k+'" aria-label="'+(k==='r'?'Measure 1 minute after with the camera':'Measure '+(k==='b'?'before':'after')+' with the camera and log it')+'"'):'';
// heart-rate trace for one moment of the workout
function trace(k,v){const B=k==='b',L=B?'BEFORE WORKOUT':'AFTER WORKOUT';
  return '<div class="sthr '+(B?'b':'a')+'"><div class="sthrh">'+ico('heart')+'<b>'+L+'</b></div>'
    +'<canvas class="sttr" id="st-tr-'+k+'" data-bpm="'+(v||'')+'" data-k="'+k+'" role="img" aria-label="'+L+' heart rate: '+(v?v+' BPM, '+srcAria(k):'not entered')+'"></canvas>'
    +'<div class="stpm"><small id="st-pm-'+k+'">'+pmTxt(v)+'</small>'+pmHelp()+'</div>'
    +'<label>'+(B?'Before you start':'Right after you stop')+' (BPM)<input id="wk-'+k+'" data-in="stw" type="number" min="30" max="220" inputmode="numeric" value="'+esc(B?W.hrB:W.hrA)+'"></label>'
    +'<div class="stlogr">'+btn('hrlog','LOG '+(B?'BEFORE':'AFTER')+' BPM','stlogb',' data-k="'+k+'"')+camBtn(k,'CAMERA')+'</div>'
    +'<small class="mut" id="st-hs-'+k+'">'+hsTxt(k,v)+'</small>'+(B?'<small class="strest" id="st-rest" role="status">'+restTxt(v)+'</small>':'<label>1 minute after you stop (BPM) <small class="mut">(optional)</small><input id="wk-r" data-in="stw" type="number" min="30" max="220" inputmode="numeric" value="'+esc(W.hrR1)+'"></label>'+camBtn('r','MEASURE WITH CAMERA')+'<small class="mut">Rest quietly, count your pulse again one minute later. Your heart should slow down after you stop.</small><small class="mut" id="st-hs-r">'+hsR()+'</small>'+(typeof HWRecover!=='undefined'?HWRecover.mount():''))+'</div>'}
const pmTxt=v=>{const m=pulseSHM(v);return m?esc(shmTxt(m)):'<span class="mut">Enter a heart rate to see f, T and ω.</span>'};
const pmHelp=()=>{HWHelp.reg('pulseshm','Pulse as a periodic motion','<p>We treat the pulse as an approximately periodic motion, like simple harmonic motion. Each beat repeats after one period.</p><p><b>f</b> (Hz) = BPM ÷ 60 · <b>T</b> (s) = 1 ÷ f · <b>ω</b> (rad/s) = 2πf.</p><p>A faster pulse means a higher frequency and a shorter period. The trace spaces its beats by RR = 60 ÷ BPM, which is the same as T, so the drawing matches the number.</p><p class="mut">A real pulse is not perfectly regular, so these are approximate values for learning, not a medical measurement.</p>');return HWHelp.btn('pulseshm')};
const devK=k=>!!(k==='b'?W.hrBd:W.hrAd),camK=k=>(k==='b'?W.hrBc:k==='a'?W.hrAc:W.hrR1c)||null;
const camTxt=c=>ico('camera',{label:'From your camera'})+' Camera estimate from your fingertip ('+c.n+' beats).';
const srcAria=k=>camK(k)?'from the camera estimate':'typed in by you';
const hsR=()=>camK('r')&&okHR(W.hrR1)?camTxt(camK('r')):'';
const hsTxt=(k,v)=>v?(devK(k)?ico('watch',{label:'From your watch'})+' Steady average from your heart-rate device.':camK(k)?camTxt(camK(k)):'Counted and typed in by you.'):'Not entered. Count beats for 15 s at wrist or neck and multiply by 4.';
// the before-workout number is taken at rest: outside 50–100 BPM gets a plain, non-diagnostic note
const restTxt=v=>v&&(v<50||v>100)?ico('warning')+' Outside the usual resting range; see a doctor if you feel unwell or it persists.':'';
const ageOf=()=>{const p=st.p||{},a=+p.age;return(st.s.onb||p.cfm)&&a>=10&&a<=100?Math.round(a):null};
/** Peak heart rate (highest of climb max and after) as % of 220 − age, or null. A rough estimate only. */
function peak(hi,a,age){const pk=Math.max(okHR(hi)||0,okHR(a)||0);age=age===undefined?ageOf():age;return pk&&age?{pk,max:220-age,pct:Math.round(pk/(220-age)*100)}:pk?{pk}:null}
function peakTxt(){const p=peak(W.cHi,W.hrA),rs=typeof HWEffort!=='undefined'?HWEffort.responseHtml(p&&p.pk,W.hrB,W.cDev,W.hrBd):'';if(!p)return'<span class="mut">Add the highest heart rate during the climb (or the after-workout number) to compare it with an estimated maximum.</span>'+rs;
  if(!p.max)return'Peak <b>'+p.pk+'</b> BPM. <span class="mut">Add your age in the profile below to compare it with an estimated maximum.</span>'+rs;
  return'Peak <b>'+p.pk+'</b> BPM ≈ <b>'+p.pct+'%</b> of 220 − age ('+p.max+' BPM). <span class="mut">A rough estimate: 220 − age is a common rule that was never checked in a large study.</span> '+HWCalcX.peak(p,!!W.cDev)+(typeof HWEffort!=='undefined'?HWEffort.html(p.pk,ageOf(),!!W.cDev):'')+rs}
const cNote=()=>W.cDev&&W.cl?ico('watch',{label:'From your watch'})+' Recorded by your heart-rate device while the timer ran ('+W.cl.n+' readings).':W.cSet?'Typed in by you.':'Optional. Type them in, or connect a device: it records them while the workout timer runs.';
function climbHR(){const f=(id,l,v)=>'<label>'+l+'<input id="'+id+'" data-in="stw" type="number" min="30" max="220" inputmode="numeric" value="'+esc(v)+'"></label>';
  return '<div class="stclimb" id="st-climb"><b>'+ico('heart')+' DURING THE CLIMB <span class="pxtag">OPTIONAL</span></b>'
    +'<div class="row">'+f('wk-lo','Lowest (BPM)',W.cLo)+f('wk-av','Average',W.cAv)+f('wk-hi','Highest',W.cHi)+'</div>'
    +'<small class="mut" id="st-cn">'+cNote()+'</small><p id="st-peak">'+peakTxt()+'</p></div>'}
function delta(){const b=okHR(W.hrB),a=okHR(W.hrA);return b&&a?'Your heart rate went from <b>'+b+'</b> to <b>'+a+'</b> BPM ('+(a-b>=0?'+':'')+(a-b)+').':'Enter both numbers to compare before and after.'}
/** Today's counted heart rate: logged BPM plus sealed workouts (the average when there are several). */
function counted(){const d=today(),b=rest(d),a=hr(d);
  return '<p class="stcount" role="status"><b>COUNTED TODAY</b> '+(b||a?'Before: <b>'+(b||'–')+'</b> BPM · After: <b>'+(a||'–')+'</b> BPM'+(b&&a?' · change <b>'+(a-b>=0?'+':'')+(a-b)+'</b>':'')
    +'<br><small class="mut">From the BPM you logged and your saved workouts (an average if there is more than one).</small>':'<span class="mut">Nothing counted yet today. Type a number and press LOG.</span>')+'</p>'}
/** Today's logged BPM, newest first, with the same edit and delete buttons as the rest of the log. */
function logged(){const L=A('pulse',today()).filter(e=>e.m&&(e.m.when==='before'||e.m.when==='after')).sort((x,y)=>x.t<y.t?1:-1);
  return '<div class="stlogs" id="st-logs"><b class="stlab">LOGGED TODAY</b>'+(L.length?L.map(e=>'<div class="stlg"><span class="pxtag">'+(e.m.when==='before'?'BEFORE':'AFTER')+'</span> <b>'+esc(e.v)+'</b> BPM'
    +(e.m.src==='device'?' '+ico('watch',{label:'from your watch'}):e.m.src==='camera'?' '+ico('camera',{label:'camera estimate'}):'')+' <small class="mut">'+esc(e.t)+(e.m.sess?' · in a saved workout':'')+'</small>'
    +'<span class="stsa2"><button class="sm g" aria-label="Edit" data-a="edit" data-id="'+esc(e.id)+'">✏️</button><button class="sm g" aria-label="Delete" data-a="del" data-id="'+esc(e.id)+'">🗑️</button></span></div>').join(''):'<small class="mut">Nothing logged yet today.</small>')+'</div>'}

/** Heart-rate recovery: pulse right after stopping minus the pulse one minute later. Plain numbers, no good/bad label, not a diagnosis. */
function recTxt(){const a=okHR(W.hrA),r=okHR(W.hrR1);if(!a||!r)return'';const n=a-r;
  return(n>0?'Your heart rate fell by <b>'+n+'</b> BPM in one minute (from '+a+' to '+r+').':'Your heart rate did not fall in this minute. Rest a little longer and count again.')
    +HWHelp.btn('strec','How the 1-minute drop is worked out','<p>Drop = pulse just after − pulse 1 minute later = '+a+' − '+r+' = '+n+' BPM.</p><p>A guide only. It varies with fitness, caffeine, sleep and how hard you climbed.</p>',{ev:'recovery'})
    +'<br><small class="mut">If you feel dizzy, have chest pain or feel unwell, stop and see a health professional.</small>'}
function profForm(){return '<div class="stkc need" id="st-prof"><b>'+ico('warning')+' YOUR PROFILE FOR THE ESTIMATE</b><p class="mut">Age, sex, height and weight are needed. HealthWiz never guesses them.</p>'
    +'<div class="row"><label>Age<input id="pf-a" type="number" min="10" max="100" inputmode="numeric" value="'+(st.p.cfm||st.s.onb?esc(st.p.age):'')+'"></label><label>Sex<select id="pf-s"><option value="">choose</option><option value="m"'+((st.p.cfm||st.s.onb)&&st.p.sex==='m'?' selected':'')+'>Male</option><option value="f"'+((st.p.cfm||st.s.onb)&&st.p.sex==='f'?' selected':'')+'>Female</option></select></label></div>'
    +'<div class="row"><label>Height (cm)<input id="pf-h" type="number" min="100" max="230" inputmode="decimal" value="'+(st.p.cfm||st.s.onb?esc(st.p.h):'')+'"></label><label>Weight (kg)<input id="pf-w" type="number" min="20" max="300" inputmode="decimal" value="'+(st.p.cfm||st.s.onb?esc(st.p.w):'')+'"></label></div>'
    +btn('stprof','SAVE PROFILE','sm')+'</div>'}
function kcalBox(){const P=profile(),e=estimate({pace:PACES[S.pb.pace][1],dur:durW(),hrA:W.hrA},P);
  if(e.need==='profile')return '<div class="stkc need"><b>'+ico('warning')+' CALORIE ESTIMATE NEEDS YOUR PROFILE</b><p class="mut">Age, sex, height and weight are needed. HealthWiz never guesses them.</p>'+btn('stprofopen','ADD PROFILE','sm')+'</div>';
  if(e.need==='duration')return '<div class="stkc need"><b>'+ico('energy')+' CALORIE ESTIMATE</b><p class="mut">Use the Pace & Breathe timer, or type the workout time, to see an estimate.</p></div>';
  return '<div class="stkc"><b>'+ico('energy')+' ESTIMATED ENERGY USED</b><p><b class="big">≈ '+e.v+'</b> kcal'+(e.lo!==e.hi?' <span class="mut">(range '+e.lo+'–'+e.hi+')</span>':'')+'</p>'
    +'<small class="mut">An estimate, not a measurement. From '+(e.m==='met+hr'?'stair-climbing intensity at your pace and your after-workout heart rate':'stair-climbing intensity at your pace (add an after-workout heart rate of 90–180 BPM for a second method)')
    +', with your age, sex, height and weight. Real values can differ a lot'+(e.minor?'; these formulas come from adult studies, so for under-18s it is only a rough guide':'')+'.</small>'+HWCalcX.stairKcal(e,P,PACES[S.pb.pace][1],durW(),okHR(W.hrA),MET[PACES[S.pb.pace][1]])+'</div>'}


// OUR PROJECT'S METHOD: shown only with both heart rates and a confirmed profile weight; never saved, never in the Health Score
function projBox(){const v=projectVO2({hrB:W.hrB,hrA:W.hrA,dur:durW()});if(!v)return '';if(!v.valid)return HWCalcX.invalid(okHR(W.hrB),okHR(W.hrA));
  return '<div class="stkc stproj"><b>'+ico('chart')+' OUR PROJECT\'S METHOD <span class="pxtag">ESTIMATE</span></b>'
    +'<p><b>'+vo2Txt(v)+'</b></p>'+(v.kj==null?'':'<p>Energy released ≈ <b>'+kjTxt(v)+'</b></p>')
    +'<small class="mut">VO₂ = 15.3 × after ÷ before · energy = VO₂ × time × 20.1 kJ/L</small><br>'
    +'<small class="mut">Classroom estimate from our STEM project (Uth et al., 2004). The after-exercise pulse is not a true maximum, so this is rough.</small>'+HWCalcX.project(v,okHR(W.hrB),okHR(W.hrA),(profile()||{w:+st.p.w}).w)+'</div>'}
// the project panel needs the pulse before the workout: with only the after number typed, ask for it (never filled silently)
function restHint(){if(!okHR(W.hrA)||okHR(W.hrB))return'';const r=rest(today());
  return '<div class="stkc" id="st-rhint" role="status"><b>'+ico('heart')+' RESTING PULSE NEEDED</b><p>Add your resting pulse (count it before you start) to see VO₂ and energy by our project\'s method.</p>'
    +'<div class="row">'+btn('stfocusb','ADD RESTING PULSE','g sm')+(r?btn('strest','Use today\'s resting pulse ('+r+' BPM)','sm',' data-v="'+r+'"'):'')+'</div></div>'}
// the estimates (our project's method and the MET + heart-rate method) are shown only inside the "?" panel
function kcalAll(){HWHelp.reg('stkcal','Estimated energy use',kcalBox()+projBox()+restHint(),['stairkcal','project']);
  return '<div class="stkh"><b>'+ico('energy')+' ESTIMATED ENERGY USE</b>'+HWHelp.btn('stkcal')+'<small class="mut">Press ? to see the estimate and how it is worked out.</small></div>'+(W.prof?profForm():'')}


/** VO₂ card under the heart-rate card: calculated, not typed. Uses the same counted BPM as COUNTED TODAY (logged + saved workouts) and the
    project method (projectVO2: 15.3 × after ÷ before). Shows only data: nothing until both numbers exist and the pulse after is not below the pulse before. */
function vo2Card(){const d=today(),b=okHR(rest(d)),a=okHR(hr(d));if(!b||!a||a<b)return'';
  const P=profile(),v=P?projectVO2({hrB:b,hrA:a},P):null,ml=v?v.ml:UTH*a/b;
  const tile=(c,l,n,u)=>'<div class="sthr '+c+'"><div class="sthrh"><b>'+l+'</b></div><p class="stvo"><b class="big num">'+n+'</b> <small class="mut">'+u+'</small></p></div>';
  return '<div class="card stcard" id="stvo2"><h3>'+ico('chart')+' VO₂ <span class="pxtag">ESTIMATE</span> '+(v?HWHelp.btn('vo2c','How VO₂ is worked out','<p>'+vo2Txt(v)+'</p>'+HWCalcX.project(v,b,a,P.w),{label:'About our project\'s method',ev:'project'}):'')+'</h3><div class="sthrs">'
    +tile('v','VO₂','≈ '+ml.toFixed(1),'mL/kg/min')+(v?tile('v','OXYGEN PER MINUTE','≈ '+v.lmin.toFixed(2),'L/min'):'')+'</div>'
    +'<small class="mut">15.3 × '+a+' ÷ '+b+' BPM (after ÷ before, today\'s counted pulse)'+(v?' × '+(+P.w)+' kg ÷ 1000 for L/min':'')+'. Rough classroom estimate, never saved or scored.</small>'
    +'</div>'}

function workout(){const P=PACES[S.pb.pace],q=stair(),run=!!S.pb.on,ds=durW();
  let cl=climber().replace(/<small>[\s\S]*<\/small>$/,'');
  return '<div class="card stcard"><h2>PACE & BREATHE</h2>'
    +'<div id="wk-loc" tabindex="-1">'+picker()+'</div>'
    +HWVoiceCoach.control()+'<p>Choose your pace</p><div class="row">'+PACES.map((p,i)=>btn('pace',p[1],'chip'+(S.pb.pace===i?' on':''),' data-i="'+i+'"')).join('')+'</div>PACE'+bar(P[4],'var(--grn)')
    +cl+'<small>'+(q?esc(q.name)+(q.shared?': ':' ('+CATN[q.cat]+'): '):'')+'your hero takes one step per breath count at the '+P[1]+' pace.</small>'
    +'<div id="bz" style="text-align:center">'+(run?bz():'<p class="mut">Press start for the rhythm guide. It also times your workout.</p>')+'</div>'
    +'<div class="sttimer"><small>WORKOUT TIME</small><b class="num" id="wk-time" role="timer">'+clock(secsW())+'</b></div>'
    +'<div class="row" style="margin-top:10px">'+(run?btn('slow','SLOW DOWN','g')+'<button data-a="pstop" style="background:var(--red);color:#fff">STOP ACTIVITY</button>':btn('pstart',W.ms?'RESUME':'START'))+'</div>'
    +'<div class="warn">Stop right away if you feel dizzy, faint, have chest pain or severe breathlessness, and seek medical attention. You never have to keep this pace.</div></div>'
    +'<div class="card stcard" id="sthrc"><h3>'+ico('heart')+' HEARTSTONE HALL · HEART RATE '+HWHelp.btn('hrpic')+'</h3><p class="mut">Count your pulse before you start and again right after you stop, or read it from a heart-rate device. Type the number and press LOG: the BPM you log is what the Hall counts. Only numbers you type in or choose to use are saved.</p>'
    +(hasPPG?HWPPG.panel():'')+(hasHR?HWHR.panel():'')
    +HWWhen.html({id:'hr',cats:['pulse'],hint:'Heart rates read from a device are logged at the time they were taken, so they can only be logged for now.'})
    +'<div class="sthrs">'+trace('b',okHR(W.hrB))+trace('a',okHR(W.hrA))+'</div><div id="st-counted">'+counted()+'</div><p id="st-delta">'+delta()+'</p><p id="st-rec" role="status">'+recTxt()+'</p>'+logged()+climbHR()+'</div>'
    +'<div id="st-vo2">'+vo2Card()+'</div>'
    +'<div class="card stcard" id="stseal"><h3>'+ico('achievement')+' SEAL THE WORKOUT</h3>'+HWWhen.html({id:'wk',cats:['stair'],hint:'Heart rates read from a device are saved at the time they were taken, so a workout using them is saved for today.'})
    +counter('w')
    +'<label>Workout time (min)<input id="wk-d" data-in="stw" type="number" min="0.5" max="300" step="0.5" inputmode="decimal" placeholder="minutes" value="'+(ds!=null?ds:'')+'"></label><small class="mut" id="wk-dn">'+(W.durSet?'Typed in by you.':ds!=null?'From the Pace & Breathe timer.':'')+'</small>'
    +'<div id="wk-kcal">'+kcalAll()+'</div><div class="row stbtns">'+btn('stwsave','SAVE WORKOUT')+btn('stwreset','CLEAR','g')+'</div></div>'}

// heart rate of recent workouts: one column per workout, before (circle) and after (square) joined by a line
/** Heart rate points for the chart: each workout with a heart rate, and each day of logged BPM (its latest before and after). */
function hrPoints(){const P=all().filter(s=>s.kind==='workout'&&(s.hrB||s.hrA)).map(s=>({d:s.d,t:s.t,hrB:s.hrB,hrA:s.hrA,hrR1:s.hrR1})),days={};
  LC('pulse').filter(e=>e.m&&(e.m.when==='before'||e.m.when==='after')&&!e.m.sess&&okHR(e.v)).forEach(e=>{const o=days[e.d]||(days[e.d]={d:e.d,t:'00:00',hrB:null,hrA:null,hrR1:null,t0:{}});
    if(e.t>=(o.t0[e.m.when]||'')){o.t0[e.m.when]=e.t;o[e.m.when==='before'?'hrB':'hrA']=okHR(e.v)}if(e.t>o.t)o.t=e.t});
  return P.concat(Object.keys(days).map(k=>days[k])).sort((x,y)=>x.d+x.t<y.d+y.t?-1:1)}
function chart(){const L=hrPoints().slice(-10);
  if(!L.length)return '<div class="card" id="sthrg"><h3>'+ico('chart')+' HEART RATE · RECENT</h3><p class="mut">No heart rates yet. Log a BPM above, or enter them when you save a workout.</p></div>';
  const R1=L.some(s=>s.hrR1),V=L.flatMap(s=>[s.hrB,s.hrA,s.hrR1]).filter(Boolean),lo=Math.max(30,Math.floor((Math.min(...V)-10)/10)*10),hi=Math.min(220,Math.ceil((Math.max(...V)+10)/10)*10),
    Wd=320,H=150,l=34,r=8,t=10,b=22,x=i=>l+(i+.5)*(Wd-l-r)/L.length,y=v=>t+(hi-v)/(hi-lo)*(H-t-b),ticks=[lo,Math.round((lo+hi)/20)*10,hi];
  let g='<svg viewBox="0 0 '+Wd+' '+H+'" class="sthrsvg" role="img" aria-label="Heart rate before and after'+(R1?' and one minute after stopping':'')+' your last '+L.length+' workouts">'
    +ticks.map(v=>'<line x1="'+l+'" x2="'+(Wd-r)+'" y1="'+y(v)+'" y2="'+y(v)+'" class="gl"/><text x="'+(l-4)+'" y="'+(y(v)+3)+'" text-anchor="end">'+v+'</text>').join('');
  L.forEach((s,i)=>{const X=x(i),tip=s.d+' '+s.t+' · before '+(s.hrB||'–')+' · after '+(s.hrA||'–')+(s.hrR1?' · 1 min after '+s.hrR1:'')+' BPM';
    g+='<g class="pt" tabindex="0"><title>'+esc(tip)+'</title><rect x="'+(X-12)+'" y="'+t+'" width="24" height="'+(H-t-b)+'" fill="transparent"/>'
      +(s.hrB&&s.hrA?'<line x1="'+X+'" x2="'+X+'" y1="'+y(s.hrB)+'" y2="'+y(s.hrA)+'" class="jn"/>':'')
      +(s.hrB?'<circle cx="'+X+'" cy="'+y(s.hrB)+'" r="4.5" class="hb"/>':'')+(s.hrR1?(s.hrA?'<line x1="'+X+'" x2="'+X+'" y1="'+y(s.hrA)+'" y2="'+y(s.hrR1)+'" class="jn dsh"/>':'')+'<polygon points="'+X+','+(y(s.hrR1)-5.5)+' '+(X+5.5)+','+(y(s.hrR1)+4.5)+' '+(X-5.5)+','+(y(s.hrR1)+4.5)+'" class="hr1"/>':'')
      +(s.hrA?'<rect x="'+(X-4.5)+'" y="'+(y(s.hrA)-4.5)+'" width="9" height="9" class="ha"/>':'')
      +'<text x="'+X+'" y="'+(H-6)+'" text-anchor="middle">'+esc(String(s.d).slice(8))+'</text></g>'});
  g+='</svg>';
  return '<div class="card" id="sthrg"><h3>'+ico('chart')+' HEART RATE · RECENT</h3><div class="stleg"><span><i class="hb"></i>Before</span><span><i class="ha"></i>After</span>'+(R1?'<span><i class="hr1"></i>1 min after</span>':'')+'<small class="mut">BPM · day of month below</small></div>'+g
    +'<details><summary>Show as a table</summary><table class="sttab"><tr><th>Date</th><th>Before</th><th>After</th>'+(R1?'<th>1 min after</th>':'')+'</tr>'+L.slice().reverse().map(s=>'<tr><td>'+esc(s.d+' '+s.t)+'</td><td>'+(s.hrB||'–')+'</td><td>'+(s.hrA||'–')+'</td>'+(R1?'<td>'+(s.hrR1||'–')+'</td>':'')+'</tr>').join('')+'</table></details></div>'}

function sessCard(s){const w=s.kind==='workout',mx=Math.max(s.hrB||0,s.hrA||0,1);
  return '<div class="stses '+(w?'w':'c')+'"><div class="stsi">'+ico(w?'energy':'stairs',2)+'</div><div class="stsb"><b>'+esc(s.loc)+'</b>'
    +'<small>'+esc(s.d)+' · '+esc(s.t)+'</small><div class="ststags"><span class="pxtag">'+(w?'WORKOUT':'CASUAL')+'</span><span class="pxtag">'+(s.src==='gps'?'GPS CHECK-IN':'BY HAND')+'</span>'+(s.pace?'<span class="pxtag">'+s.pace.toUpperCase()+'</span>':'')+(s.dev?'<span class="pxtag">'+ico('watch',{label:'Heart rate from a smartwatch'})+'WATCH</span>':'')+(s.cam?'<span class="pxtag">'+ico('camera',{label:'Heart rate from the camera'})+'CAMERA</span>':'')+'</div>'
    +'<p><b>'+s.total+'</b> steps'+(s.climbs&&s.climbs*s.steps===s.total?' ('+s.climbs+' × '+s.steps+')':'')+(s.dur?' · '+s.dur+' min':'')+(s.kcal?' '+HWHelp.btn('sk-'+s.id,'Estimated energy use','<p>About <b>'+s.kcal.v+' kcal</b> (range '+s.kcal.lo+'–'+s.kcal.hi+'), worked out when this session was saved'+(s.kcal.m==='met+hr'?' from stair-climbing intensity at the chosen pace and the after-workout heart rate':' from stair-climbing intensity at the chosen pace')+', with the age, sex, height and weight you confirmed.</p><p class="mut">An estimate, not a measurement. Real values can differ a lot.</p>',{label:'About the energy estimate',ev:'stairkcal'}):'')+'</p>'
    +(s.hrB||s.hrA?'<div class="stsh"><span>Before</span>'+bar((s.hrB||0)/mx*100,'var(--blue)')+'<b>'+(s.hrB||'–')+(s.dev&&s.dev.b&&s.hrB?ico('watch',{label:'from your watch'}):s.cam&&s.cam.b&&s.hrB?ico('camera',{label:'camera estimate'}):'')+'</b><span>After</span>'+bar((s.hrA||0)/mx*100,'var(--red)')+'<b>'+(s.hrA||'–')+(s.dev&&s.dev.a&&s.hrA?ico('watch',{label:'from your watch'}):s.cam&&s.cam.a&&s.hrA?ico('camera',{label:'camera estimate'}):'')+'</b></div>':'')
    +(()=>{const v=s.kind==='workout'&&s.dur?projectVO2(s):null;return v&&!v.valid?HWCalcX.invalid(+s.hrB,+s.hrA,1):v?'<p class="mut">Project method '+HWHelp.btn('sp-'+s.id,'Our project\'s method (estimate)','<p>'+vo2Txt(v)+'</p><p>Energy released ≈ <b>'+kjTxt(v)+'</b></p>'+HWCalcX.project(v,+s.hrB,+s.hrA,(profile()||{w:+st.p.w}).w),{label:'About our project\'s method',ev:'project'})+'</p>':''})()
    +(s.hrHi||s.hrAv||s.hrLo?'<p class="mut">Climb: '+(s.hrLo||'–')+' / '+(s.hrAv||'–')+' / '+(s.hrHi||'–')+' BPM <small>(low / avg / high)</small>'+(s.dev&&s.dev.c?' '+ico('watch',{label:'recorded by your watch'}):'')+(s.hrPct?' · peak ≈'+Math.round(s.hrPct)+'% of est. max <small>(rough)</small>':'')+'</p>':'')
    +'</div><div class="stsa"><button class="sm g" aria-label="Edit" data-a="edit" data-id="'+esc(s.id)+'">✏️</button><button class="sm g" aria-label="Delete" data-a="del" data-id="'+esc(s.id)+'">🗑️</button></div></div>'}
function chronicle(){const L=all().slice(-10).reverse();
  return '<div class="card" id="stlog"><h3>'+ico('scroll')+' SESSION CHRONICLE</h3><p class="mut">Every stair session in one place: GPS check-ins, climbs logged by hand and workouts.</p>'
    +(L.length?L.map(sessCard).join(''):'<p class="mut">No sessions yet.</p>')+'</div>'}

/** The GPS check-in card (it finds the nearest stairway itself, so it also works before a staircase is picked). */
function gpsCard(){const g=typeof HWGps!=='undefined'?HWGps.card():'';return g?'<div class="card" id="v6gps">'+g+'</div>':''}
/** The logging forms for one staircase (or none yet), shown in the Observatory's Details: the two halves (casual climb with GPS check-in
    first, or the workout with heart rate), as before, for the staircase picked on the map. */
function logPanel(id,only,stop){sharedStop=stop||null;pick=sharedStop?.id||(id&&STAIRS.some(s=>s.id===id)?id:null); // the Observatory's selection, or none (the forms then ask for one; LOG BPM works without)
  Promise.resolve().then(watch);
  // one half only, for the map's Details sheet (its tabs are the switch): no summary cards; the GPS check-in is the map's
  // NEAREST STAIRS button, and its result (or check-in form) shows here once it has one
  if(only){half=only==='workout'?'workout':'casual';if(half==='workout')return workout();if(sharedStop)return casual();const g=typeof HWGps!=='undefined'?HWGps.card(true):'';return (g?'<div class="card" id="v6gps" data-c="1">'+g+'</div>':'')+casual()}
  return tabs()+(half==='casual'
    ?'<p id="st-casual" class="stnote">Check in by GPS when you are at the staircase. If GPS is not available, log a climb by hand below.</p>'+gpsCard()+casual()
    :workout())}
// the Stairs section under the Observatory: the history and the study (logging is in the Observatory's Details)
pages.stair=()=>{Promise.resolve().then(watch);
  return hud()+'<p class="stnote" id="st-where">'+ico('map')+' To log a climb or a workout, pick a staircase on the map above: its <b>Details</b> have GPS check-in, LOG A CLIMB BY HAND and WORKOUT & HEART.</p>'
    +chart()+study()+chronicle()};
// the old Pulse page now opens the Workout section (see go below); this keeps a direct call safe
pages.pulse=()=>pages.stair();

/* ---------- heart-rate traces (canvas). Same wave shape as the original pulse page: faster BPM, closer beats ---------- */
const gs=(d,m,w,a)=>a*Math.exp(-(d-m)*(d-m)/(2*w*w));
const sig=(t,RR)=>{if(!RR)return 0;const q=Math.sqrt(RR),k0=Math.round(t/RR);let y=.014*Math.sin(t*1.6);for(let k=k0-2;k<=k0+2;k++){const d=t-k*RR;y+=gs(d,-.17,.024,.13)+gs(d,-.03,.009,-.11)+gs(d,0,.011,1)+gs(d,.031,.011,-.24)+gs(d,.1+.16*q,.034+.016*q,.3*Math.min(1,.55+.45*q))}return y};
const COL={b:['#06121f','#4db3ff','rgba(77,179,255,'],a:['#1f0708','#ff6b5e','rgba(255,107,94,']};
// battery: a trace only animates while it has a BPM and is on screen; otherwise it is drawn once, still
let raf=0,IOc=null;const t0=performance.now(),vis=new WeakSet(),hasIO=typeof IntersectionObserver!=='undefined';
function frame(now){raf=0;const cs=[...document.querySelectorAll('canvas.sttr')];if(!cs.length)return;
  const red=HWUI.reduced();let live=0;cs.forEach(c=>{const still=red||!+c.dataset.bpm||(hasIO&&!vis.has(c));if(!still)live=1;const x=c.getContext('2d');if(!x)return;const bpm=+c.dataset.bpm||0,RR=bpm?60/bpm:0,P=COL[c.dataset.k]||COL.b,
    dpr=Math.min(3,window.devicePixelRatio||1),W=c.clientWidth||300,H=c.clientHeight||120;
    if(c.width!==Math.round(W*dpr)||c.height!==Math.round(H*dpr)){c.width=Math.round(W*dpr);c.height=Math.round(H*dpr)}
    x.setTransform(dpr,0,0,dpr,0,0);x.fillStyle=P[0];x.fillRect(0,0,W,H);
    for(let g=0;g<=W;g+=12){x.fillStyle=P[2]+(g%60?'.10)':'.26)');x.fillRect(g,0,1,H)}for(let g=0;g<=H;g+=12){x.fillStyle=P[2]+(g%60?'.10)':'.26)');x.fillRect(0,g,W,1)}
    const SPD=90,T=still?W/SPD:(now-t0)/1000,cyc=W/SPD,n=Math.floor(T/cyc),cx=still?W:(T-n*cyc)*SPD,yy=t=>H*.66-sig(t,RR)*H*.5;
    x.lineWidth=2;x.strokeStyle=P[1];x.beginPath();for(let p=0;p<=cx;p+=1){const y=yy(n*cyc+p/SPD);p?x.lineTo(p,y):x.moveTo(p,y)}x.stroke();
    if(!still&&cx+24<W){x.beginPath();for(let p=cx+24;p<=W;p+=1){const y=yy((n-1)*cyc+p/SPD);p===cx+24?x.moveTo(p,y):x.lineTo(p,y)}x.stroke()}
    x.fillStyle='#fffbea';x.font='bold 12px system-ui,sans-serif';x.fillText(bpm?bpm+' BPM':'NOT ENTERED',8,16)});
  if(live)raf=requestAnimationFrame(frame)}
function draw(){if(!raf)raf=requestAnimationFrame(frame)}
function watch(){if(hasIO){if(IOc)IOc.disconnect();IOc=new IntersectionObserver(es=>{es.forEach(e=>e.isIntersecting?vis.add(e.target):vis.delete(e.target));draw()});
  document.querySelectorAll('canvas.sttr').forEach(c=>IOc.observe(c))}draw()}

/* ---------- live updates without a full render (keeps focus and typed values) ---------- */
const $id=i=>document.getElementById(i);
function liveKcal(){const k=$id('wk-kcal');if(k&&!k.contains(document.activeElement))k.innerHTML=kcalAll()}
INP.stc=()=>{C.steps=$id('ss').value;C.climbs=$id('sc').value;syncCnt('c')};
INP.stw=el=>{const v=k=>{const e=$id(k);return e?e.value:''},id=el&&el.id;W.hrB=v('wk-b');W.hrA=v('wk-a');W.hrR1=v('wk-r');W.steps=v('wk-s');W.climbs=v('wk-c');
  if(id==='wk-b'){W.hrBd=0;W.hrBc=0}if(id==='wk-a'){W.hrAd=0;W.hrAc=0}if(id==='wk-r')W.hrR1c=0; // typed over a device or camera reading: it is the user's number now
  if($id('wk-lo')){W.cLo=v('wk-lo');W.cAv=v('wk-av');W.cHi=v('wk-hi')}
  if(id==='wk-lo'||id==='wk-av'||id==='wk-hi'){W.cSet=W.cLo+W.cAv+W.cHi!==''?1:0;W.cDev=0;const n=$id('st-cn');if(n)n.innerHTML=cNote()}
  if(el&&el.id==='wk-d'){W.dur=v('wk-d');W.durSet=W.dur!==''?1:0;const n=$id('wk-dn');if(n)n.textContent=W.durSet?'Typed in by you.':'From the Pace & Breathe timer.'}
  syncCnt('w');keepW();['b','a'].forEach(k=>{const c=$id('st-tr-'+k),h=okHR(k==='b'?W.hrB:W.hrA),s=$id('st-hs-'+k);if(c){c.dataset.bpm=h||'';c.setAttribute('aria-label',(k==='b'?'BEFORE':'AFTER')+' WORKOUT heart rate: '+(h?h+' BPM, '+srcAria(k):'not entered'))}
    if(s)s.innerHTML=hsTxt(k,h);const pm=$id('st-pm-'+k);if(pm)pm.innerHTML=pmTxt(h)});const hr=$id('st-hs-r');if(hr)hr.innerHTML=hsR();
  const r=$id('st-rest');if(r)r.innerHTML=restTxt(okHR(W.hrB));const pk=$id('st-peak');if(pk)pk.innerHTML=peakTxt();
  const d=$id('st-delta');if(d)d.innerHTML=delta();const rc=$id('st-rec');if(rc)rc.innerHTML=recTxt();liveKcal();draw()};
// resting-pulse prompt: the buttons only focus the field or copy a number the user already logged today, when tapped
acts.stfocusb=()=>{HWHelp.close();const e=$id('wk-b');if(e){e.scrollIntoView({block:'center',behavior:HWUI.reduced()?'auto':'smooth'});e.focus({preventScroll:true})}};
acts.strest=d=>{HWHelp.close();const v=okHR(d.v),e=$id('wk-b');if(!v||!e)return;e.value=v;INP.stw(e);const k=$id('wk-kcal');if(k)k.innerHTML=kcalAll();e.focus({preventScroll:true});toast('Resting pulse used: '+v+' BPM before the workout')};
/* ---------- heart-rate device (js/v6-hr.js): use a steady reading; record the climb while the timer runs ---------- */
acts.hruse=d=>{if(!hasHR)return;const s=HWHR.stable(),k=d.k==='a'?'a':'b';
  if(!s.ok||s.v>220){toast('Wait for a steady reading (10–15 s, holding still)');return}
  const e=$id('wk-'+k);if(e)e.value=s.v;if(k==='b'){W.hrB=String(s.v);W.hrBd=1;W.hrBc=0}else{W.hrA=String(s.v);W.hrAd=1;W.hrAc=0}
  INP.stw(null);toast('Watch reading used: '+s.v+' BPM '+(k==='b'?'before':'after')+' the workout')};
/* ---------- camera estimate (js/v6-ppg.js): USE AS BEFORE / AFTER / 1 MIN AFTER fills the field and marks its source; saving is still LOG BPM or SEAL ---------- */
// a measurement started from a camera button finished well: fill that field, and log BEFORE / AFTER like LOG BPM does (1 MIN AFTER is saved with the workout)
acts.ppgauto=d=>{const k=d.k==='a'?'a':d.k==='r'?'r':'b';acts.ppguse({k});if(k!=='r')acts.hrlog({k})};
acts.ppguse=d=>{if(!hasPPG)return;const r=HWPPG.result(),k=d.k==='a'?'a':d.k==='r'?'r':'b';
  if(!r||!okHR(r.bpm)){toast('Measure with the camera first');return}
  const e=$id('wk-'+(k==='r'?'r':k));if(e)e.value=r.bpm;const c={n:r.beats,s:r.secs},v=String(r.bpm);
  if(k==='b'){W.hrB=v;W.hrBc=c;W.hrBd=0}else if(k==='a'){W.hrA=v;W.hrAc=c;W.hrAd=0}else{W.hrR1=v;W.hrR1c=c}
  INP.stw(null);toast('Camera estimate used: '+r.bpm+' BPM '+(k==='b'?'before':k==='a'?'after':'1 minute after')+' the workout')};
let kept=0;
if(hasHR)HWHR.on(v=>{if(!W.since||v>220)return;const c=W.cl||(W.cl={lo:v,hi:v,sum:0,n:0});c.lo=Math.min(c.lo,v);c.hi=Math.max(c.hi,v);c.sum+=v;c.n++;
  if(!W.cSet){W.cLo=String(c.lo);W.cAv=String(Math.round(c.sum/c.n));W.cHi=String(c.hi);W.cDev=1;
    [['wk-lo',W.cLo],['wk-av',W.cAv],['wk-hi',W.cHi]].forEach(([i,x])=>{const f=$id(i);if(f&&document.activeElement!==f)f.value=x});
    const n=$id('st-cn');if(n)n.innerHTML=cNote();const pk=$id('st-peak');if(pk)pk.innerHTML=peakTxt()}
  if(Date.now()-kept>5000){kept=Date.now();keepW()}});
CH.stloc=v=>{const i=STAIRS.findIndex(s=>s.id===v);if(i<0){pick=null;return}pick=v;S.loc=i;S.cat=STAIRS[i].cat;render()};

/* ---------- workout timer: the Pace & Breathe rhythm guide is the clock ---------- */
let TT=0, workoutHalf=false;
function tick(){clearInterval(TT);TT=0;if(!W.since)return;TT=setInterval(()=>{if(!W.since||S.v!=='campus'||!$id('wk-time')){clearInterval(TT);TT=0;return}
  if (!workoutHalf && W.durSet && +W.dur>0 && secsW()>=+W.dur*30) {
    workoutHalf=true; HWVoiceCoach.say('halfway');
  }
  const t=$id('wk-time');if(t)t.textContent=clock(secsW());
  if(!W.durSet){const d=$id('wk-d'),m=durW();if(d&&document.activeElement!==d&&m!=null&&d.value!==String(m)){d.value=m;const n=$id('wk-dn');if(n)n.textContent='From the Pace & Breathe timer.';liveKcal()}}},1000)}
function pause(){if(W.since){W.ms+=Date.now()-W.since;W.since=null;keepW()}clearInterval(TT);TT=0}
{const s0=acts.pstart,p0=acts.pstop;
  acts.pstart=(...a)=>{
    if(!W.since) {
      if (!W.ms) {workoutHalf=false;HWVoiceCoach.say('climbStart');}
      W.since=Date.now();
    }
    keepW();s0(...a);tick()
  };
  acts.pstop=(...a)=>{if(W.since)HWVoiceCoach.say('climbEnd');pause();p0(...a)}}

/* ---------- saving: both ways of logging feed the same entries ---------- */
const need=sel=>{const q=stair();if(!q){toast('Pick a staircase on the map first (or check in by GPS)');const l=document.querySelector(sel);if(l){l.scrollIntoView({block:'center'});if(l.focus)l.focus({preventScroll:true})}}return q};
const counts=(s,c)=>Number.isInteger(s)&&s>=1&&s<=1000&&Number.isInteger(c)&&c>=1&&c<=500;
acts.savestair=()=>{INP.stc();const s=+C.steps,c=+C.climbs;
  if(!counts(s,c)){toast('Enter steps per climb (1–1000) and number of climbs (1–500)');return}
  const q=need('#stman .sqlist');if(!q)return;const w=HWWhen.stamp({sig:'k'+q.id+s+'x'+c});if(!w)return;
  add('stair',s*c,record(q,{kind:'casual',src:'manual',steps:s,climbs:c}),'',w.d,w.t,25,'Stair session');HWWhen.saved(w,'Climb');
  C.steps=C.climbs=C.d=C.t='';C.r=null;render()};
acts.stwsave=()=>{INP.stw();pause();const s=+W.steps,c=+W.climbs,b=W.hrB===''?null:okHR(W.hrB),a=W.hrA===''?null:okHR(W.hrA),r1=W.hrR1===''?null:okHR(W.hrR1),dur=durW();
  if(!counts(s,c)){toast('Enter steps per climb (1–1000) and number of climbs (1–500)');return}
  if((W.hrB!==''&&!b)||(W.hrA!==''&&!a)||(W.hrR1!==''&&!r1)){toast('Heart rates should be 30 to 220 BPM');return}
  if(dur!=null&&!(dur>0&&dur<=300)){toast('Workout time should be 0.5 to 300 minutes');return}
  const cv=x=>x===''?null:okHR(x),lo=cv(W.cLo),av=cv(W.cAv),hi=cv(W.cHi);
  if((W.cLo!==''&&!lo)||(W.cAv!==''&&!av)||(W.cHi!==''&&!hi)){toast('Climb heart rates should be 30 to 220 BPM');return}
  if((lo&&av&&lo>av)||(av&&hi&&av>hi)||(lo&&hi&&lo>hi)){toast('Climb heart rate: lowest ≤ average ≤ highest');return}
  const q=need('#wk-loc');if(!q)return;const pace=PACES[S.pb.pace][1],e=estimate({pace,dur,hrA:a});
  const dv={};if(W.hrBd&&b)dv.b=1;if(W.hrAd&&a)dv.a=1;if(W.cDev&&(lo||av||hi))dv.c=1;const nd=Object.keys(dv).length,pk=peak(hi,a);
  const cm={};if(W.hrBc&&b)cm.b=1;if(W.hrAc&&a)cm.a=1;if(W.hrR1c&&r1)cm.r=1;const nc=Object.keys(cm).length,ng=(b?1:0)+(a?1:0)+(lo||av||hi?1:0)+(cm.r?1:0);
  if(nd&&HWWhen.custom()){toast('📅 This workout uses heart rates read from your device just now, so it can only be saved for now. Choose USE NOW, or clear the device readings.');return}
  if(nc&&HWWhen.custom()){toast('This workout uses camera pulse estimates taken just now, so it can only be saved for now. Choose USE NOW, or type the numbers yourself.');return}
  const w=HWWhen.stamp({sig:'w'+q.id+s+'x'+c+'/'+dur});if(!w)return;
  add('stair',s*c,record(q,{kind:'workout',src:nd?'device':'manual',steps:s,climbs:c,pace,dur:dur||0,hrB:b,hrA:a,hrR1:r1,kcal:e.v?{v:e.v,lo:e.lo,hi:e.hi,m:e.m}:null,
    hrS:nd||nc?(nd===ng?'device':nc===ng?'camera':'mixed'):undefined,hrLo:lo,hrAv:av,hrHi:hi,hrPct:pk&&pk.pct||null,hrDev:nd?dv:null,hrCam:nc?cm:null}),'',w.d,w.t,25,'Workout saved');HWWhen.saved(w,'Workout');
  {const sid=st.e[st.e.length-1].id;[[W.lgB,b],[W.lgA,a]].forEach(([id,v])=>{const e=id&&st.e.find(q=>q.id===id);if(e&&v&&+e.v===v&&e.m&&!e.m.sess)e.m.sess=sid});save()} // the logs this workout used are counted through it, not twice
  clearInterval(S.tm);S.pb.on=0;W=W0();try{sessionStorage.removeItem(DK)}catch(x){}render()};
/* Stair Sense (js/v6-gravity.js) hands its result to a form here: o = {steps per climb, climbs, sid, dur (min)}.
   k is 'c' (log a climb by hand) or 'w' (seal the workout). The fields are filled in as if typed; nothing is saved. */
function fill(k,o){
  const w=k==='w';half=w?'workout':'casual';
  if(o.sid&&STAIRS.some(s=>s.id===o.sid))acts.loc({i:String(STAIRS.findIndex(s=>s.id===o.sid))});
  if(typeof HWCampus!=='undefined'){if(o.sid)HWCampus.focus(o.sid);HWCampus.openLog()} // the forms are in the Observatory's Details
  const ob=cobj(k);ob.steps=String(o.steps);ob.climbs=String(o.climbs||1);ob.r=null;
  if(w){if(o.dur>0){W.dur=String(o.dur);W.durSet=1}keepW()}
  render();const e=$id('stcnt-'+k);
  if(e){e.scrollIntoView({block:'center',behavior:HWUI.reduced()?'auto':'smooth'});e.classList.add('stfill');setTimeout(()=>e.classList.remove('stfill'),2400)}}
acts.stwreset=()=>{pause();clearInterval(S.tm);S.pb.on=0;W=W0();try{sessionStorage.removeItem(DK)}catch(e){}render();toast('Workout cleared. Nothing was saved.')};
acts.stprof=()=>{const v=i=>{const e=$id(i);return e?e.value:''},a=+v('pf-a'),sx=v('pf-s'),h=+v('pf-h'),w=+v('pf-w');
  if(!(a>=10&&a<=100&&h>=100&&h<=230&&w>=20&&w<=300&&(sx==='m'||sx==='f'))){toast('Enter age 10–100, sex, height 100–230 cm and weight 20–300 kg');return}
  Object.assign(st.p,{age:Math.round(a),sex:sx,h,w,cfm:1});try{computeGoals(0)}catch(e){}save();W.prof=0;keepW();const k=$id('wk-kcal');if(k)k.innerHTML=kcalAll();toast('Profile saved. Press ? to see the estimate.')};
acts.stprofopen=()=>{HWHelp.close();W.prof=1;keepW();const k=$id('wk-kcal');if(k)k.innerHTML=kcalAll();const e=$id('pf-a');if(e){e.scrollIntoView({block:'center',behavior:HWUI.reduced()?'auto':'smooth'});e.focus({preventScroll:true})}};
{const l0=acts.loc;acts.loc=d=>{const q=STAIRS[+d.i];if(q)pick=q.id;l0(d)}}
// the two halves: like Nutrition and Water, the cards stay where they are on screen and only what is below them changes
acts.sthalf=d=>{const v=d&&d.v==='workout'?'workout':'casual';if(half===v)return;const t0=document.querySelector('.sttabs'),y0=t0?t0.getBoundingClientRect().top:56;half=v;render();
  const t1=document.querySelector('.sttabs');if(t1)window.scrollTo(0,Math.max(0,t1.getBoundingClientRect().top+window.scrollY-Math.min(Math.max(y0,56),innerHeight/2)));const b=$id('stt-'+v);if(b)b.focus({preventScroll:true})};
/* LOG BEFORE / LOG AFTER: the number in the field becomes a counted 'pulse' entry (see the header). XP only for the first of each kind a day. */
acts.hrlog=d=>{INP.stw();const k=d.k==='a'?'a':'b',v=okHR(k==='b'?W.hrB:W.hrA);
  if(!v){toast('Type a heart rate of 30 to 220 BPM first');const f=$id('wk-'+k);if(f){f.scrollIntoView({block:'center'});f.focus({preventScroll:true})}return}
  const dev=k==='b'?W.hrBd:W.hrAd,cam=camK(k),when=k==='b'?'before':'after';
  if(dev&&HWWhen.custom()){toast('This BPM was read from your device just now, so it can only be logged for now. Choose USE NOW.');return}
  if(cam&&HWWhen.custom()){toast('This BPM was measured with the camera just now, so it can only be logged for now. Choose USE NOW.');return}
  const w=HWWhen.stamp({sig:'hr'+k+v});if(!w)return;
  const first=!A('pulse',w.d).some(e=>e.m&&e.m.when===when);
  add('pulse',v,Object.assign({when,st:k==='b'?'Before workout':'After workout',src:dev?'device':cam?'camera':'manual'},cam?{ppg:{beats:cam.n,secs:cam.s,q:'good'}}:null),'',w.d,w.t,first?5:0,'Heart rate logged');
  const id=st.e[st.e.length-1].id;if(k==='b')W.lgB=id;else W.lgA=id;keepW();HWWhen.saved(w,'Heart rate');render()};
HWEvents.on('activity:checkin',e=>{pick=e.sid});

/* ---------- routes: Heartstone Hall (the old Pulse route) opens the heart-rate card; Running opens in the Training Hall (js/v6-exercise.js) ---------- */
function arrive(v){half=v==='pulse'?'workout':'casual'} // the 'stair' route opens the casual half (GPS first), 'pulse' (Heartstone Hall) the heart-rate half
// any navigation stops the rhythm guide (go() clears it), so the workout clock pauses too; a refresh keeps the time so far
const leave=()=>{pause();clearInterval(S.tm);S.pb.on=0;if(IOc){IOc.disconnect();IOc=null}}; // section collapsed
HWEvents.on('page:viewed',e=>{pause();if(e.view!=='campus'&&IOc){IOc.disconnect();IOc=null}});addEventListener('pagehide',pause);
HWEvents.on('stairs:closed',leave);
HWEvents.on('data:reset',()=>{pick=null;W=W0();try{sessionStorage.removeItem(DK)}catch(e){}});

// Health Hall: one Stairs tile (the Pulse tile is gone; Running's tile is removed by js/v6-running.js)
{const i=HUB.findIndex(h=>h[0]==='pulse');if(i>=0)HUB.splice(i,1);
  const j=HUB.findIndex(h=>h[0]==='stair');if(j>=0)HUB[j]=['stair','🧗','Stairs','Stair Mountain',d=>sp(d)+' steps today']}
DIS.stair=DIS.pulse='General exercise pacing aid, not medical treatment. Heart rates are the numbers you counted and entered, steady readings from your own heart-rate device, or camera estimates, that you chose to use; the trace is a picture, not an ECG, and nothing here is a diagnosis. Calorie numbers are estimates. Stop and get medical help for dizziness, chest pain, faintness or severe breathlessness.';

// the styles are in v6-stairs-css.js (kept apart so each file stays under the 64 KB limit of tests/00-fidelity)
return{session,all,record,fill,arrive,leave,logPanel,gpsCard,get half(){return half},choose:id=>{const i=STAIRS.findIndex(s=>s.id===id);if(i<0)return!1;pick=id;S.loc=i;S.cat=STAIRS[i].cat;return!0},estimate,projectVO2,projectNow:()=>projectVO2({hrB:W.hrB,hrA:W.hrA,dur:durW()}),pulseSHM,shmTxt,STUDY,profile,peak,MET,bandOf,get pick(){return pick},get draft(){return Object.assign({},W,{secs:secsW()})}}})();
