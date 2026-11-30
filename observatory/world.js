const empty = () => ({ type: 'FeatureCollection', features: [] });
export const wrap = lng => ((lng + 180) % 360 + 360) % 360 - 180;
export function viewport(bounds) {
  const w = bounds.getWest(), e = bounds.getEast(), s = bounds.getSouth(), n = bounds.getNorth();
  if (e-w > 3 || n-s > 2) return null;
  return { w: wrap(w), s: Math.max(-86, s), e: wrap(e), n: Math.min(86, n) };
}

export function createWorld({ container, browse, select, basemap }) {
  const ML = window.maplibregl;
  const map = new ML.Map({
    container, center: [100.5385, 5.3505], zoom: 4,
    maxZoom: 19, maxPitch: 65, pitch: 55, bearing: -15, dragRotate: true, pitchWithRotate: true, touchPitch: true,
    pixelRatio: 1, fadeDuration: 0, attributionControl: false,
    style: {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        stairs: { type: 'geojson', data: empty(), cluster: true, clusterRadius: 32, clusterMaxZoom: 17 }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#202944' } },
        { id: 'cluster', type: 'circle', source: 'stairs', filter: ['has','point_count'],
          paint: { 'circle-radius': 14, 'circle-color': '#735bd1', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } },
        { id: 'stop', type: 'symbol', source: 'stairs', filter: ['!', ['has','point_count']],
          layout: { 'icon-image': ['case', ['get','visited'], 'visited-heart', 'heart'], 'icon-allow-overlap': true } }
      ]
    }
  });
  map.addControl(new ML.AttributionControl({ compact: false }), 'bottom-right');
  map.addControl(new ML.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  map.addControl(new ML.ScaleControl(), 'bottom-left');
  let ready = false, gone = false, rows = [], lastData, stopLayer = null, modelKeys = '';
  let avatar, avatarMarker, avatarFix, avatarVersion = 0;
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
      map.addLayer(avatar);
      avatar.moveTo(lng,lat,true);
      avatar.show(true);
    } catch (_) { /* The position marker remains usable. */ }
  }
  const visibleStops = () => {
    if (!stopLayer || !ready || gone || !map.getLayer('stop')) return;
    const ids = new Set(map.queryRenderedFeatures({ layers: ['stop'] }).map(f => f.properties.id));
    const visible = rows.filter(row => ids.has(row.id));
    const key = JSON.stringify(visible.map(row => [row.id, row.lng, row.lat, row.visited]));
    if (key === modelKeys) return;
    modelKeys = key;
    stopLayer.set(visible.map(row => ({ key: row.id, id: row.id, lng: row.lng, lat: row.lat, cat: row.visited ? 1 : 2, dx: 0 })));
  };
  const refresh = () => { if (ready && !gone) browse(viewport(map.getBounds())); };
  let in3D = true, terrainFailed = false;
  function updateTerrain() {
    if (gone || !ready || !map.getSource('world-elevation')) return;
    const enable = in3D && !terrainFailed && map.getZoom() >= 9;
    if (enable !== !!map.getTerrain()) {
      map.setTerrain(enable ? { source:'world-elevation', exaggeration:1 } : null);
    }
  }
  map.on('moveend', () => { updateTerrain(); refresh(); });
  let lastVisibilityCheck = 0;
  map.on('render', () => {
    const now = performance.now();
    if (stopLayer && now - lastVisibilityCheck >= 250) {
      lastVisibilityCheck = now;
      visibleStops();
    }
  });
  map.on('error', e => { if (e.sourceId === 'world-elevation') { terrainFailed = true; updateTerrain(); return; } if (!gone) basemap(e.sourceId === 'buildings' ? '3D buildings are unavailable. The map and staircase list remain available.' : 'Map tiles may be unavailable. You can still browse shared stops and use coordinates.'); });
  map.on('sourcedata', e => {
    if (!gone && e.sourceId === 'base' && e.tile?.state === 'loaded') basemap('');
  });
  map.on('load', () => {
    if (gone) return;
    const heart = ['.##.##.','#######','#######','.#####.','..###..','...#...'];
    for (const [id, color] of [['heart','#e95a85'], ['visited-heart','#f3ca64']]) {
      const c = document.createElement('canvas');
      c.width = c.height = 24;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#202944';
      ctx.fillRect(0,0,24,24);
      ctx.fillStyle = color;
      heart.forEach((row,y) => [...row].forEach((pixel,x) => { if (pixel === '#') ctx.fillRect(1+x*3,3+y*3,3,3); }));
      map.addImage(id, ctx.getImageData(0,0,24,24));
    }
    ready = true;
    refresh();
    map.addSource('base', {
      type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256, maxzoom: 19,
      attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
    });
    map.addLayer({ id: 'base', type: 'raster', source: 'base' }, 'cluster');
    map.addSource('buildings', {
      type: 'vector', url: 'https://tiles.openfreemap.org/planet',
      attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
    });
    map.addLayer({
      id: 'world-buildings', type: 'fill-extrusion', source: 'buildings', 'source-layer': 'building', minzoom: 14,
      filter: ['!', ['has', 'hide_3d']],
      layout: { visibility: in3D ? 'visible' : 'none' },
      paint: {
        'fill-extrusion-color': '#b6a8c8',
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 0],
        'fill-extrusion-opacity': 0.86
      }
    }, 'cluster');
    map.addSource('world-elevation', {
      type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
      encoding: 'terrarium', tileSize:512, maxzoom:12,
      attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'
    });
    updateTerrain();
    for (const [id, sourceLayer, minzoom, placement] of [
      ['world-place-names', 'place', 6, 'point'],
      ['world-road-names', 'transportation_name', 14, 'line'],
      ['world-landmarks', 'poi', 16, 'point']
    ]) {
      map.addLayer({
        id, type: 'symbol', source: 'buildings', 'source-layer': sourceLayer, minzoom,
        filter: ['has','name'],
        layout: {
          'text-field': ['coalesce',['get','name:latin'],['get','name']],
          'text-font': ['Noto Sans Regular'], 'text-size': 12, 'symbol-placement': placement,
          'text-max-width': 10, 'text-padding': 4
        },
        paint: { 'text-color': '#2f2843', 'text-halo-color': '#fff9f3', 'text-halo-width': 1.5 }
      }, 'cluster');
    }
    import('./stops3d.js').then(({ createStopLayer }) => {
      if (gone) return;
      stopLayer = createStopLayer({
        ML, url: new URL('../assets/models/heart-stop.glb', import.meta.url).href,
        colours: { 1: '#f3ca64', 2: '#d484cf', 3: '#ef8e86' },
        heightAt: altitude, terrainOn: () => !!map.getTerrain(), shown: () => true,
        motion: () => !reduced(),
        ambient: () => true, night: () => true,
        onReady: () => {
          if (gone) return;
          container.classList.add('world-stops3d');
          map.setPaintProperty('stop', 'icon-opacity', 0.01);
          modelKeys = '';
          visibleStops();
        },
        onError: () => { stopLayer = null; }
      });
      map.addLayer(stopLayer, 'stop');
    }).catch(() => { stopLayer = null; });
  });
  map.on('click', e => {
    const { x, y } = e.point;
    if (map.queryRenderedFeatures(e.point, { layers:['cluster'] }).length) return;
    const [hit] = map.queryRenderedFeatures([[x-16,y-12],[x+16,y+48]], { layers:['stop'] });
    const row = hit && rows.find(row => row.id === hit.properties.id);
    if (row) {
      stopLayer?.select(row.id);
      select(row);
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
      const q = map.project([row.lng,row.lat]);
      return [Math.round(q.x-container.clientWidth/2), Math.round(q.y-container.clientHeight/2-26)];
    },
    set3D(on) {
      in3D = on;
      if (map.getLayer('world-buildings')) map.setLayoutProperty('world-buildings','visibility',on?'visible':'none');
      updateTerrain();
      map.easeTo({ pitch: on ? 55 : 0, bearing: on ? -15 : 0, duration: 0 });
    },
    show(stops) {
      rows = stops;
      if (!ready) return;
      const data = { ...empty(), features: rows.map(row => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [row.lng,row.lat] },
        properties: { id: row.id, visited: row.visited === true }
      })) };
      const key = JSON.stringify(data);
      if (key !== lastData) {
        lastData = key;
        map.getSource('stairs').setData(data);
        modelKeys = '';
        if (stopLayer) stopLayer.set([]);
      }
    },
    destroy() {
      if (gone) return;
      gone = true;
      hideAvatar();
      container.remove();
      // MapLibre 4.7 calls WEBGL_lose_context during removal. Forcing context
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
