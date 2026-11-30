/* Worldwide Observatory view. Camera, results and location are held in memory for this visit. */
const HWWorldStairs = (() => {
  let controller, host, selected, loadGeneration = 0, queryGeneration = 0;
  let results = [], workout = false, message = '', tileMessage = '', locationMessage = '';
  const cache = new Map();
  const el = id => document.getElementById('world-' + id);
  const rpc = (name, body, auth = true) =>
    HWCloud.api('/rest/v1/rpc/hw_stairs_' + name, { method: 'POST', body, auth, ms: 8000 });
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
        redraw();
        el('detail')?.focus();
      }
    });
  };
  let redraw;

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
      .map(row => ({ id: row.id, name: row.name, lat: row.latitude, lng: row.longitude, campus: true }));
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

  function bind() {
    form('jump', values => jump(+values.lng, +values.lat));
    form('submit', async (v, node) => {
      try {
        if (HWCampus.points().some(p => HWGps.dist(+v.lat,+v.lng,p.lat,p.lng) < 12)) {
          result('submit-result', 'There is already a KMKU stop within 12 metres.');
          return;
        }
        await rpc('submit', { label: v.name, details: v.notes, count_steps: v.steps === '' ? null : +v.steps, lng: +v.lng, lat: +v.lat });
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
  function html() {
    const stop = selected;
    const details = stop ? '<section class="card" id="world-detail" tabindex="-1"><h3>'+esc(stop.name)+'</h3>'
      + '<p>Community staircase · '+(stop.steps == null ? 'Step count unavailable' : stop.steps+' community-reported steps')+'</p>'
      + (stop.notes ? '<p>'+esc(stop.notes)+'</p>' : '')
      + '<p>'+HWCampusData.activity('shared:'+stop.id).sessions+' saved sessions here</p>'
      + '<div class="row">'+button('worldcasual','Log a climb')+button('worldworkout','Log a workout')+'</div>'
      + HWStairs.logPanel(null, workout ? 'workout' : 'casual', { ...stop, id:'shared:'+stop.id, shared:true })
      + (signed() ? '<form id="world-report"><label>Report a problem<select name="reason"><option value="incorrect">Incorrect details</option><option value="inaccessible">Inaccessible staircase</option></select></label><button type="submit">Send report</button></form>'+status('report-result') : '<p>Sign in from Settings to report a stop.</p>')+'</section>' : '';
    return '<div class="card cmpcard world-stairs"><div class="row">'+button('cmpkmku','Return to KMKU')+button('worldlocate','Use my location')+button('worldhideavatar','Hide character')+button('worldrefresh','Refresh stops')+button('world3d','3D view')+button('world2d','2D view')+'</div>'
      + '<p>Drag or zoom to explore. 3D buildings appear when you zoom in; their heights depend on available map data. Gold hearts mark stops where you logged a climb.</p>'
      + '<div class="cmpstage" id="world-stage"><div class="cmpslot" id="world-slot" aria-label="World staircase map"></div>'+HWCampusStop.html(true)+'</div>'
      + status('location')+status('tiles')+status('status')
      + '<details><summary>Go to coordinates</summary><form id="world-jump">'+coords()+'<button type="submit">Go to location</button></form></details>'
      + '<div class="row" id="world-results" role="group" aria-label="Staircases in view"></div>'+details
      + (signed() ? '<details id="world-submit-panel"><summary>Submit a staircase</summary><p>Choose a public staircase. Pan to the bottom of the stairs and use the map centre, or adjust the coordinates below. The submitted position becomes public after approval.</p>'
        + '<form id="world-submit">'+button('worldcenter','Use map centre')+coords()
        + '<label>Name<input name="name" required minlength="3" maxlength="100"></label><label>Number of steps (optional)<input name="steps" type="number" min="1" max="1000"></label>'
        + '<label>Public access notes (optional)<textarea name="notes" maxlength="500"></textarea></label><button type="submit">Submit for review</button></form>'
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
