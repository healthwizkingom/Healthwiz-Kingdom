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
          result('submit-result','Staircase published.');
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
    HWCampusStop.open(row.id, {
      stop: row,
      offset: () => controller?.heartOffset(row) || [0,0],
      enterOffset: offset,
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
    if (menu?.open) { menu.open = false; menu.querySelector('summary').focus(); }
    else if (sheet) closeSheet();
    else if (full) setFull(false);
  });

  function paint() {
    if (!el('results')) return;
    el('status').textContent = message;
    el('tiles').textContent = tileMessage;
    el('location').textContent = locationMessage;
    el('grid-status').textContent = gridMessage;
    syncControls();
    const visited = new Set(HWStairs.all().map(session => session.sid));
    const hasVisit = row => visited.has(row.campus ? row.id : 'shared:' + row.id);
    el('results').replaceChildren(...results.filter(row=>!row.summary).slice(0,200).map(row => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'g';
      b.textContent = row.name + (hasVisit(row) ? ' · Visited' : '');
      b.dataset.stop = row.id;
      b.onclick = () => pick(row);
      return b;
    }));
    controller?.show(results.map(row => ({ ...row, visited: hasVisit(row) })));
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
    locator?.stop();
    locator = null;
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

  function bind() {
    form('quest',async v=>{
      if(!controller) return;
      routeRequest?.abort();
      const request=routeRequest=new AbortController();
      const timer=setTimeout(()=>request.abort(),18000);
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
      try {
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
        node.reset();
        result('submit-result','Saved on this device. Waiting to publish.');
        await flush();
      } catch (e) { result('submit-result',e.name==='QuotaExceededError'?'Device storage is full. Try a smaller photo.':e.message); }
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
    if (host) {
      if (host.parentNode !== slot) slot.append(host);
      controller?.setActive(true);
      document.documentElement.classList.toggle('cmp-fs', full);
      // MapLibre already observes container-size changes. A dialog redraw does not resize the map.
      paint();
      return;
    }
    host = document.createElement('div');
    host.className = 'cmpmap';
    slot.append(host);
    const container = host, generation = ++loadGeneration;
    try {
      const library = await load();
      if (generation !== loadGeneration) return;
      const next = await library.world({ container, browse, select: pick, photoFor,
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
      next.setActive(shown);
      unsubscribe = HWCloud.watchStairs(refreshLive);
      refreshTimer = setInterval(refreshLive,15000);
      window.addEventListener('online',refreshLive);
      document.addEventListener('visibilitychange',refreshLive);
      if (shown && pending().length) flush();
      document.documentElement.classList.toggle('cmp-fs', shown && full);

    } catch (_) {
      if (generation !== loadGeneration) return;
      message = 'The world map could not start. Return to KMKU for staircase details and history.';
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
      + '<div class="world-quick-actions">'+button('cmpkmku','Return to KMKU')+button('worldlocate','Use my location')+'</div>'
      + '<div class="world-view-actions" role="group" aria-label="Map view">'
      + '<button type="button" class="cmpsb world-overview" data-a="worldoverview">'+mapIcon('globe')+'World overview</button>'
      + '<div class="cmpmodes world-modes">'+viewButton('world3d','3D view',view3D)+viewButton('world2d','2D view',!view3D)+'</div></div></div>';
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
      ['worldlocate','Nearby stairs','Find nearby stairs',mapIcon('locate')],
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
      + (stop.photo ? '<img class="world-preview" alt="Staircase preview" src="'+esc(stop.photo)+'">' : '')
      + (workout?'':HWCampus.preview(stop))
      + (stop.notes ? '<p>'+esc(stop.notes)+'</p>' : '')
      + '<p>'+HWCampusData.activity('shared:'+stop.id).sessions+' saved sessions here</p>'
      + HWStairs.logPanel(null, workout ? 'workout' : 'casual', { ...stop, id:'shared:'+stop.id, shared:true, cat:stop.angle==null?null:HWStairs.bandOf(stop.angle) })
      + (signed() ? '<form id="world-report"><label>Report a problem<select name="reason"><option value="incorrect">Incorrect details</option><option value="inaccessible">Inaccessible staircase</option></select></label><button type="submit">Send report</button></form>'+status('report-result') : '<p>Sign in from Settings to report a stop.</p>')+'</section>';
    return '<div class="card cmpcard world-stairs">'+worldToolbar()
      + '<p>Drag the globe or zoom in to find staircases. Terrain and buildings appear in 3D where map data is available.</p>'
      + '<div class="cmpstage'+(full?' cmpfull':'')+'" id="world-stage"><button type="button" class="cmpctl cmpfsb world-full" data-a="worldfull" id="world-full" aria-pressed="'+full+'" aria-label="'+(full?'Leave full screen':'Full screen map')+'">'+HWPixel.icon('expand')+'</button><div class="cmpslot" id="world-slot" aria-label="World staircase map"></div>'+status('grid-status')+mapMenu()+(sheet?HWCampusHud.sheet(workout?'workout':'stairs',details):'')+HWCampusStop.html(true)+'</div>'
      + '<p id="world-explored">'+esc(progress)+'</p>'
      + '<details><summary>Walking and jogging quests</summary><p>Use your location to explore. Visited cells are saved with your progress. Generating a loop sends the start and nearby waypoints to the public OSM walking router.</p><form id="world-quest"><label>Target distance<select name="km"><option value="1">1 km</option><option value="3">3 km</option><option value="5">5 km</option></select></label><button type="submit">Generate loop</button></form><p id="world-quest-result" role="status">'+esc(routeMessage)+'</p><button id="world-track" '+(route?'':'hidden')+' data-a="worldtrack">Track this loop</button></details>'
      + status('location')+status('tiles')+status('status')
      + '<details><summary>Go to coordinates</summary><form id="world-jump">'+coords()+'<button type="submit">Go to location</button></form></details>'
      + '<div class="row" id="world-results" role="group" aria-label="Staircases in view"></div>'
      + (signed() ? '<details id="world-submit-panel"><summary>Add a new stair</summary><p>Choose a public staircase. Pan to the bottom of the stairs and use the map centre, or adjust the coordinates below. The position, notes and photo become public when published.</p>'
        + '<form id="world-submit">'+button('worldcenter','Use map centre')+coords()
        + '<label>Name<input name="name" required minlength="3" maxlength="100"></label><label>Number of steps (optional)<input name="steps" type="number" min="1" max="1000"></label>'
        + '<label>Inclination angle (°, optional)<input name="angle" type="number" step="any" min="0.01" max="89.99"></label><details><summary aria-label="How to measure stair angle and count steps">?</summary><strong>Quick 5-step average</strong><ol><li>Measure vertical rise and horizontal run across five typical steps.</li><li>Divide both by five. Angle in degrees = atan(average rise / average run) × 180 / π. Or lay a phone level along a straightedge across the step nosings.</li></ol><strong>Full staircase count</strong><ol><li>Count every step from bottom to top.</li><li>Multiply the count by one step’s rise, or measure floor-to-floor height. Measure the total horizontal run along the flights.</li><li>Angle in degrees = atan(total rise / total run) × 180 / π. Use the same units for both lengths.</li></ol></details>'
        + '<label>Intensity (optional)<select name="intensity"><option value="">Unrated</option><option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="VIGOROUS">Vigorous</option></select></label><fieldset><legend>Photo of the staircase (optional)</legend><p>The photo will appear on the public heart. Choose a photo without people or personal details.</p><label>Take a photo<input type="file" name="camera" accept="image/*" capture="environment"></label><label>Choose a photo<input type="file" name="picture" accept="image/*"></label></fieldset><label>Public access notes (optional)<textarea name="notes" maxlength="500"></textarea></label><button type="submit">Publish staircase</button></form>'
        + status('submit-result')+button('worldmine','Check my submissions')+status('mine')+'</details>' : '<p>Sign in from Settings to submit a staircase.</p>')+'</div>';
  }
  acts.worldmine = async () => {
    const node = el('mine');
    if (!node) return;
    try {
      const rows = await rpc('mine', {});
      node.textContent = rows.map(row => row.name + ' — ' + row.status).join(' · ') || 'No submissions yet.';
    } catch (_) { if (node) node.textContent = 'Submission status is unavailable.'; }
  };
  acts.worldcenter = () => {
    const c = controller?.map.getCenter().wrap(), f = el('submit');
    if (c && f) {
      f.elements.lng.value = c.lng.toFixed(6);
      f.elements.lat.value = c.lat.toFixed(6);
    }
  };
  function setView(on) {
    if (!controller) return;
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
  return { html, mount, openSheet, pickCampus(id){pick(results.find(r=>r.id===id));},
    get selected(){return selected;}, closeSheet,
    suspend() {
      shown=false;
      sheet=false;
      ++pickGeneration;
      routeRequest?.abort();
      stopLocating();
      locationMessage='';
      controller?.setActive(false);
      document.documentElement.classList.remove('cmp-fs');
    },
    destroy() {
    shown=false;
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
