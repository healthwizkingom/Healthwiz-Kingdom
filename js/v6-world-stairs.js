/* Worldwide Observatory view. Camera, results and location are held in memory for this visit. */
const HWWorldStairs = (() => {
  let controller, host, selected, submissionPanel, loadGeneration = 0, queryGeneration = 0;
  let results = [], workout = false, message = '', tileMessage = '', locationMessage = '';
  let view3D = true, gridOn = false, gridMessage = '';
  let progress='', routeMessage='', route=null, routeRequest;
  let shown = false, sheet = false, refreshTimer, unsubscribe, flushing = false;
  const photos = new Map(), cache = new Map();
  const queuePrefix = () => 'hw:stair:' + HWCloud.who() + ':';
  function pending() {
    if (!signed()) return [];
    const prefix = queuePrefix();
    return Object.keys(localStorage).filter(k => k.startsWith(prefix)).flatMap(k => {
      try { const draft = JSON.parse(localStorage.getItem(k)); return draft && draft.stop ? [draft] : []; }
      catch { return []; }
    });
  }
  function draftRow(v) {
    return {id:v.stop,name:v.label,notes:v.details,steps:v.count_steps,lat:v.lat,lng:v.lng,intensity:v.intensity,
      angle:v.angle,photo:v.photo ? 'data:image/jpeg;base64,'+v.photo : null};
  }
  async function flush() {
    if (flushing || !navigator.onLine || !signed()) return;
    flushing = true;
    const owner = HWCloud.who(), prefix = queuePrefix();
    try {
      for (const v of pending()) {
        if (owner !== HWCloud.who()) break;
        try {
          await rpc('submit',v);
          localStorage.removeItem(prefix+v.stop);
          if(owner===HWCloud.who()&&shown){
            result('submit-result','Published · '+v.label);
            const node=el('submit-result');
            if(node){
              const log=document.createElement('button');
              log.type='button';log.textContent='Log a climb here';
              log.onclick=()=>{
                if(!shown||owner!==HWCloud.who())return;
                const row=draftRow(v);
                ++pickGeneration;
                selected=row;conditionRows=[];conditionMessage='';
                jump(row.lng,row.lat);
                openSheet('stairs','full');
                el('stage')?.scrollIntoView({block:'center'});
                syncCondition(row);
              };
              const show=document.createElement('button');show.type='button';show.textContent='Show on map';show.className='g';
              show.onclick=()=>{if(shown&&owner===HWCloud.who()){jump(v.lng,v.lat);pick(draftRow(v))}};
              node.append(document.createElement('br'),log,show);
            }
          }
        } catch (e) {
          if (['net','auth','setup','rate'].includes(e.code) || e.status >= 500) break;
          result('submit-result','Could not publish: '+e.message);
          localStorage.removeItem(prefix+v.stop);
        }
      }
    } finally { flushing = false; cache.clear(); controller?.refresh(); }
  }
  function refreshLive() {
    if (!shown || !controller || document.hidden) return;
    if (pending().length) flush();
    else {cache.clear();controller.refresh();}
    updateWeather();
    retryConditions();
  }
  async function photoFor(id) {
    if (!photos.has(id)) {
      if (photos.size >= 32) photos.delete(photos.keys().next().value);
      photos.set(id,rpc('photo',{stop:id},false).then(data =>
        typeof data==='string' && /^[A-Za-z0-9+/]+={0,2}$/.test(data) ? 'data:image/jpeg;base64,'+data : null
      ).catch(()=>{photos.delete(id);return null;}));
    }
    return photos.get(id);
  }

  const el = id => document.getElementById('world-' + id);
  const rpc = (name, body, auth = true) =>
    HWCloud.api('/rest/v1/rpc/hw_' + (['visible','submit'].includes(name)?'world_':'') + 'stairs_' + name, { method: 'POST', body, auth, ms: 8000 });
  const signed = () => !!HWCloud.who();
  const button = (action, label) => '<button type="button" class="g" data-a="' + action + '">' + label + '</button>';
  let pickGeneration=0, overview=[];
  const campusRows = () => HWCampusData.records().filter(HWCampusData.placed)
    .map(row=>({...row,lat:row.latitude,lng:row.longitude,campus:true}));
  const pick = async row => {
    if (!row) return;
    const generation=++pickGeneration;
    const offset=controller?.heartOffset(row) || [0,0];
    controller?.focusStop(row);
    if(row.summary){
      const delta=.0001;
      try{
        const nearby=await rpc('visible',{w:row.lng-delta,s:row.lat-delta,e:row.lng+delta,n:row.lat+delta},false);
        if(generation!==pickGeneration) return;
        row=nearby.find(r=>r.id===row.id);
        if(!row){result('status','This staircase is no longer published.');return;}
      }catch{if(generation===pickGeneration)result('status','Reconnect to load this staircase.');return;}
    }
    sheet = false;
    selected = row;
    conditionRows=[]; conditionMessage='';
    syncCondition(row);
    HWCampusStop.open(row.id, {
      stop: row,
      offset: () => controller?.heartOffset(row) || [0,0],
      enterOffset: offset,
      status: () => row.campus?'':conditionText(row),
      focus: () => [...(el('results')?.children || [])].find(b => b.dataset.stop === row.id)?.focus(),
      log: () => {
        openSheet('stairs','half');
      }
    });
    if (!row.campus && !row.photo && row.has_photo !== false) photoFor(row.id).then(src => {
      if (src && selected === row) { row.photo = src; redraw(); }
    });
  };
  function openSheet(tab,size) {
    if (!selected) return;
    sheet = true;
    workout = tab === 'workout';
    if (size) HWCampusHud.setSize(size);
    redraw();
    el('detail')?.focus({preventScroll:true});
  }
  let redraw, full = false;
  function setFull(on) {
    full = on;
    document.documentElement.classList.toggle('cmp-fs', on);
    redraw();
    el('full')?.focus({preventScroll:true});
  }
  acts.worldfull = () => setFull(!full);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || HWCampusStop.current) return;
    const menu = el('map-menu');
    if (pinning) acts.worldpincancel();
    else if (menu?.open) { menu.open = false; menu.querySelector('summary').focus(); }
    else if (sheet) closeSheet();
    else if (full) setFull(false);
  });


  const levels=['MILD','MODERATE','VIGOROUS'];
  const levelNames=['Mild','Moderate','Vigorous'];
  const level=row=>levels.indexOf(row.campus?row.appCategory:row.intensity);
  const keyFor=row=>row.campus?row.id:'shared:'+row.id;
  let filter='ALL', query='';
  function directory(){
    return '<section class="trail-list" aria-label="Staircase directory"><h3 class="cmplh">'+HWPixel.icon('stairs')+' Stairs in view</h3><p class="mut">Choose Locate to see nearby stairs sorted by distance.</p>'
      +'<input id="world-find" type="search" aria-label="Search stairs in view" placeholder="Search stairs by name" maxlength="100" value="'+esc(query)+'">'
      +'<div class="cmpfilters" role="group" aria-label="Filter staircase list">'+['ALL',...levels,'UNKNOWN','TODAY','VISITED'].map((v,i)=>
        '<button class="g cmpf" type="button" data-a="worldfilter" data-level="'+v+'" aria-pressed="'+(filter===v)+'">'+['All',...levelNames,'Unrated','Today','Visited'][i]+'</button>').join('')+'</div>'
      +'<p id="world-count" class="cmpcount" aria-live="polite"></p><div id="world-results" role="group" aria-label="Staircases in view"></div></section>';
  }
  acts.worldfilter=d=>{
    filter=d.level;
    for(const b of document.querySelectorAll('[data-a="worldfilter"]'))b.setAttribute('aria-pressed',String(b.dataset.level===filter));
    drawList(HWCampusStairs.visits());
  };
  function drawList(visits){
    if(!el('results'))return;
    const rows=results.filter(r=>!r.summary&&String(r.name).toLowerCase().includes(query.trim().toLowerCase())).map(row=>({
      row,item:visits.get(keyFor(row)),rank:level(row),metres:fix?distance(fix,row):null
    })).filter(x=>filter==='ALL'||(filter==='TODAY'?x.item?.today:filter==='VISITED'?!!x.item:(levels[x.rank]||'UNKNOWN')===filter));
    if(fix)rows.sort((a,b)=>a.metres-b.metres);
    const count=el('count');
    if(count)count.textContent=rows.length?('Showing '+Math.min(200,rows.length)+' of '+rows.length+(fix?' · Nearest first · Straight-line distance':'')):query.trim()||filter!=='ALL'?'No matches. Clear the search or choose All.':'No stairs listed here. Zoom in, move the map or add a public staircase.';
    const list=el('results'),focused=document.activeElement?.dataset?.stop;
    list.replaceChildren(...rows.slice(0,200).map(({row,item,rank,metres})=>{
      const b=document.createElement('button');
      b.type='button';b.className='g cmpitem';b.dataset.stop=row.id;
      if(selected?.id===row.id)b.setAttribute('aria-current','true');
      const dist=Number.isFinite(metres)?'<span>'+(metres<1000?Math.round(metres)+' m':(metres/1000).toFixed(1)+' km')+'</span>':'';
      b.innerHTML='<span class="cmpdot '+(rank<0?'nol':'c'+(rank+1))+'" aria-hidden="true">'+(rank<0?'?':rank+1)+'</span>'
        +'<span class="cmpnm">'+esc(row.name)+'</span><span class="cmpmeta"><b>'+(levelNames[rank]||'Unrated')+'</b>'
        +'<span>'+(row.campus?'KMKU':'Community')+'</span>'+dist+HWCampusStairs.badge(item)+'</span>';
      b.onclick=()=>{el('stage')?.scrollIntoView({block:'nearest'});pick(row)};
      return b;
    }));
    if(focused)[...list.children].find(b=>b.dataset.stop===focused)?.focus({preventScroll:true});
  }
  function paint() {
    if (!el('results')) return;
    el('status').textContent = message;
    const failed=message.startsWith('Map unavailable.');
    if(failed)el('status').insertAdjacentHTML('beforeend',button('retryworld','Retry map'));
    el('count').hidden=failed;
    el('tiles').textContent = tileMessage;
    el('location').textContent = locationMessage;
    el('grid-status').textContent = gridMessage;
    syncControls();
    if (scoutRows.length) {
      const remaining=unclaimed(scoutRows);
      if (remaining.length!==scoutRows.length) { scoutRows=remaining; controller?.showScouts(scoutRows); paintScouts(); }
    }
    const visits=HWCampusStairs.visits();
    drawList(visits);
    controller?.show(results.map(row => ({ ...row, visited:visits.has(keyFor(row)) })));
  }

  async function browse(bounds) {
    const generation = ++queryGeneration;
    if (!bounds) {
      const renderOverview=()=>{
        results=[...campusRows(),...overview,...pending().filter(v=>!overview.some(r=>r.id===v.stop)).map(draftRow)];
        paint();
      };
      message = 'Zoom in to find staircase stops in this area.';
      renderOverview();
      try{
        const points=[];
        let cursor=null;
        do{
          const page=await rpc('overview',{after_id:cursor},false);
          if(generation!==queryGeneration || !Array.isArray(page))return;
          points.push(...page.filter(r=>controller?.inMalaysia(r.lng,r.lat)).map(r=>({...r,summary:true})));
          cursor=page.length===500?page[page.length-1].id:null;
        }while(cursor);
        overview=points;renderOverview();
      }catch{/* Local KMKU and offline submissions are still available. */}
      return;
    }
    const key = JSON.stringify(bounds);
    const cached = cache.get(key);
    const { w, s, e, n } = bounds;
    const inView = (lng, lat) => lat >= s && lat <= n && (w <= e ? lng >= w && lng <= e : lng >= w || lng <= e);
    const campus = campusRows().filter(row=>inView(row.lng,row.lat));
    const local = pending().map(draftRow).filter(r => inView(r.lng,r.lat));
    const combine = rows => campus.concat([...new Map([...local,...rows].map(r=>[r.id,r])).values()]);
    let shared = cached?.rows;
    if (!cached || Date.now() - cached.at > 60000) {
      message = 'Looking for shared staircases…';
      // Keep hearts in the overlapping part of the view while the next request runs.
      const retained = (shared ?? results.filter(row => !row.campus && !row.summary && inView(row.lng, row.lat))).slice(0, 200);
      results = combine(retained);
      paint();
      try {
        shared = await rpc('visible', bounds, false);
        if (generation !== queryGeneration) return;
        cache.set(key, { rows:shared, at: Date.now() });
        if (cache.size > 16) cache.delete(cache.keys().next().value);
      } catch (_) {
        if (generation !== queryGeneration) return;
        message = retained.length ? 'Shared service unavailable. Showing earlier results in this view.' :
          'Shared stops are unavailable. Try again, or return to KMKU for campus stops and your history.';
        results = combine(retained);
        paint();
        return;
      }
    }
    message = shared.length > 200 ? 'Showing up to 200 stops. Zoom in for more detail.' :
      shared.length ? shared.length + ' shared stops in view.' : 'No shared stops in this view.';
    results = combine(shared.slice(0,200));
    paint();
  }

  let locationRequest = 0, locator;
  function stopLocating() {
    ++locationRequest;
    fix=null;
    locator?.stop();
    locator = null;
  }
  function rememberFix(value) {
    const previous=fix;fix=value;
    if(previous && distance(previous,value)>=1 && !el('results')?.contains(document.activeElement))drawList(HWCampusStairs.visits());
  }
  async function locate() {
    if (sheet) {sheet=false;redraw();}
    if (!controller) return;
    stopLocating();
    const generation = locationRequest;
    let first = true;
    const next = await HWObsMap.locator({
      adaptive:true,
      onState(state) {
        if (generation !== locationRequest) return;
        if (state === 'error') {
          controller.hideAvatar();
          locationMessage = 'Device location is unavailable. Pan the map or enter coordinates.';
          paint();
        }
      },
      onFix(fix) {
        if (generation !== locationRequest) return;
        rememberFix(fix);
        const lat = Math.max(-85.05,Math.min(85.05,fix.lat));
        if (first) controller.map.jumpTo({center:[fix.lng,lat],zoom:15});
        controller.showAvatar(fix.lng,lat,HWCampus.avatarUrl(),fix);
        if (first) {
          locationMessage = 'Following your location. Drag to look around, or hide your character to stop GPS.';
          paint();
          first = false;
        }
      }
    });
    if (generation !== locationRequest) return;
    locator = next;
    controller.hideAvatar();
    locator.startGps();
  }

  function jump(lng, lat) {
    const menu=el('map-menu');
    if (menu) menu.open=false;
    if (sheet) {sheet=false;document.getElementById('hudsheet')?.remove();}
    if (!controller) return;
    controller.releaseFollow();
    locationMessage = '';
    controller.map.jumpTo({ center: [lng, lat], zoom: 15 });
    paint();
  }

  function form(id, handler) {
    const node = el(id);
    if (!node) return;
    node.onsubmit = async e => {
      e.preventDefault();
      const btn = node.querySelector('[type=submit]');
      btn.disabled = true;
      try { await handler(Object.fromEntries(new FormData(node)), node); }
      finally { btn.disabled = false; }
    };
  }

  function result(id, value) {
    const node = el(id);
    if (node) node.textContent = value;
  }

  async function encodePhoto(file) {
    if (file.size > 20 * 1024 * 1024) throw new Error('Choose a photo under 20 MB.');
    let image;
    try { image = await createImageBitmap(file); }
    catch (_) { throw new Error('Could not open this photo. Try a JPEG, PNG, or WebP image.'); }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(image.width,image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    image.close();
    // Re-encoding removes camera metadata, including GPS coordinates.
    const data = canvas.toDataURL('image/jpeg',0.78).split(',')[1];
    if (!data || data.length > 480000) throw new Error('This photo is too large. Try a smaller image.');
    return data;
  }

  const kmku = {lat:5.3505,lng:100.5385};
  const conditionNames = {verified:'Verified', wet:'Wet / Slippery', closed:'Closed'};
  const knownCondition = tag => Object.prototype.hasOwnProperty.call(conditionNames,tag);
  const conditionDays = {verified:180, wet:1, closed:7};
  let fix, lastPlace, placeQuery='', placeRows=[], placeSerial=0, placeMessage='';
  let forecast, weatherKey='', weatherAt=0, weatherSerial=0, weatherTimer;
  let scoutRows=[], scoutSerial=0, scoutMessage='', pinning=false, satellite=false;
  let sharedTarget, linkMessage='', conditionRows=[], conditionMessage='';
  const uploadingConditions = new Set();
  const idPattern = /^(?:ST\d{2}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
  const validPoint = (lat,lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat)<=85.05 && Math.abs(lng)<=180;
  const distance = (a,b) => HWGps.dist(a.lat,a.lng,b.lat,b.lng);
  const localKey = id => 'hw:stair-condition:'+id;
  function localCondition(id) {
    try {
      const row = JSON.parse(localStorage.getItem(localKey(id)));
      return row && knownCondition(row.tag) && Date.now()-row.at < conditionDays[row.tag]*864e5 ? row : null;
    } catch { return null; }
  }
  function conditionText(row) {
    const local = localCondition(row.id);
    return [...new Set([...conditionRows,local?.tag])].filter(tag=>knownCondition(tag))
      .map(tag=>conditionNames[tag]+(local?.tag===tag && !conditionRows.includes(tag)?' (this device)':' (community)')).join(' · ');
  }
  function paintCondition() {
    if (selected && !selected.campus) {
      const tags=conditionText(selected);
      result('condition',tags || 'No recent community status tags.');
      const heart=document.getElementById('cmpstop-status');
      if (heart) heart.textContent=tags;
      result('condition-result',conditionMessage);
    }
  }
  async function sendCondition(id) {
    const saved=localCondition(id);
    if (!saved?.owner || saved.owner!==HWCloud.who() || uploadingConditions.has(id)) return false;
    uploadingConditions.add(id);
    try {
      await rpc('tag',{stop:id,tag:saved.tag});
      const current=localCondition(id);
      if (current?.at===saved.at && current.owner===saved.owner && current.tag===saved.tag) localStorage.removeItem(localKey(id));
      return true;
    } catch { return false; }
    finally { uploadingConditions.delete(id); }
  }
  async function syncCondition(row) {
    if (!row || row.campus || !navigator.onLine || pending().some(v=>v.stop===row.id)) return;
    const generation=pickGeneration;
    try {
      if (await sendCondition(row.id) && selected===row) conditionMessage='Shared with the community.';
      const tags=await rpc('tags',{stop:row.id},false);
      if (generation!==pickGeneration || selected!==row) return;
      conditionRows=Array.isArray(tags)?tags.filter(tag=>knownCondition(tag)):[];
      paintCondition();
    } catch { if (selected===row) paintCondition(); }
  }
  function retryConditions() {
    if (!navigator.onLine || !signed()) return;
    try {
      const key='hw:stair-condition:';
      const ids=Object.keys(localStorage).filter(k=>k.startsWith(key)).map(k=>k.slice(key.length))
        .filter(id=>idPattern.test(id) && localCondition(id)?.owner===HWCloud.who());
      for (const id of ids.slice(0,8)) {
        if (selected?.id===id) syncCondition(selected);
        else if (!pending().some(v=>v.stop===id)) sendCondition(id);
      }
    } catch {}
  }

  function readLink() {
    const q=new URL(location.href).searchParams, id=q.get('stair');
    const lat=q.get('lat'), lng=q.get('lng');
    const coords=lat?.trim() && lng?.trim() && validPoint(+lat,+lng) ? {lat:+lat,lng:+lng} : null;
    return idPattern.test(id || '') ? {...coords,id} : coords;
  }
  async function openLink() {
    if (!shown || !controller?.ready || !sharedTarget) return;
    const target=sharedTarget;
    const generation=++pickGeneration;
    sharedTarget=null;
    let row=campusRows().find(r=>r.id===target.id?.toUpperCase());
    if (!row && target.id && navigator.onLine) {
      try { row=(await rpc('point',{stop:target.id.toLowerCase()},false))?.[0]; }
      catch { /* Coordinate links can still open the map offline. */ }
    }
    if (!shown || generation!==pickGeneration) return;
    if (row) {
      if (!results.some(r=>r.id===row.id)) { results.push(row); paint(); }
      pick(row);
      return;
    }
    if (!validPoint(target.lat,target.lng)) {
      linkMessage=navigator.onLine?'Shared staircase unavailable.':'Reconnect to open this shared staircase.';
      result('link',linkMessage);
      return;
    }
    fly(target,17);
    const all=[...campusRows(),...results];
    if (navigator.onLine) try {
      const d=.00035;
      const rows=await rpc('visible',{w:target.lng-d,s:target.lat-d,e:target.lng+d,n:target.lat+d},false);
      if (Array.isArray(rows)) all.push(...rows);
    } catch {}
    if (!shown || generation!==pickGeneration) return;
    row=all.filter(r=>distance(r,target)<30).sort((a,b)=>distance(a,target)-distance(b,target))[0];
    if (row) pick(row);
  }
  async function shareStair() {
    if (!selected) return;
    const url=new URL(location.href);
    url.hash=''; url.search='';
    url.searchParams.set('stair',selected.id);
    url.searchParams.set('lat',selected.lat.toFixed(6));
    url.searchParams.set('lng',selected.lng.toFixed(6));
    try {
      await navigator.clipboard.writeText(url.href);
      toast('Stair link copied.');
    } catch {
      const field=document.createElement('input');
      field.type='url'; field.readOnly=true; field.value=url.href;
      field.setAttribute('aria-label','Stair link');
      const parent=document.querySelector('#cmpstop .cmpstopa') || el('detail');
      if (!parent) return;
      parent.querySelector('[aria-label="Stair link"]')?.remove();
      parent.append(field); field.select();
      toast(document.execCommand('copy')?'Stair link copied.':'Copy the selected stair link.');
    }
  }
  acts.worldshare=shareStair;

  function fly(row, zoom=15) {
    controller.releaseFollow();
    const {lng,lat}=row;
    if (HWUI.reduced()) controller.map.jumpTo({center:[lng,lat],zoom});
    else controller.map.flyTo({center:[lng,lat],zoom,duration:850});
  }
  function paintPlaces() {
    result('place-message',placeMessage);
    const list=el('place-results');
    if (!list) return;
    list.replaceChildren(...placeRows.map(row=>{
      const control=document.createElement('button');
      control.type='button'; control.textContent=row.label;
      control.onclick=()=>{
        ++placeSerial;
        placeRows=[]; placeMessage=''; placeQuery=row.label;
        if (el('place-input')) el('place-input').value=placeQuery;
        el('place-input')?.focus({preventScroll:true});
        paintPlaces();
        lastPlace=row;
        if (controller) fly(row);
      };
      return control;
    }));
  }
  async function searchPlaces(query) {
    const generation=++placeSerial;
    placeRows=[]; placeMessage='Searching Malaysia…'; paintPlaces();
    const bias=fix || kmku;
    try {
      const rows=await HWMalaysiaData.places(query,bias.lat,bias.lng);
      if (generation!==placeSerial || !shown) return;
      placeRows=rows;
      placeMessage=rows.length?'':'No Malaysian places found.';
    } catch {
      if (generation!==placeSerial || !shown) return;
      placeMessage=navigator.onLine?'Place search unavailable. Try again shortly.':'Reconnect to search for places.';
    }
    paintPlaces();
  }
  function weatherAdvice(data) {
    const {wx,air,warnings}=data;
    if (wx?.weather_code>=95) return 'Thunderstorm expected · choose indoor stairs';
    if (warnings?.some(row=>row.local)) return 'MET Malaysia warning nearby · choose indoor stairs';
    if (warnings?.length) return 'MET Malaysia alert · check your area before heading out';
    if (air?.us_aqi>=101) return 'Poor air quality · choose a shorter indoor session';
    if (wx?.precipitation>0 || wx?.weather_code>=51) return 'Rain in the area · watch for slippery steps';
    if (wx?.uv>=6) return 'High UV · use shade and bring water';
    if (wx?.temperature_2m>=32) return 'Hot outdoors · take water and rest breaks';
    return '';
  }
  function paintWeather() {
    const readout=el('weather'), pill=el('weather-pill');
    if (!readout || !pill || !forecast) return;
    const {wx,air,warnings}=forecast;
    const values=[Number.isFinite(wx?.temperature_2m)?Math.round(wx.temperature_2m)+'°C':'',
      Number.isFinite(wx?.uv)?'UV '+Math.round(wx.uv):'',
      Number.isFinite(air?.us_aqi)?'US AQI '+Math.round(air.us_aqi):''].filter(Boolean);
    const advice=weatherAdvice(forecast);
    pill.textContent=[...values,advice].filter(Boolean).join(' · ') || 'Map weather unavailable';
    readout.replaceChildren();
    const line=document.createElement('p');
    line.textContent=(forecast.campus?'KMKU':'Map area')+' · Open-Meteo estimates'+
      (wx?.stale || air?.stale?' · Earlier reading':'')+(Number.isFinite(wx?.precipitation)?' · Rain '+wx.precipitation+' mm':'');
    readout.append(line);
    if (warnings?.length) {
      const row=warnings.find(r=>r.local) || warnings[0], warning=document.createElement('p');
      warning.textContent=row.heading_en || row.warning_issue?.title_en || 'Official weather warning';
      readout.append(warning);
      if (row.local && row.text_en) {
        const areas=document.createElement('p');
        areas.textContent=row.text_en.slice(0,550);
        readout.append(areas);
      }
    }
    const link=document.createElement('a');
    link.href='https://www.met.gov.my/en/forecast/weather/warning/';
    link.target='_blank'; link.rel='noopener noreferrer';
    link.textContent='MET Malaysia warnings';
    readout.append(link);
  }
  async function updateWeather() {
    if (!shown || !controller?.ready || document.hidden || pinning) return;
    const center=controller.map.getCenter().wrap();
    const campus=controller.map.getZoom()<8 || !controller.inMalaysia(center.lng,center.lat);
    const {lat,lng}=campus?kmku:center;
    const key=[lat.toFixed(2),lng.toFixed(2),campus].join(',');
    if (weatherKey===key && Date.now()-weatherAt<15*60000) return;
    weatherKey=key; weatherAt=Date.now();
    const generation=++weatherSerial;
    try {
      const data=await HWMalaysiaData.weather(lat,lng);
      if (generation!==weatherSerial || !shown) return;
      const place=lastPlace && distance(lastPlace,center)<10000 ? lastPlace.district : '';
      const district=campus || distance(center,kmku)<12000 ? 'Kulim' : place;
      const words=text=>String(text || '').toLowerCase().replace(/[^\p{L}]+/gu,' ').trim();
      const warnings=data.warnings?.map(row=>({...row,local:!!district &&
        (' '+words(row.text_en)+' ').includes(' '+words(district)+' ')}));
      forecast={...data,warnings,campus};
      const hazeLevel=data.air?.us_aqi>=151?4:data.air?.us_aqi>=101?3:0;
      controller.setWeather(campus && controller.map.getZoom()<7?null:{wx:data.wx,hazeLevel,lat,lng});
      paintWeather();
    } catch { if (generation===weatherSerial) result('weather-pill','Map weather unavailable'); }
  }
  function scheduleWeather() {
    clearTimeout(weatherTimer);
    weatherTimer=setTimeout(updateWeather,650);
  }

  function pinCoordinates(point) {
    const form=el('submit');
    if (!form || !point || !validPoint(point.lat,point.lng)) return;
    form.elements.lat.value=point.lat.toFixed(6);
    form.elements.lng.value=point.lng.toFixed(6);
    result('elevation','');
  }
  function setPinning(on) {
    if (on===pinning || (on && (!controller?.ready || !el('submit-panel')?.open))) return;
    if (on) {
      HWCampusStop.clearWorld();
      el('stage')?.querySelector('#cmpstop')?.remove();
      sheet=false; document.getElementById('hudsheet')?.remove();
      const lat=el('submit').elements.lat.valueAsNumber, lng=el('submit').elements.lng.valueAsNumber;
      if (validPoint(lat,lng)) controller.map.jumpTo({center:[lng,lat]});
    }
    pinning=on;
    if (!on) satellite=false;
    controller?.pinMode(on);
    paintPin();
  }
  function paintPin() {
    if (el('pin-controls')) el('pin-controls').hidden=!pinning;
    el('stage')?.classList.toggle('world-pinning',pinning);
    el('satellite')?.setAttribute('aria-pressed',String(satellite));
  }
  acts.worldpin=()=>{
    if(!controller?.ready)return result('submit-result','Map unavailable. Enter coordinates or try again when the map loads.');
    setPinning(true);
    if (pinning) el('stage')?.scrollIntoView({block:'center'});
  };
  acts.worldsatellite=()=>{
    if (!pinning) return;
    if (!navigator.onLine && !satellite) return result('pin-status','Reconnect to use satellite imagery.');
    satellite=!satellite;
    result('pin-status','');
    controller?.setSatellite(satellite);
    paintPin();
  };
  function finishPin(point) {
    if (!pinning) return;
    pinCoordinates(point);
    setPinning(false);
    el('submit-panel')?.scrollIntoView({block:'start'});
    result('submit-result','');
    advance(2);
  }
  acts.worldpincenter=()=>finishPin(controller?.map.getCenter().wrap());
  acts.worldpincancel=()=>{ setPinning(false); el('submit-panel')?.scrollIntoView({block:'start'}); };
  acts.worldelevation=async()=>{
    const form=el('submit');
    const lat=form?.elements.lat.valueAsNumber, lng=form?.elements.lng.valueAsNumber;
    if (!validPoint(lat,lng)) return result('elevation','Choose valid coordinates first.');
    result('elevation','Checking estimated terrain…');
    try {
      const h=await HWMalaysiaData.elevation(lat,lng);
      if (form.elements.lat.valueAsNumber===lat && form.elements.lng.valueAsNumber===lng)
        result('elevation',h.metres+' m above sea level · nearby terrain slope about '+h.degrees+'° (Open-Meteo estimate). Measure the staircase angle separately.');
    } catch { result('elevation','Terrain estimate unavailable. You can continue with your own measurements.'); }
  };

  function unclaimed(rows) {
    const known=[...campusRows(),...results,...overview,...pending().map(draftRow)];
    return rows.filter(row=>!known.some(stop=>distance(row,stop)<20 ||
      row.geometry.some(p=>distance({lat:p.lat,lng:p.lon},stop)<15)));
  }
  function paintScouts() {
    result('scout-status',scoutMessage);
    const list=el('scouts');
    if (!list) return;
    list.replaceChildren(...scoutRows.map(row=>{
      const control=document.createElement('button');
      control.type='button'; control.className='g';
      control.textContent='Unclaimed Stair'+(row.name?' · '+row.name:'');
      control.onclick=()=>claimScout(row);
      return control;
    }));
  }
  function claimScout(row) {
    if (!row) return;
    fly(row,17);
    if (!signed()) return acts.worldadd();
    if (full) setFull(false);
    const panel=el('submit-panel') || submissionPanel, form=panel?.querySelector('form');
    if (!form) return;
    panel.open=true;
    advance(1);form.querySelector('details').open=true;
    form.elements.lat.value=row.lat.toFixed(6); form.elements.lng.value=row.lng.toFixed(6);
    form.elements.name.value=row.name.slice(0,100); form.elements.steps.value=row.steps ?? ''; form.elements.angle.value=row.angle ?? '';
    for (const input of form.querySelectorAll('input[type=file]')) input.value='';
    form.elements.notes.value=''; form.elements.intensity.value='';
    result('submit-result','Coordinates and available OpenStreetMap tags filled in. Check the entrance and confirm the measurements before publishing.');
    requestAnimationFrame(()=>{panel.scrollIntoView({block:'start'});form.elements.lat.focus({preventScroll:true});});
  }
  acts.worldscout=async()=>{
    if (!controller?.ready) return;
    const button=el('scout-button');
    if (button?.disabled) return;
    const center=controller.map.getCenter().wrap();
    const origin=fix && Date.now()-fix.time<90000 && fix.accuracy<=80 ? fix : center;
    if (origin===center && controller.map.getZoom()<13) {
      scoutMessage='Zoom in or use your location to choose a nearby area.'; paintScouts(); return;
    }
    const generation=++scoutSerial;
    scoutMessage='Looking for public stairs within 500 m…'; paintScouts();
    if (button) button.disabled=true;
    try {
      const rows=await HWMalaysiaData.scouts(origin.lat,origin.lng,controller.inMalaysia(origin.lng,origin.lat));
      if (!shown || generation!==scoutSerial) return;
      let shared=[];
      const d=.006;
      try {
        shared=await rpc('visible',{w:origin.lng-d,s:origin.lat-d,e:origin.lng+d,n:origin.lat+d},false);
      } catch {}
      if (!shown || generation!==scoutSerial) return;
      scoutRows=unclaimed(rows).filter(row=>!Array.isArray(shared) || !shared.some(stop=>distance(row,stop)<20 ||
        row.geometry.some(p=>distance({lat:p.lat,lng:p.lon},stop)<15))).slice(0,30);
      controller.showScouts(scoutRows);
      if (scoutRows.length && (controller.map.getZoom()<15 || distance(center,origin)>500)) fly(origin);
      scoutMessage=scoutRows.length?scoutRows.length+' unclaimed stairs · OpenStreetMap':'No unclaimed stairs found nearby.';
    } catch (error) {
      if (generation!==scoutSerial) return;
      scoutMessage=!navigator.onLine?'Reconnect to scout nearby stairs.':
        error.message.startsWith('Wait')?error.message:'OpenStreetMap scouting is temporarily unavailable.';
    } finally { if (button) button.disabled=false; if (generation===scoutSerial) paintScouts(); }
  };
  function reveal(panel){
    if(!panel)return;
    if(panel.tagName==='DETAILS')panel.open=true;
    panel.scrollIntoView({block:'start'});
  }
  acts.worldlist=()=>reveal(el('find')?.closest('section'));
  acts.worldadd=()=>{
    if(full)setFull(false);
    reveal(el('submit-panel')||el('sign'));
  };
  acts.worldsignin=()=>HWAccount.open(()=>{
    if(!shown||!signed())return;
    redraw();
    requestAnimationFrame(()=>{if(shown)acts.worldadd()});
  });
  acts.worldnearby=()=>{
    if (el('map-menu')) el('map-menu').open=false;
    if (full) setFull(false);
    el('tools').open=true;const panel=el('nearby');
    if (panel) { panel.open=true; panel.scrollIntoView({block:'nearest'}); }
  };

  let advance; acts.retryworld=()=>{host?.remove();host=null;message='';redraw()};
  function bind() {
    advance ||= HWCampusStairs.wizard(el,result,distance,()=>results,pinCoordinates);
    el('directory-search').onsubmit=e=>{e.preventDefault();catalog(false,e.target.querySelector('input').value.trim())};
    el('find').oninput=e=>{query=e.target.value;drawList(HWCampusStairs.visits())};
    const search=el('place');
    if (search) {
      const input=el('place-input');
      input.oninput=()=>{
        placeQuery=input.value; ++placeSerial;
        placeRows=[]; placeMessage=''; paintPlaces();
      };
      search.onsubmit=e=>{ e.preventDefault(); if (input.value.trim().length>=2) searchPlaces(input.value); };
    }
    const panel=el('submit-panel');
    if (panel) panel.ontoggle=()=>{ if (!panel.open && pinning) setPinning(false); };
    form('condition-form',async v=>{
      if (!selected || selected.campus || !knownCondition(v.tag)) return;
      const row=selected;
      try {
        localStorage.setItem(localKey(row.id),JSON.stringify({tag:v.tag,at:Date.now(),owner:HWCloud.who() || null}));
        conditionMessage=signed()?'Saved on this device. Waiting to sync.':'Saved on this device.';
        paintCondition();
        await syncCondition(row);
      } catch { result('condition-result','Could not save the status on this device.'); }
    });

    form('quest',async v=>{
      if(!controller) return;
      routeRequest?.abort();
      const request=routeRequest=new AbortController();
      const timer=setTimeout(()=>request.abort(),27000);
      try {
        routeMessage='Looking for a walking loop…';
        result('quest-result',routeMessage);
        const next=await controller.loop(Number(v.km),request.signal);
        if(request.signal.aborted || !controller) return;
        route=next;controller.showLoop(route);
        routeMessage=(route.distance/1000).toFixed(2)+' km walking route · '+(route.ascent==null?'Elevation unavailable':Math.round(route.ascent)+' m estimated ascent');
        el('track').hidden=false;
      } catch(e){if(routeRequest===request) routeMessage=e.name==='AbortError'?'Walking route request timed out.':e.message;}
      finally{clearTimeout(timer);if(routeRequest===request)result('quest-result',routeMessage);}
    });
    form('jump', values => jump(+values.lng, +values.lat));
    const upload = el('submit');
    if (upload) for (const input of upload.querySelectorAll('input[type=file]')) {
      input.onchange = () => {
        if (!input.files.length) return;
        for (const other of upload.querySelectorAll('input[type=file]')) if (other !== input) other.value = '';
      };
    }
    form('submit', async (v, node) => {
      if(node.dataset.step!=='3'){advance(node.dataset.step==='2'?3:2);return}
      if(node.dataset.busy)return;
      node.dataset.busy='1';
      try {
        v.name=v.name.trim();
        if(v.name.length<3)return result('submit-result','Enter a staircase name of at least three characters.');
        if(!signed())return result('submit-result','Sign in again before publishing.');
        if (HWCampus.points().some(p => HWGps.dist(+v.lat,+v.lng,p.lat,p.lng) < 12)) {
          result('submit-result', 'There is already a KMKU stop within 12 metres.');
          return;
        }
        const file = [v.camera,v.picture].find(item => item?.size);
        let photo;
        if (file) {
          try { photo = await encodePhoto(file); }
          catch (e) { result('submit-result',e.message); return; }
        }
        const draft = { stop:crypto.randomUUID(), photo:photo || null, label:v.name, details:v.notes,
          count_steps:v.steps === '' ? null : +v.steps, lng:+v.lng, lat:+v.lat,
          intensity:v.intensity || null, angle:v.angle === '' ? null : +v.angle };
        localStorage.setItem(queuePrefix()+draft.stop,JSON.stringify(draft));
        results.push(draftRow(draft));
        paint();
        jump(draft.lng,draft.lat);
        node.reset();advance(1);
        result('submit-result','Saved on this device. Waiting to publish.');
        await flush();
        el('submit-result')?.scrollIntoView({block:'center'});
      } catch (e) { result('submit-result',e.name==='QuotaExceededError'?'Device storage is full. Try a smaller photo.':e.message); } finally {delete node.dataset.busy}
    });
    form('report', async v => {
      try {
        await rpc('report', { stop: selected.id, problem: v.reason });
        result('report-result', 'Report received for review.');
      } catch (_) { result('report-result', 'Could not send the report. Check your connection and sign-in.'); }
    });
  }

  async function mount(load, repaint) {
    redraw = repaint;
    const slot = el('slot');
    if (!slot) return;
    shown=true;
    const nextPanel=el('submit-panel');
    if (nextPanel && submissionPanel && nextPanel!==submissionPanel) nextPanel.replaceWith(submissionPanel);
    else submissionPanel=nextPanel;
    bind();
    paintPlaces(); paintWeather(); paintPin(); paintScouts(); paintCondition();
    if (host) {
      if (host.parentNode !== slot) slot.append(host);
      controller?.setActive(true);
      document.documentElement.classList.toggle('cmp-fs', full);
      // MapLibre already observes container-size changes. A dialog redraw does not resize the map.
      paint(); scheduleWeather(); openLink();
      return;
    }
    host = document.createElement('div');
    host.className = 'cmpmap';
    slot.append(host);
    const container = host, generation = ++loadGeneration;
    try {
      const library = await load();
      if (generation !== loadGeneration) return;
      const next = await library.world({ container, browse, select: pick, photoFor, selectScout:claimScout, pinAt:finishPin,
        pinError(){satellite=false;paintPin();result('pin-status','Satellite imagery unavailable. You can still place a pin on the standard map.');},
        explorationStatus(msg){progress=msg;result('explored',msg);}, basemap: msg => {
        if (generation === loadGeneration) { tileMessage = msg; result('tiles', msg); }
      }, gridStatus: msg => {
        if (generation === loadGeneration && msg !== gridMessage) {
          gridMessage = msg;
          result('grid-status', msg);
        }
      } });
      if (generation !== loadGeneration) { next.destroy(); return; }
      controller = next;
      next.map.on('moveend',scheduleWeather);
      next.map.on('style.load',()=>{scheduleWeather();openLink();});
      scheduleWeather(); openLink();
      next.setActive(shown);
      unsubscribe = HWCloud.watchStairs(refreshLive);
      refreshTimer = setInterval(refreshLive,15000);
      window.addEventListener('online',refreshLive);
      document.addEventListener('visibilitychange',refreshLive);
      if (shown && pending().length) flush();
      if (shown) retryConditions();
      document.documentElement.classList.toggle('cmp-fs', shown && full);

    } catch (_) {
      if (generation !== loadGeneration) return;
      message = 'Map unavailable. Check your connection or try Explore stairs.';
      paint();
    }
  }

  function coordinate(label, name, max) {
    return '<label>' + label + '<input name="' + name + '" type="number" step="any" required min="-'+max+'" max="'+max+'"></label>';
  }
  const coords = () => coordinate('Latitude','lat',85.05) + coordinate('Longitude','lng',180);
  const status = id => '<p id="world-' + id + '" role="status"></p>';
  const mapIcons = {
    globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    grid:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
    locate:'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
    character:'<circle cx="12" cy="7" r="3"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/>',
    refresh:'<path d="M20 10a8 8 0 1 0-1.5 7M20 4v6h-6"/>',
    expand:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
    campus:'<path d="m3 9 9-5 9 5-9 5-9-5Zm4 3v5c3 2 7 2 10 0v-5m4-3v7"/>'
  };
  function mapIcon(name) {
    return '<svg viewBox="0 0 24 24" class="cmpsv2" aria-hidden="true" focusable="false">'+mapIcons[name]+'</svg>';
  }
  function viewButton(action, label, pressed) {
    return '<button type="button" class="cmpmode" data-a="'+action+'" aria-pressed="'+pressed+'">'+label+'</button>';
  }
  function worldToolbar() {
    return '<div class="world-toolbar">'
      + '<div class="world-quick-actions">'+button('worldlocate','Locate')+'<button type="button" data-a="worldadd">+ Add stairs</button></div>'
      + '<div class="world-view-actions" role="group" aria-label="Map view">'

      + '<div class="cmpmodes world-modes">'+viewButton('world2d','2D',!view3D)+viewButton('world3d','3D',view3D)+'</div></div></div>';
  }
  function syncControls() {
    for (const [action, pressed] of [['world3d',view3D], ['world2d',!view3D], ['worldgrid',gridOn]]) {
      for (const control of document.querySelectorAll('.world-stairs [data-a="' + action + '"]')) {
        control.setAttribute('aria-pressed', pressed);
      }
    }
  }
  function mapMenu() {
    const pressed = on => ' aria-pressed="'+on+'"';
    const controls = [
      ['worldoverview','World overview','World overview',mapIcon('globe')],
      ['world3d','3D view','Tilt in 3D','3D',pressed(view3D)],
      ['world2d','2D view','Flatten to 2D','2D',pressed(!view3D)],
      ['worldgrid','Tile grid','Tile grid',mapIcon('grid'),pressed(gridOn)],
      ['worldnearby','Nearby stairs','Nearby stair and wellness check-in',mapIcon('locate')],
      ['worldhideavatar','Hide character','Hide character',mapIcon('character')],
      ['worldrefresh','Refresh stops','Refresh map stops',mapIcon('refresh')],
      ['worldfull','Fullscreen',full?'Exit fullscreen':'Enter fullscreen',mapIcon('expand')],
      ['cmpkmku','KMKU campus','Open KMKU campus',mapIcon('campus')]
    ];
    return '<details class="world-map-menu" id="world-map-menu">'
      + '<summary class="hudbtn" aria-label="HealthWiz map menu"><img src="assets/icons/icon-192.png" alt="" width="56" height="56"></summary>'
      + '<div class="world-menu-panel" role="group" aria-label="Map controls"><strong>Map controls</strong>'
      + '<div class="cmpmodes" role="group" aria-label="Map style">'+['fantasy','realistic'].map(m =>
        '<button type="button" class="cmpmode" data-a="worldlook" data-m="'+m+'" aria-pressed="'+(HWCampus.state.mode === m)+'">'+(m === 'fantasy'?'Fantasy':'Realistic')+'</button>').join('')+'</div>'
      + HWCampusHud.actionGrid(controls)
      + '<ul class="world-key" aria-label="Stair intensity"><li><i class="cmplg m1"></i>Mild</li><li><i class="cmplg m2"></i>Moderate</li><li><i class="cmplg m3"></i>Vigorous</li><li><i class="cmplg"></i>Unrated</li></ul></div></details>';
  }
  function html() {
    const stop = selected;
    const intensity = {MILD:'Mild',MODERATE:'Moderate',VIGOROUS:'Vigorous'}[stop?.intensity];
    const details = !sheet || !stop ? '' : stop.campus ? HWCampus.details(stop,workout?'workout':'stairs') : '<section class="card" id="world-detail" tabindex="-1"><h3>'+esc(stop.name)+'</h3>'
      + '<p>Community staircase · '+(intensity ? intensity+' (community rating)' : 'Unrated')+' · '+(stop.steps == null ? 'Step count unavailable' : stop.steps+' community-reported steps')+'</p>'
      + (stop.angle!=null ? '<p>Inclination '+esc(stop.angle)+'° (community-reported)</p>' : '')
      + HWCampusStairs.record(keyFor(stop))
      + (stop.photo ? '<img class="world-preview" alt="Staircase preview" src="'+esc(stop.photo)+'">' : '')
      + (workout?'':HWCampus.preview(stop))
      + HWStairs.logPanel(null, workout ? 'workout' : 'casual', { ...stop, id:'shared:'+stop.id, shared:true, cat:stop.angle==null?null:HWStairs.bandOf(stop.angle) })
      + status('condition') + '<form id="world-condition-form"><label>Stair status<select name="tag">'+Object.entries(conditionNames).map(([tag,label])=>'<option value="'+tag+'">'+label+'</option>').join('')+'</select></label><button type="submit">Save status</button></form>'+status('condition-result')
      + (stop.notes ? '<p>'+esc(stop.notes)+'</p>' : '')
      + '<p>'+HWCampusData.activity('shared:'+stop.id).sessions+' saved sessions here</p>'

      + (signed() ? '<form id="world-report"><label>Report a problem<select name="reason"><option value="incorrect">Incorrect details</option><option value="inaccessible">Inaccessible staircase</option></select></label><button type="submit">Send report</button></form>'+status('report-result') : '<p>Sign in from Settings to report a stop.</p>')+'</section>';
    return '<div class="card cmpcard world-stairs">'+HWCampusStairs.nav(true)
      + '<div class="world-info"><form id="world-place" role="search"><input id="world-place-input" aria-label="Find a Malaysian place" placeholder="Place in Malaysia" type="search" required minlength="2" maxlength="100" value="'+esc(placeQuery)+'"><button type="submit">Search</button></form></div>'
      + '<div id="world-place-results" class="world-place-results" role="group" aria-label="Place search results"></div>'+status('place-message')
      + '<form id="world-directory-search"><input type="search" required maxlength="100" placeholder="Stairs worldwide" aria-label="Search community stairs worldwide"><button type="submit" class="g">Find</button></form>'+worldToolbar()+catalogHTML()
      + '<div class="cmpstage'+(full?' cmpfull':'')+'" id="world-stage"><button type="button" class="cmpctl cmpfsb world-full" data-a="worldfull" id="world-full" aria-pressed="'+full+'" aria-label="'+(full?'Leave full screen':'Full screen map')+'">'+HWPixel.icon('expand')+'</button><div class="cmpslot" id="world-slot" aria-label="World staircase map"></div>'+status('grid-status')+'<div id="world-pin-controls" hidden><span class="world-crosshair" aria-hidden="true"></span><div class="world-pin-tools">'+button('worldpincenter','Confirm pin')+'<button type="button" class="g" data-a="worldsatellite" id="world-satellite" aria-pressed="false">Satellite view</button>'+button('worldpincancel','Cancel')+status('pin-status')+'</div></div>'+mapMenu()+(sheet?HWCampusHud.sheet(workout?'workout':'stairs',details):'')+HWCampusStop.html(true)+'</div>'
      + status('location')+status('tiles')+status('status')
      + directory()
      + '<details id="world-tools"><summary>More tools · Weather, quests &amp; coordinates</summary><details class="world-weather"><summary id="world-weather-pill">Map weather</summary><div id="world-weather" class="world-weather-data"></div></details>'+button('worldoverview','World overview')+'<p id="world-explored">'+esc(progress)+'</p>'
      + '<details><summary>Walking and jogging quests</summary><p>Use your location to explore. Visited cells are saved with your progress. Generating a loop sends the start and nearby waypoints to the public OSM walking router.</p><form id="world-quest"><label>Target distance<select name="km"><option value="1">1 km</option><option value="3">3 km</option><option value="5">5 km</option></select></label><button type="submit">Generate loop</button></form><p id="world-quest-result" role="status">'+esc(routeMessage)+'</p><button id="world-track" '+(route?'':'hidden')+' data-a="worldtrack">Track this loop</button>'+HWVoiceCoach.control()+'</details>'
      + '<p id="world-link" role="status">'+esc(linkMessage)+'</p>'
      + '<details id="world-nearby"><summary>Find nearby stairs</summary><p>Check Stair list for existing pins. To find unmapped stairs, search within 500 m of your location or the map centre. This sends that search area to an OpenStreetMap service.</p>'+button('worldlocate','Use my location')+'<button type="button" class="g" id="world-scout-button" data-a="worldscout">Search OpenStreetMap</button>'+status('scout-status')+'<div class="world-place-results" id="world-scouts"></div></details>'
      + '<details><summary>Go to coordinates</summary><form id="world-jump">'+coords()+'<button type="submit">Go to location</button></form></details></details>'
      + (signed() ? '<details id="world-submit-panel"><summary>Add public stairs</summary><p>Only add stairs open to everyone. The location, name, notes and photo will be public. Avoid homes and private entrances.</p><form id="world-submit" novalidate data-step="1"><p role="status" id="world-progress">1 of 3 · Location</p><section data-step="1"><p>Move the map until the crosshair is at the bottom of the stairs. Confirm the pin or enter coordinates.</p>'
        + button('worldgpspin','Use GPS')+button('worldpin','Choose on map')+button('worldcenter','Use map centre')+coords()+button('worldelevation','Check terrain elevation')+status('elevation')
        + button('worldnext','Continue to details')+'</section><section data-step="2" hidden><label>Staircase name<input placeholder="e.g. North park entrance" name="name" required minlength="3" maxlength="100"></label><details><summary>Optional details and photo</summary><label>Number of steps (optional)<input name="steps" type="number" min="1" max="1000"></label>'
        + '<label>Inclination angle (°, optional)<input name="angle" type="number" step="any" min="0.01" max="89.99"></label><details><summary aria-label="How to measure stair angle and count steps">?</summary><strong>Quick 5-step average</strong><ol><li>Measure vertical rise and horizontal run across five typical steps.</li><li>Divide both by five. Angle in degrees = atan(average rise / average run) × 180 / π. Or lay a phone level along a straightedge across the step nosings.</li></ol><strong>Full staircase count</strong><ol><li>Count every step from bottom to top.</li><li>Multiply the count by one step’s rise, or measure floor-to-floor height. Measure the total horizontal run along the flights.</li><li>Angle in degrees = atan(total rise / total run) × 180 / π. Use the same units for both lengths.</li></ol></details>'
        + '<label>Intensity (optional)<select name="intensity"><option value="">Unrated</option><option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="VIGOROUS">Vigorous</option></select></label><fieldset><legend>Photo of the staircase (optional)</legend><p>The photo will appear on the public heart. Choose a photo without people or personal details.</p><label>Take a photo<input type="file" name="camera" accept="image/*" capture="environment"></label><label>Choose a photo<input type="file" name="picture" accept="image/*"></label></fieldset><label>Public access notes (optional)<textarea name="notes" maxlength="500"></textarea></label></details>'+button('worldback','Back to location')+button('worldreview','Review staircase')+'</section><section data-step="3" hidden><div id="world-review"></div>'+button('worldeditdetails','Edit details')+'<p>Publishing adds a public pin. Log your climb separately.</p><button type="submit">Publish staircase</button></section></form>'
        + status('submit-result')+'</details>' : '<details id="world-sign"><summary>Add public stairs</summary><p>Sign in to publish a staircase. Its location, name, photo and notes will be public. You can log a climb at an existing pin without signing in.</p>'+button('worldsignin','Sign in to add stairs')+button('worldlist','Choose existing stairs')+'</details>')+'</div>';
  }
  function catalogHTML(){
    return '<div class="trail-tabs">'+button('worldlist','On map')+button('worldcommunity','Explore stairs')+button('worldmine','My stairs')+'</div>'+
      '<section id="world-catalog" hidden style="padding:10px;border:1px solid var(--ln);border-radius:12px;margin-bottom:10px;scroll-margin-top:12px"></section>';
  }
  let catalogGeneration=0;
  async function catalog(mine=false,q='',page=0,notice=''){
    const panel=el('catalog'),seq=++catalogGeneration,user=HWCloud.who();
    if(!panel)return;
    const alive=()=>panel.isConnected&&seq===catalogGeneration&&user===HWCloud.who();
    panel.hidden=false;
    panel.innerHTML='<div class="row"><b>'+(mine?'My stairs':'Community stairs')+'</b><button type="button" class="g">Close</button></div><p class="mut">'+(mine?'Stairs you added. For climbs, open My Activity.':'Published stairs from all areas, including your own. Newest first.')+'</p><div role="status"></div>';
    panel.querySelector('button').onclick=()=>{catalogGeneration++;panel.replaceChildren();panel.hidden=true};
    const msg=panel.querySelector('[role=status]');
    const btn=(parent,label,fn)=>{const b=document.createElement('button');b.type='button';b.className='g';b.textContent=label;b.onclick=fn;parent.append(b);return b};
    reveal(panel);
    if(mine&&!user){
      msg.textContent='Sign in to view or edit stairs you added.';
      btn(panel,'Sign in',()=>HWAccount.open(()=>requestAnimationFrame(()=>{if(shown)catalog(true)})));
      return;
    }
    const form=document.createElement('form');
    form.innerHTML='<label>Search by name<input type="search" maxlength="100" name="term" placeholder="Staircase name"></label><button type="submit">Search</button>';
    form.elements.term.value=q;
    form.onsubmit=e=>{e.preventDefault();catalog(mine,form.elements.term.value.trim())};
    panel.append(form);
    if(q)btn(panel,'Clear search',()=>catalog(mine));
    msg.textContent='Loading stairs…';
    let rows;
    try{rows=await rpc('catalog',{own_only:mine,search_text:q,page_no:page},!!user);if(!Array.isArray(rows))throw Error()}
    catch{if(alive()){msg.textContent='Could not load stairs. Check your connection.';btn(panel,'Retry',()=>catalog(mine,q,page))}return}
    if(!alive())return;
    msg.textContent=notice||(rows.length?'Page '+(page+1):q?'No matching stairs.':mine?'No submissions yet.':'No published stairs yet.');
    const list=document.createElement('div');list.style.cssText='max-height:48vh;overflow:auto;overscroll-behavior:contain';panel.append(list);
    const visited=HWCampusStairs.visits(),origin=fix||controller?.map.getCenter().wrap();
    const filters=document.createElement('div');list.before(filters);
    filters.innerHTML='<small>Filter this page</small><div class="row"><select aria-label="Order"><option>Newest</option><option>Nearest</option></select><select aria-label="Intensity"><option value="">Any intensity</option><option>MILD</option><option>MODERATE</option><option>VIGOROUS</option><option>UNKNOWN</option></select><select aria-label="Visits"><option>All</option><option>Visited</option><option>Unvisited</option></select></div><small role="status"></small>';
    const original=[];
    filters.onchange=()=>{
      const [order,rank,seen]=Array.from(filters.querySelectorAll('select'),s=>s.value);
      const cards=original.slice();if(order==='Nearest')cards.sort((a,b)=>a.dataset.metres-b.dataset.metres);
      let count=0;
      for(const c of cards){
        c.hidden=!!((rank&&c.dataset.rank!==rank)||(seen!=='All'&&visited.has('shared:'+c.dataset.id)!==(seen==='Visited')));
        if(!c.hidden)count++;list.append(c);
      }
      filters.lastChild.textContent=count+' matches on this page';list.scrollTop=0;
    };
    for(const row of rows.slice(0,20)){
      original.push(document.createElement('article'));

      const card=original[original.length-1];list.append(card);card.style.cssText='padding:12px 0;border-top:1px solid var(--ln);overflow-wrap:anywhere';
      const title=document.createElement('strong'),info=document.createElement('p'),actions=document.createElement('div');
      title.textContent=row.name;
      card.dataset.id=row.id;card.dataset.rank=row.intensity||'UNKNOWN';
      card.dataset.metres=origin?distance(origin,row):Infinity;
      if(row.has_photo!==false&&row.status==='approved'){
        const img=document.createElement('img');img.alt='';img.hidden=true;card.append(img);
        const obs=new IntersectionObserver(entries=>{if(entries[0].isIntersecting){
          obs.disconnect();if(alive())photoFor(row.id).then(src=>{if(src&&alive()){img.src=src;img.hidden=false}}).catch(()=>{});
        }});
        obs.observe(card);
      }
      info.textContent=[row.owned?'Yours':'Community',row.status,row.steps?row.steps+' steps':'Steps unknown',row.intensity,origin?HWCampusStairs.distanceLabel(+card.dataset.metres)+(fix?' from you':' from map centre'):'',visited.has('shared:'+row.id)?'Visited':''].filter(Boolean).join(' · ');
      card.append(title,info,actions);actions.className='row';
      if(row.status==='approved')for(const label of ['Show on map','Log climb'])btn(actions,label,async()=>{
        if(!controller?.ready){msg.textContent='Map not ready yet. Try again shortly.';return}
        try{
          const point=(await rpc('point',{stop:row.id},false))?.[0];
          if(!alive())return;
          if(!point)throw Error();
          fly(point,18);if(label==='Log climb'){await pick(point);document.getElementById('trail-c')?.focus({preventScroll:true});return}el('stage')?.scrollIntoView({block:'nearest'});await pick(point);
        }catch{if(alive())msg.textContent='Could not open this pin. Refresh the list.'}
      });
      if(!user||!row.owned||row.status==='rejected')continue;
      btn(actions,'Edit',()=>{
        if(!alive()||card.querySelector('form'))return;
        const edit=document.createElement('form');card.append(edit);
        edit.innerHTML='<label>Name<input required minlength="3" maxlength="100" name="label"></label><label>Notes<textarea name="details" maxlength="500"></textarea></label><label>Steps<input type="number" min="1" max="1000" name="count_steps"></label><label>Intensity<select name="difficulty"><option value="">Unrated</option><option>MILD</option><option>MODERATE</option><option>VIGOROUS</option></select></label><label>Angle (°)<input type="number" min="0.01" max="89.99" step="any" name="slope"></label><details><summary>Correct entrance coordinates</summary><label>Latitude<input required type="number" min="-85.05" max="85.05" step="any" name="y"></label><label>Longitude<input required type="number" min="-180" max="180" step="any" name="x"></label></details><p>Approved changes are public. Photo and climb history stay unchanged.</p><p role="alert"></p><button type="submit">Save changes</button>';
        const fields={label:row.name,details:row.notes,count_steps:row.steps,difficulty:row.intensity,slope:row.angle,x:row.lng,y:row.lat};
        for(const [k,v] of Object.entries(fields))edit.elements[k].value=v??'';
        const save=edit.querySelector('button'),error=edit.querySelector('[role=alert]');
        const cancel=btn(edit,'Cancel',()=>edit.remove());
        edit.elements.label.focus();
        edit.onsubmit=async e=>{
          e.preventDefault();if(save.disabled||!alive())return;
          const v=Object.fromEntries(new FormData(edit));
          v.label=v.label.trim();if(v.label.length<3){error.textContent='Enter at least three characters.';return}
          for(const k of ['x','y','count_steps','slope'])v[k]=v[k]===''?null:Number(v[k]);
          v.difficulty=v.difficulty||null;
          if((row.lng!==v.x||row.lat!==v.y)&&HWCampus.points().some(p=>HWGps.dist(v.y,v.x,p.lat,p.lng)<12)){error.textContent='Too close to a KMKU stop.';return}
          save.disabled=cancel.disabled=true;error.textContent='Saving…';
          try{
            const ok=await rpc('revise',{stop:row.id,expected:row.revision,...v});
            if(!alive())return;
            if(ok!==true){error.textContent='This submission changed. Reopen My submissions before editing.';return}
            cache.clear();overview=[];controller?.refresh();
            await catalog(mine,q,page,'Saved. Clear search if the name changed.');
          }catch(err){error.textContent=err.body?.message==='Duplicate staircase'?'Another staircase is within 12 metres.':'Could not confirm the save. Reopen My submissions to check.'}
          finally{save.disabled=cancel.disabled=false}
        };
      });
    }
    if(page)btn(panel,'Previous',()=>catalog(mine,q,page-1));
    if(rows.length>20)btn(panel,'Next',()=>catalog(mine,q,page+1));
  }
  acts.worldcommunity=()=>catalog(false);
  acts.worldmine=()=>catalog(true);
  acts.worldcenter = () => {
    const c = controller?.map.getCenter().wrap(), f = el('submit');
    if (c && f) {
      result('elevation','');
      f.elements.lng.value = c.lng.toFixed(6);
      f.elements.lat.value = c.lat.toFixed(6);
    }
  };
  function setView(on) {
    if (!controller) return;
    setPinning(false);
    view3D = on;
    controller.set3D(on);
    syncControls();
  }
  acts.world3d = () => setView(true);
  acts.world2d = () => setView(false);
  acts.worldoverview = () => {
    setView(true);
    controller?.overview();
  };
  acts.worldgrid = () => {
    if (!controller) return;
    gridOn = !gridOn;
    controller.setGrid(gridOn);
    syncControls();
  };
  acts.worldlook = d => {
    acts.cmpmode({m:d.m});
    controller?.setMode();
  };
  acts.worldtrack=()=>{
    if(!route || !controller) return;
    if(!HWRun.setQuest(route,controller.visit)) return result('quest-result','Finish your current activity before starting this loop.');
    go('run');acts.runstart();
  };
  acts.worldlocate = locate;
  acts.worldhideavatar = () => {
    stopLocating();
    controller?.hideAvatar();
    locationMessage = '';
    paint();
  };
  acts.worldrefresh = () => { cache.clear(); controller?.refresh(); };
  function closeSheet() {
    sheet=false;
    redraw();
    el('map-menu')?.querySelector('summary')?.focus({preventScroll:true});
  }
  return { html, mount, openSheet, readLink, setLink(value){sharedTarget=value;}, pickCampus(id){pick(results.find(r=>r.id===id));},
    get selected(){return selected;}, closeSheet,
    suspend() {
      shown=false;++catalogGeneration;
      sheet=false;
      setPinning(false);
      ++weatherSerial; ++scoutSerial; ++placeSerial;
      weatherKey='';
      clearTimeout(weatherTimer);
      ++pickGeneration;
      routeRequest?.abort();
      stopLocating();
      locationMessage='';
      controller?.setActive(false);
      document.documentElement.classList.remove('cmp-fs');
    },
    destroy() {
      filter='ALL';query='';
    shown=false;++catalogGeneration;
    setPinning(false);
    ++weatherSerial; ++scoutSerial; ++placeSerial;
    clearTimeout(weatherTimer);
    weatherKey=''; forecast=null; lastPlace=null; placeQuery=''; placeRows=[]; placeMessage='';
    scoutRows=[]; scoutMessage=''; sharedTarget=null; linkMessage='';
    unsubscribe?.();
    clearInterval(refreshTimer);
    window.removeEventListener('online',refreshLive);
    document.removeEventListener('visibilitychange',refreshLive);
    routeRequest?.abort();routeRequest=null;route=null;routeMessage=progress='';
    sheet=false;
    photos.clear();overview=[];++pickGeneration;
    HWCampusStop.clearWorld();
    full = false;
    document.documentElement.classList.remove('cmp-fs');
    stopLocating();
    ++loadGeneration;
    ++queryGeneration;
    controller?.destroy();
    controller = host = selected = submissionPanel = null;
    results = [];
    message = tileMessage = locationMessage = '';
    view3D = true;
    gridOn = false;
    gridMessage = '';
    workout = false;
    cache.clear();
  } };
})();
