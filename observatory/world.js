const empty = () => ({ type: 'FeatureCollection', features: [] });
const colours = { 1:'#7ee07c', 2:'#f6c94f', 3:'#ff7b6e', 4:'#c69df5' };
const category = row => ({ MILD:1, MODERATE:2, VIGOROUS:3 }[row.appCategory || row.intensity] || 4);
const overviewZoom = 1.65;
const detailZoom = 9;
const individualStopZoom = 14;
const gridZoom = 15;
const gridSize = 2 ** gridZoom;

export const wrap = lng => ((lng + 180) % 360 + 360) % 360 - 180;
const wrapNear = (lng, center) => lng + Math.round((center - lng) / 360) * 360;
export function viewport(bounds) {
  const w = bounds.getWest(), e = bounds.getEast(), s = bounds.getSouth(), n = bounds.getNorth();
  if (e-w > 3 || n-s > 2) return null;
  return { w: wrap(w), s: Math.max(-86, s), e: wrap(e), n: Math.min(86, n) };
}

function tileColumn(lng) {
  return Math.floor((lng + 180) / 360 * gridSize);
}

function tileRow(lat) {
  const radians = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
  return Math.max(0, Math.min(gridSize - 1, Math.floor((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * gridSize)));
}

function tileFeature(x, y) {
  const west = x / gridSize * 360 - 180, east = (x + 1) / gridSize * 360 - 180;
  const latitude = row => Math.atan(Math.sinh(Math.PI * (1 - 2 * row / gridSize))) * 180 / Math.PI;
  const north = latitude(y), south = latitude(y + 1);
  return {
    type: 'Feature', properties: { key: gridZoom + '/' + x + '/' + y },
    geometry: { type: 'Polygon', coordinates: [[[west,south],[east,south],[east,north],[west,north],[west,south]]] }
  };
}

export function createWorld({ container, browse, select, basemap, gridStatus }) {
  const ML = window.maplibregl;
  const performanceMode = document.documentElement.classList.contains('hw-q-performance');
  const fitGlobe = () => overviewZoom + Math.log2(Math.min(1, Math.max(240, Math.min(container.clientWidth, container.clientHeight)) / 480));
  const map = new ML.Map({
    container, center: [100.5385, 5.3505], zoom: fitGlobe(),
    maxZoom: 19, maxPitch: 65, dragRotate: true, pitchWithRotate: true, touchPitch: true,
    pixelRatio: performanceMode ? 1 : Math.min(devicePixelRatio || 1, 1.5),
    antialias: !performanceMode, fadeDuration: 0, attributionControl: false,
    style: {
      version: 8,
      projection: { type: 'globe' },
      sky: { 'sky-color': '#141d38', 'horizon-color': '#b8d6ed', 'atmosphere-blend': performanceMode ? 0 : 0.45 },
      light: { anchor:'map', color:'#fff4e4', intensity:0.42, position:[1.5,215,45] },
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        stairs: { type: 'geojson', data: empty(), cluster: true, clusterRadius: 32, clusterMaxZoom: individualStopZoom - 1 }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#202944' } },
        { id: 'cluster', type: 'circle', source: 'stairs', filter: ['has','point_count'],
          paint: { 'circle-radius': 14, 'circle-color': '#735bd1', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } },
        { id: 'stop', type: 'symbol', source: 'stairs', filter: ['!', ['has','point_count']],
          layout: { 'icon-image': ['get','icon'], 'icon-allow-overlap': true },
          paint: { 'icon-opacity': 0 } }
      ]
    }
  });
  map.addControl(new ML.AttributionControl({ compact: false }), 'bottom-right');
  map.addControl(new ML.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  map.addControl(new ML.ScaleControl(), 'bottom-left');
  let ready = false, gone = false, rows = [], lastData, stopLayer = null, loadingStops = false, modelKeys = '';
  let avatar, avatarMarker, avatarFix, avatarVersion = 0;
  let in3D = true, terrainFailed = false, closeView = false;
  let gridOn = false, gridCell = '', gridBounds = '';
  const altitude = (lng, lat) => map.queryTerrainElevation([lng,lat]) || 0;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches ||
    /\bhw-(still|q-performance)\b/.test(document.documentElement.className);
  function hideAvatar() {
    ++avatarVersion;
    avatarFix = null;
    container.classList.remove('world-avatar-ready');
    avatar?.show(false);
    avatarMarker?.remove();
    avatarMarker = null;
  }

  async function showAvatar(lng, lat, path) {
    const version = ++avatarVersion;
    avatarFix = { lng, lat };
    avatarMarker?.remove();
    avatarMarker = new ML.Marker({ color: '#9067db', opacityWhenCovered: '1' })
      .setLngLat([lng,lat]).addTo(map);
    if (avatar) {
      avatar.moveTo(lng,lat,true);
      avatar.show(true);
      if (avatar.ready) { avatarMarker.remove(); avatarMarker = null; container.classList.add('world-avatar-ready'); }
      return;
    }
    try {
      const { createAvatarLayer } = await import('./avatar.js');
      if (gone || version !== avatarVersion) return;
      avatar = createAvatarLayer({
        ML, url: new URL('../' + path, import.meta.url).href,
        heightAt: altitude, terrainOn: () => !!map.getTerrain(),
        reduced, mode: () => 'fantasy',
        onReady: () => {
          if (gone || !avatarFix) return;
          avatarMarker?.remove();
          avatarMarker = null;
          container.classList.add('world-avatar-ready');
        }
      });
      map.addLayer(avatar, map.getLayer('stops3d') ? 'stops3d' : undefined);
      avatar.moveTo(lng,lat,true);
      avatar.show(true);
    } catch (_) { /* The position marker remains usable. */ }
  }
  const heartButtons = new Map();
  const unsubscribeMotion = HWEvents.on('motion:changed', () => stopLayer?.replace());
  const individualStops = ['!', ['has','point_count']];
  function updateStopModels(visible) {
    if (!stopLayer?.ready) return;
    const center = map.getCenter().lng;
    const models = visible.map(row => ({ key: row.id, id: row.id, lng: wrapNear(row.lng,center), lat: row.lat, cat: category(row), dx: 0 }));
    models.sort((a, b) => a.id.localeCompare(b.id));
    const key = JSON.stringify(models);
    if (key === modelKeys) return;
    modelKeys = key;
    stopLayer.set(models);
  }
  function removeMissingHearts(ids) {
    for (const [id, marker] of heartButtons) {
      if (!ids.has(id)) { marker.remove(); heartButtons.delete(id); }
    }
  }
  const visibleStops = () => {
    if (!ready || gone || !rows.length) return;
    const clustered = map.getZoom() < individualStopZoom && rows.length > 1;
    if (clustered && (map.isMoving() || !map.isSourceLoaded('stairs'))) return;
    // Street-level hearts follow the stop data directly, even as vector tiles reload.
    const unclustered = clustered
      ? new Set(map.querySourceFeatures('stairs', { filter:individualStops }).map(f => f.properties.id))
      : null;
    const center = map.getCenter().lng;
    const margin = 50;
    const visible = rows.filter(row => {
      if (unclustered && !unclustered.has(row.id)) return false;
      const point = map.project([wrapNear(row.lng,center),row.lat]);
      return point.x >= -margin && point.y >= -margin &&
        point.x <= container.clientWidth + margin && point.y <= container.clientHeight + margin;
    });
    removeMissingHearts(new Set(visible.map(row => row.id)));
    for (const row of visible) {
      if (heartButtons.has(row.id)) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'g world-heart-button';
      btn.setAttribute('aria-label', 'Open stop: ' + row.name);
      btn.title = row.name;
      btn.onclick = e => {
        e.stopPropagation();
        const current = rows.find(item => item.id === row.id);
        if (current) { stopLayer?.select(row.id); select(current); }
      };
      heartButtons.set(row.id, new ML.Marker({ element:btn, offset:[0,-24], opacityWhenCovered:'1' })
        .setLngLat([row.lng,row.lat]).addTo(map));
      btn.setAttribute('aria-label', 'Open stop: ' + row.name);
    }
    updateStopModels(visible);
  };
  const refresh = () => { if (ready && !gone) browse(viewport(map.getBounds())); };
  function updateTerrain() {
    if (gone || !ready || !map.getSource('world-elevation')) return;
    const enable = in3D && !terrainFailed && map.getZoom() >= detailZoom;
    if (enable !== !!map.getTerrain()) {
      map.setTerrain(enable ? { source:'world-elevation', exaggeration:1 } : null);
    }
  }
  function updateGrid() {
    const source = map.getSource('world-grid');
    if (!source) return;
    const cells = [];
    let key = '';
    if (gridOn && map.getZoom() >= 14) {
      const bounds = map.getBounds();
      const west = tileColumn(bounds.getWest()), east = tileColumn(bounds.getEast());
      const north = tileRow(bounds.getNorth()), south = tileRow(bounds.getSouth());
      if ((east - west + 1) * (south - north + 1) <= 256) {
        key = [west, east, north, south].join(',');
        if (key !== gridBounds) {
          for (let x = west; x <= east; x++) {
            const column = (x % gridSize + gridSize) % gridSize;
            for (let y = north; y <= south; y++) cells.push(tileFeature(column, y));
          }
        }
      }
    }
    if (key !== gridBounds) {
      gridBounds = key;
      source.setData({ type:'FeatureCollection', features:cells });
    }
    gridStatus?.(gridOn ? (key ? (gridCell ? 'Tile ' + gridCell : 'Tap a tile to select it.') : 'Zoom in to see the tile grid.') : '');
  }
  function updateView() {
    const close = map.getZoom() >= detailZoom;
    if (close === closeView) return;
    closeView = close;
    avatar?.show(close && !!avatarFix);
    if (!in3D) return;
    const pitch = close ? 52 : 0;
    if (Math.abs(map.getPitch() - pitch) <= 1) return;
    map.easeTo({ pitch, duration: reduced() ? 0 : 280 });
    return true;
  }
  map.on('moveend', () => {
    if (updateView()) return;
    updateTerrain();
    updateGrid();
    refresh();
  });
  let lastVisibilityCheck = 0;
  map.on('render', () => {
    const now = performance.now();
    if (now - lastVisibilityCheck >= 100) {
      lastVisibilityCheck = now;
      visibleStops();
    }
  });
  map.on('idle', visibleStops);
  function showRasterFallback() {
    if (!map.getSource('base')) {
      map.addSource('base', {
        type:'raster', tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize:256, maxzoom:19,
        attribution:'<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
      });
      map.addLayer({ id:'base', type:'raster', source:'base' }, 'world-vector-ground');
    }
    map.setLayoutProperty('world-vector-ground','visibility','none');
    map.setLayoutProperty('base','visibility','visible');
  }
  map.on('error', e => {
    if (gone) return;
    if (e.sourceId === 'world-elevation') { terrainFailed = true; updateTerrain(); return; }
    if (e.sourceId === 'buildings') {
      if (map.getLayer('world-vector-ground')) showRasterFallback();
      basemap('Detailed map tiles are unavailable. The base map and staircase list remain available.');
      return;
    }
    basemap('Map tiles may be unavailable. You can still browse shared stops and use coordinates.');
  });
  map.on('sourcedata', e => {
    if (gone || e.sourceId !== 'buildings' || e.tile?.state !== 'loaded' || !map.getLayer('base')) return;
    if (map.getLayoutProperty('base','visibility') !== 'none') {
      map.setLayoutProperty('base','visibility','none');
      map.setLayoutProperty('world-vector-ground','visibility','visible');
      basemap('');
    }
  });
  map.on('load', () => {
    if (gone) return;
    if (!in3D) map.setProjection({ type:'mercator' });
    const heart = ['.##.##.','#######','#######','.#####.','..###..','...#...'];
    for (const [id, color] of Object.entries(colours).map(([c,color]) => ['heart-'+c,color])) {
      const c = document.createElement('canvas');
      c.width = c.height = 24;
      const ctx = c.getContext('2d');
      ctx.fillStyle = color;
      heart.forEach((row,y) => [...row].forEach((pixel,x) => { if (pixel === '#') ctx.fillRect(1+x*3,3+y*3,3,3); }));
      map.addImage(id, ctx.getImageData(0,0,24,24));
    }
    ready = true;
    refresh();
    map.addLayer({ id:'world-vector-ground', type:'background', paint:{ 'background-color':'#e9e7dd' } }, 'cluster');
    map.addSource('buildings', {
      type: 'vector', url: 'https://tiles.openfreemap.org/planet',
      attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
    });
    for (const [id, sourceLayer, color] of [
      ['land-cover','landcover',['match',['get','class'],'wood','#acc49e','grass','#c5d6ac','sand','#e4dac2','ice','#f4f7f7','#d8dec9']],
      ['land-use','landuse',['match',['get','class'],'residential','#dfdbd4','industrial','#d7d3d2','cemetery','#c2cfb6','pitch','#b2c9a3','school','#e5dccd','#e4e1d8']],
      ['parks','park','#bdd0ad'], ['water','water','#87b6ce']
    ]) {
      map.addLayer({ id, type:'fill', source:'buildings', 'source-layer':sourceLayer,
        paint:{ 'fill-color':color } }, 'cluster');
    }
    map.addLayer({
      id:'world-boundaries', type:'line', source:'buildings', 'source-layer':'boundary',
      filter:['==',['get','admin_level'],2],
      paint:{ 'line-color':'#776f92', 'line-width':1, 'line-opacity':0.65, 'line-dasharray':[3,2] }
    }, 'cluster');
    const mainRoad = ['in',['get','class'],['literal',['motorway','trunk','primary','secondary']]];
    const footpath = ['in',['get','class'],['literal',['path','track']]];
    for (const [id, filter, minzoom, widths, colors] of [
      ['local-roads', ['all',['!',mainRoad],['!',footpath]], 11, [0.9,8], ['#c5baaa','#fffdf5']],
      ['main-roads', mainRoad, 6, [1.5,13], ['#bc9e77','#f5dfad']],
      ['paths', footpath, 14, [0.6,2.5], ['#cdc0aa','#ece1cb']]
    ]) {
      for (const [part,color,scale] of [['edge',colors[0],1.45],['surface',colors[1],1]]) {
        map.addLayer({ id:id+'-'+part, type:'line', source:'buildings', 'source-layer':'transportation',
          minzoom, filter:['all',['==',['geometry-type'],'LineString'],filter],
          layout:{ 'line-join':'round', 'line-cap':'round' },
          paint:{ 'line-color':color, 'line-width':['interpolate',['exponential',1.5],['zoom'],12,widths[0]*scale,18,widths[1]*scale] } }, 'cluster');
      }
    }
    map.addLayer({ id:'world-building-footprints', type:'fill', source:'buildings',
      'source-layer':'building', minzoom:13, paint:{ 'fill-color':'#c3b9b0' } }, 'cluster');
    map.addLayer({
      id: 'world-buildings', type: 'fill-extrusion', source: 'buildings', 'source-layer': 'building', minzoom: 14,
      filter: ['!', ['has', 'hide_3d']],
      layout: { visibility: in3D ? 'visible' : 'none' },
      paint: {
        'fill-extrusion-color': '#d3c5b5',
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
        'fill-extrusion-opacity': 1
      }
    }, 'cluster');
    map.addSource('world-elevation', {
      type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
      encoding: 'terrarium', tileSize:512, maxzoom:12,
      attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'
    });
    updateTerrain();
    for (const [id, sourceLayer, minzoom, placement] of [
      ['world-place-names', 'place', 2, 'point'],
      ['world-road-names', 'transportation_name', 14, 'line'],
      ['world-landmarks', 'poi', 16, 'point']
    ]) {
      map.addLayer({
        id, type: 'symbol', source: 'buildings', 'source-layer': sourceLayer, minzoom,
        filter: ['has','name'],
        layout: {
          'text-field': ['coalesce',['get','name:latin'],['get','name']],
          'text-font': ['Noto Sans Regular'], 'text-size': 12, 'symbol-placement': placement,
          'symbol-sort-key': ['coalesce', ['get','rank'], 99],
          'text-max-width': 10, 'text-padding': 4
        },
        paint: { 'text-color': '#2f2843', 'text-halo-color': '#fff9f3', 'text-halo-width': 1.5 }
      }, 'cluster');
    }
    map.addSource('world-grid', { type:'geojson', data:empty() });
    map.addLayer({
      id:'world-grid-selection', type:'fill', source:'world-grid', filter:['==',['get','key'],''],
      paint:{ 'fill-color':'#ffc95a', 'fill-opacity':0.28 }
    }, 'cluster');
    map.addLayer({
      id:'world-grid-line', type:'line', source:'world-grid',
      paint:{ 'line-color':'#675c9f', 'line-width':1.3, 'line-opacity':0.85 }
    }, 'cluster');
    updateGrid();
  });
  function loadStops() {
    if (loadingStops) return;
    loadingStops = true;
    const fallback = () => {
      stopLayer = null;
      if (!gone) map.setPaintProperty('stop', 'icon-opacity', 1);
    };
    import('./stops3d.js').then(({ createStopLayer }) => {
      if (gone) return;
      stopLayer = createStopLayer({
        ML, url: new URL('../assets/models/heart-stop.glb', import.meta.url).href,
        colours,
        heightAt: altitude, terrainOn: () => !!map.getTerrain(), shown: () => true,
        floating: true, motion: () => !HWUI.reduced(),
        ambient: () => true, night: () => false, glowStrength: 0.32,
        onReady: () => {
          if (gone) return;
          container.classList.add('world-stops3d');
          modelKeys = '';
          visibleStops();
        },
        onError: fallback
      });
      map.addLayer(stopLayer);
    }).catch(fallback);
  }
  map.on('click', e => {
    if (!ready || gone) return;
    const { x, y } = e.point;
    if (map.queryRenderedFeatures(e.point, { layers:['cluster'] }).length) return;
    const [hit] = map.queryRenderedFeatures([[x-16,y-12],[x+16,y+48]], { layers:['stop'] });
    const row = hit && rows.find(row => row.id === hit.properties.id);
    if (row) {
      stopLayer?.select(row.id);
      select(row);
    } else if (gridOn && gridBounds) {
      const column = tileColumn(wrap(e.lngLat.lng));
      const key = gridZoom + '/' + column + '/' + tileRow(e.lngLat.lat);
      gridCell = gridCell === key ? '' : key;
      map.setFilter('world-grid-selection', ['==',['get','key'],gridCell]);
      updateGrid();
    }
  });
  map.on('click','cluster', async e => {
    const feature = e.features[0];
    try {
      const zoom = await map.getSource('stairs').getClusterExpansionZoom(feature.properties.cluster_id);
      if (!gone) map.jumpTo({ center: feature.geometry.coordinates, zoom });
    } catch (_) { /* The viewport may have changed before expansion. */ }
  });
  return {
    map, refresh,
    showAvatar, hideAvatar,
    heartOffset(row) {
      const q = map.project([wrapNear(row.lng,map.getCenter().lng),row.lat]);
      return [Math.round(q.x-container.clientWidth/2), Math.round(q.y-container.clientHeight/2-26)];
    },
    set3D(on) {
      in3D = on;
      if (ready) map.setProjection({ type:on ? 'globe' : 'mercator' });
      if (map.getLayer('world-buildings')) map.setLayoutProperty('world-buildings','visibility',on?'visible':'none');
      updateTerrain();
      map.easeTo({ pitch: on && closeView ? 52 : 0, bearing: on ? map.getBearing() : 0, duration: reduced() ? 0 : 280 });
    },
    overview() {
      map.easeTo({ zoom:fitGlobe(), pitch:0, bearing:0, duration:reduced() ? 0 : 600 });
    },
    setGrid(on) {
      gridOn = on;
      if (!on) {
        gridCell = '';
        if (map.getLayer('world-grid-selection')) map.setFilter('world-grid-selection', ['==',['get','key'],'']);
      }
      updateGrid();
    },
    show(stops) {
      rows = stops;
      if (!ready) return;
      if (rows.length) loadStops();
      const data = { ...empty(), features: rows.map(row => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [row.lng,row.lat] },
        properties: { id: row.id, icon: 'heart-'+category(row) }
      })) };
      const key = JSON.stringify(data);
      if (key !== lastData) {
        lastData = key;
        map.getSource('stairs').setData(data);
        if (!rows.length) {
          removeMissingHearts(new Set());
          updateStopModels([]);
        }
      }
    },
    destroy() {
      if (gone) return;
      gone = true;
      unsubscribeMotion();
      hideAvatar();
      for (const marker of heartButtons.values()) marker.remove();
      heartButtons.clear();
      container.remove();
      // MapLibre calls WEBGL_lose_context during removal. Forcing context
      // loss can block Chromium's software renderer while other canvases are
      // active. Let the browser reclaim the detached context after normal cleanup.
      setTimeout(() => {
        const canvas = map.getCanvas();
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (!gl) { map.remove(); return; }
        const getExtension = gl.getExtension;
        gl.getExtension = name => name === 'WEBGL_lose_context' ? null : getExtension.call(gl, name);
        try { map.remove(); }
        finally { gl.getExtension = getExtension; }
      }, 0);
    }
  };
}
