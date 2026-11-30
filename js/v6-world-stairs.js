/* Worldwide Observatory view. Camera, results and location are held in memory for this visit. */
const HWWorldStairs = (() => {
  let controller, host, selected, loadGeneration = 0, queryGeneration = 0;
  let results = [], workout = false, message = '', tileMessage = '', locationMessage = '';
  const cache = new Map();
  const el = id => document.getElementById('world-' + id);
  const rpc = (name, body, auth = true) =>
    HWCloud.api('/rest/v1/rpc/hw_' + (name==='visible'?'rated_':name==='submit'&&body.photo?'photo_':name==='submit'?'rated_':'') + 'stairs_' + name, { method: 'POST', body, auth, ms: 8000 });
  const signed = () => !!HWCloud.who();
  const button = (action, label) => '<button type="button" class="g" data-a="' + action + '">' + label + '</button>';
  const pick = row => {
    if (!row) return;
    if (row.campus) { acts.cmpkmku(); acts.cmppick({ id: row.id, from: 'find' }); return; }
    selected = row;
    HWCampusStop.open(row.id, {
      stop: row,
      offset: () => controller?.heartOffset(row) || [0,0],
      focus: () => [...(el('results')?.children || [])].find(b => b.dataset.stop === row.id)?.focus(),
      log: () => {
        workout = false;
        if (full) setFull(false); else redraw();
        el('detail')?.focus();
      }
    });
    const panel = document.getElementById('cmpstop');
    rpc('photo', { stop:row.id }, false).then(photo => {
      if (typeof photo !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) return;
      if (selected !== row || HWCampusStop.current !== row.id || !panel?.isConnected) return;
      const frame = panel.querySelector('.cmpphoto');
      if (!frame) return;
      const image = document.createElement('img');
      image.className = 'cmpimg';
      image.alt = 'Photo of ' + row.name;
      frame.classList.add('has');
      frame.replaceChildren(image);
      image.src = 'data:image/jpeg;base64,' + photo;
    }).catch(() => {});
  };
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
    else if (full) setFull(false);
  });

  function paint() {
    if (!el('results')) return;
    el('status').textContent = message;
    el('tiles').textContent = tileMessage;
    el('location').textContent = locationMessage;
    const visited = new Set(HWStairs.all().map(session => session.sid));
    const hasVisit = row => visited.has(row.campus ? row.id : 'shared:' + row.id);
    el('results').replaceChildren(...results.map(row => {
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
    results = [];
    if (!bounds) {
      message = 'Zoom in to find staircase stops in this area.';
      paint();
      return;
    }
    const key = JSON.stringify(bounds);
    const cached = cache.get(key);
    const { w, s, e, n } = bounds;
    const campus = HWCampusData.records().filter(row => HWCampusData.placed(row) && row.latitude >= s && row.latitude <= n
      && (w <= e ? row.longitude >= w && row.longitude <= e : row.longitude >= w || row.longitude <= e))
      .map(row => ({ id: row.id, name: row.name, lat: row.latitude, lng: row.longitude, campus: true, appCategory: row.appCategory }));
    if (cached) results = cached.rows;
    if (!cached || Date.now() - cached.at > 60000) {
      message = 'Looking for shared staircases…';
      paint();
      try {
        const rows = await rpc('visible', bounds, false);
        if (generation !== queryGeneration) return;
        results = rows;
        cache.set(key, { rows, at: Date.now() });
        if (cache.size > 16) cache.delete(cache.keys().next().value);
      } catch (_) {
        if (generation !== queryGeneration) return;
        message = results.length ? 'Shared service unavailable. Showing earlier results for this view.' :
          'Shared stops are unavailable. Try again, or return to KMKU for campus stops and your history.';
        results = campus.concat(results.slice(0, 200));
        paint();
        return;
      }
    }
    message = results.length > 200 ? 'Showing up to 200 stops. Zoom in for more detail.' :
      results.length ? results.length + ' shared stops in view.' : 'No approved shared stops in this view.';
    results = campus.concat(results.slice(0, 200));
    paint();
  }

  let locationRequest = 0;
  function locate() {
    const generation = ++locationRequest;
    if (!navigator.geolocation || !window.isSecureContext) {
      locationMessage = 'Device location is unavailable. Pan the map or enter coordinates.';
      paint();
      return;
    }
    navigator.geolocation.getCurrentPosition(p => {
      if (generation !== locationRequest || !controller) return;
      const lat = Math.max(-85.05, Math.min(85.05, p.coords.latitude));
      controller.showAvatar(p.coords.longitude, lat, HWCampus.avatarUrl());
      jump(p.coords.longitude, lat);
      locationMessage = 'Your position is shown on your map.';
      paint();
    }, () => {
      if (generation !== locationRequest) return;
      locationMessage = 'Device location is unavailable. Pan the map or enter coordinates.';
      paint();
    }, { timeout: 10000, maximumAge: 30000 });
  }

  function jump(lng, lat) {
    if (!controller) return;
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
        await rpc('submit', { ...(photo ? {photo} : {}), label: v.name, details: v.notes, count_steps: v.steps === '' ? null : +v.steps, lng: +v.lng, lat: +v.lat, intensity: v.intensity || null });
        node.reset();
        result('submit-result', 'Submitted for review. The stop will appear after approval.');
      } catch (e) { result('submit-result', e.code === 'http' ? e.message : 'Could not submit. Check your connection and sign-in, then try again.'); }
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
    bind();
    if (host) {
      if (host.parentNode !== slot) slot.append(host);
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
      const next = await library.world({ container, browse, select: pick, basemap: msg => {
        if (generation === loadGeneration) { tileMessage = msg; result('tiles', msg); }
      } });
      if (generation !== loadGeneration) { next.destroy(); return; }
      controller = next;
      document.documentElement.classList.toggle('cmp-fs', full);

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
  function mapMenu() {
    return '<details class="world-map-menu" id="world-map-menu">'
      + '<summary class="hudbtn" aria-label="HealthWiz map menu"><img src="assets/icons/icon-192.png" alt="" width="56" height="56"></summary>'
      + '<div class="world-menu-panel"><strong>Map controls</strong>'
      + '<div class="row">'+button('worldlocate','Find nearby stairs')+button('worldhideavatar','Hide my character')
      + button('world3d','Tilt in 3D')+button('world2d','Flatten to 2D')+button('worldrefresh','Refresh map stops')
      + button('worldfull',full?'Exit fullscreen':'Enter fullscreen')+button('cmpkmku','Open KMKU campus')+'</div>'
      + '<p>Mild: green · Moderate: gold · Vigorous: red · Unrated: purple</p></div></details>';
  }
  function html() {
    const stop = selected;
    const intensity = {MILD:'Mild',MODERATE:'Moderate',VIGOROUS:'Vigorous'}[stop?.intensity];
    const details = stop ? '<section class="card" id="world-detail" tabindex="-1"><h3>'+esc(stop.name)+'</h3>'
      + '<p>Community staircase · '+(intensity ? intensity+' (community rating)' : 'Unrated')+' · '+(stop.steps == null ? 'Step count unavailable' : stop.steps+' community-reported steps')+'</p>'
      + (stop.notes ? '<p>'+esc(stop.notes)+'</p>' : '')
      + '<p>'+HWCampusData.activity('shared:'+stop.id).sessions+' saved sessions here</p>'
      + '<div class="row">'+button('worldcasual','Log a climb')+button('worldworkout','Log a workout')+'</div>'
      + HWStairs.logPanel(null, workout ? 'workout' : 'casual', { ...stop, id:'shared:'+stop.id, shared:true })
      + (signed() ? '<form id="world-report"><label>Report a problem<select name="reason"><option value="incorrect">Incorrect details</option><option value="inaccessible">Inaccessible staircase</option></select></label><button type="submit">Send report</button></form>'+status('report-result') : '<p>Sign in from Settings to report a stop.</p>')+'</section>' : '';
    return '<div class="card cmpcard world-stairs"><div class="row">'+button('cmpkmku','Return to KMKU')+button('worldlocate','Use my location')+button('worldhideavatar','Hide character')+button('worldrefresh','Refresh stops')+button('world3d','3D view')+button('world2d','2D view')+'</div>'
      + '<p>Drag or zoom to explore. 3D buildings appear when you zoom in; their heights depend on available map data. Heart colors show intensity: green is mild, gold is moderate, red is vigorous, and purple is unrated.</p>'
      + '<div class="cmpstage'+(full?' cmpfull':'')+'" id="world-stage"><button type="button" class="cmpctl cmpfsb world-full" data-a="worldfull" id="world-full" aria-pressed="'+full+'" aria-label="'+(full?'Leave full screen':'Full screen map')+'">'+HWPixel.icon('expand')+'</button><div class="cmpslot" id="world-slot" aria-label="World staircase map"></div>'+mapMenu()+HWCampusStop.html(true)+'</div>'
      + status('location')+status('tiles')+status('status')
      + '<details><summary>Go to coordinates</summary><form id="world-jump">'+coords()+'<button type="submit">Go to location</button></form></details>'
      + '<div class="row" id="world-results" role="group" aria-label="Staircases in view"></div>'+details
      + (signed() ? '<details id="world-submit-panel"><summary>Submit a staircase</summary><p>Choose a public staircase. Pan to the bottom of the stairs and use the map centre, or adjust the coordinates below. The submitted position becomes public after approval.</p>'
        + '<form id="world-submit">'+button('worldcenter','Use map centre')+coords()
        + '<label>Name<input name="name" required minlength="3" maxlength="100"></label><label>Number of steps (optional)<input name="steps" type="number" min="1" max="1000"></label>'
        + '<label>Intensity (optional)<select name="intensity"><option value="">Unrated</option><option value="MILD">Mild</option><option value="MODERATE">Moderate</option><option value="VIGOROUS">Vigorous</option></select></label><fieldset><legend>Photo of the staircase (optional)</legend><p>The photo becomes public if your stop is approved. Choose a photo without people or personal details.</p><label>Take a photo<input type="file" name="camera" accept="image/*" capture="environment"></label><label>Choose a photo<input type="file" name="picture" accept="image/*"></label></fieldset><label>Public access notes (optional)<textarea name="notes" maxlength="500"></textarea></label><button type="submit">Submit for review</button></form>'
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
  acts.world3d = () => controller?.set3D(true);
  acts.world2d = () => controller?.set3D(false);
  acts.worldlocate = locate;
  acts.worldhideavatar = () => {
    ++locationRequest;
    controller?.hideAvatar();
    locationMessage = '';
    paint();
  };
  acts.worldrefresh = () => { cache.clear(); controller?.refresh(); };
  acts.worldcasual = () => { workout = false; redraw(); };
  acts.worldworkout = () => { workout = true; redraw(); };
  return { html, mount, destroy() {
    HWCampusStop.clearWorld();
    full = false;
    document.documentElement.classList.remove('cmp-fs');
    ++locationRequest;
    ++loadGeneration;
    ++queryGeneration;
    controller?.destroy();
    controller = host = selected = null;
    results = [];
    message = tileMessage = locationMessage = '';
    workout = false;
    cache.clear();
  } };
})();
