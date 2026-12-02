import {addExploration,showTerritory,explored,visit,walkingLoop,inMalaysia} from './exploration.js';
import { worldCampus } from './world-campus.js';
import { buildingProtocol } from './building-tiles.js';
import { worldAtmosphere } from './world-atmosphere.js';
import { terrainContours } from './world-contours.js';
import { addWorldScenery, addWorldStars, planetUrl, offlinePlanet, worldCanopies, worldLight, worldSky } from './world-scenery.js';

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

export function createWorld({ container, browse, select, basemap, gridStatus, explorationStatus, photoFor }) {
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
      sky: worldSky(!performanceMode),
      light: worldLight,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {
        stairs: { type: 'geojson', data: empty(), cluster: true, clusterRadius: 32, clusterMaxZoom: individualStopZoom - 1 }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#29395c' } },
        { id: 'cluster', type: 'circle', source: 'stairs', filter: ['has','point_count'],
          paint: { 'circle-radius': 14, 'circle-color': '#735bd1', 'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } }
      ]
    }
  });
  addWorldStars(container);
  map.addControl(new ML.AttributionControl({ compact: true }), 'bottom-right');
  map.addControl(new ML.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  map.addControl(new ML.ScaleControl(), 'bottom-left');
  let ready = false, gone = false, rows = [], lastData;
  let avatar, avatarMarker, avatarFix, avatarVersion = 0;
  let in3D = true, terrainFailed = false, closeView = false;
  let gridOn = false, gridCell = '', gridBounds = '';
  let canopyTimer, canopySignature = '';
  const altitude = (lng, lat) => map.queryTerrainElevation([lng,lat]) || 0;
  let slowFrames=0, constrained=false, frameAt=0;
  const reduced = () => constrained || matchMedia('(prefers-reduced-motion: reduce)').matches ||
    /\bhw-(still|q-performance)\b/.test(document.documentElement.className);
  let following = false, lighting, contourTimer;
  const mode = () => HWCampus.state.mode;
  const buildings = buildingProtocol(ML,() => map.getSource('buildings')?.tiles?.[0]);
  let skyLighting;
  const campus = worldCampus(map,ML,{in3D:() => in3D,lighting:() => skyLighting});
  const atmosphere = worldAtmosphere(map,container,{ mode,reduced,performanceMode,position:() => avatarFix,
    illuminate(value,palette) { lighting = value; skyLighting = palette; avatar?.light(value); campus.light(); } });
  function scheduleContours() {
    if (performanceMode || contourTimer || !ready || gone) return;
    contourTimer = setTimeout(() => {
      contourTimer = null;
      const source = map.getSource('world-isolines');
      if (source && !map.isMoving()) source.setData(in3D && map.getTerrain() && map.getZoom() >= 12 ?
        terrainContours(map.getBounds(),point => map.queryTerrainElevation(point),map.getZoom()) : empty());
    },250);
  }
  map.on('dragstart',() => { following = false; });
  function hideAvatar() {
    ++avatarVersion;
    following = false;
    avatarFix = null;
    container.classList.remove('world-avatar-ready');
    avatar?.show(false);
    avatarMarker?.remove();
    avatarMarker = null;
  }

  async function showAvatar(lng, lat, path, fix = {}) {
    const version = ++avatarVersion;
    const first = !avatarFix;
    avatarFix = { ...fix,lng,lat,time:Date.now() };
    if (fix.source==='gps' && visit(avatarFix)) {
      if (!map.isMoving()) showTerritory(map);
      explorationStatus?.(explored());
    }
    if (first) following = true;
    if (!avatar?.ready) {
      avatarMarker ||= new ML.Marker({ color:'#9067db', opacityWhenCovered:'1' }).setLngLat([lng,lat]).addTo(map);
      avatarMarker.setLngLat([lng,lat]);
    }
    if (avatar) {
      container.classList.toggle('world-avatar-ready',avatar.ready);
      const duration = avatar.moveTo(lng,lat,first,fix);
      avatar.show(map.getZoom() >= detailZoom);
      if (following && !first) map.easeTo({ center:[wrapNear(lng,map.getCenter().lng),lat],duration,easing:t => t });
      return;
    }
    try {
      const { createAvatarLayer } = await import('./avatar.js');
      if (gone || version !== avatarVersion) return;
      avatar = createAvatarLayer({
        ML, url: new URL('../' + path, import.meta.url).href,
        heightAt: altitude, terrainOn: () => !!map.getTerrain(),
        reduced, mode,
        onReady: () => {
          if (gone || !avatarFix) return;
          if (lighting) avatar.light(lighting);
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
  let stopChooser;
  const unsubscribeMotion = HWEvents.on('motion:changed', () => { if (avatarFix) avatar?.show(closeView); atmosphere.update(); });
  const individualStops = ['!', ['has','point_count']];
  function removeMissingHearts(ids) {
    for (const [id, marker] of heartButtons) {
      if (!ids.has(id)) { marker.remove(); heartButtons.delete(id); }
    }
  }
  function openStop(row, event) {
    stopChooser?.remove();
    const overlapping = event.detail ? rows.filter(item => {
      const box=heartButtons.get(item.id)?.getElement().getBoundingClientRect();
      return box && event.clientX>=box.left && event.clientX<=box.right &&
        event.clientY>=box.top && event.clientY<=box.bottom;
    }) : [row];
    if (overlapping.length<2) return select(row);
    const list=document.createElement('div');
    list.className='world-stop-choices';
    for (const item of overlapping) {
      const button=document.createElement('button');
      button.type='button';
      button.className='g';
      button.textContent=item.name;
      button.onclick=()=>{stopChooser.remove();select(item);};
      list.append(button);
    }
    stopChooser=new ML.Popup({offset:38,maxWidth:'220px'}).setLngLat([row.lng,row.lat]).setDOMContent(list).addTo(map);
  }
  function setBadge(button, row) {
    if (row.has_photo && !row.photo && !button.dataset.requested) {
      button.dataset.requested='1';
      photoFor(row.id).then(src=>{
        if(src && button.isConnected) {row.photo=src;setBadge(button,row);}
        else if(!src) delete button.dataset.requested;
      });
    }
    if (button.firstChild && (!row.photo || button.querySelector('img')?.getAttribute('src') === row.photo)) return;
    const badge = document.createElement('span');
    badge.className = 'world-heart';
    badge.style.backgroundColor = colours[category(row)];
    if (row.photo) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = row.photo;
      badge.append(img);
    }
    button.replaceChildren(badge);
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
      const existing = heartButtons.get(row.id);
      if (existing) { setBadge(existing.getElement(), row); continue; }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'g world-heart-button';
      btn.setAttribute('aria-label', 'Open stop: ' + row.name);
      btn.title = row.name;
      btn.onclick = e => {
        e.stopPropagation();
        const current = rows.find(item => item.id === row.id);
        if (current) openStop(current,e);
      };
      setBadge(btn,row);
      heartButtons.set(row.id, new ML.Marker({ element:btn, anchor:'bottom', pitchAlignment:'viewport', rotationAlignment:'viewport' })
        .setLngLat([row.lng,row.lat]).addTo(map));
    }
  };
  const refresh = () => { if (ready && !gone) browse(viewport(map.getBounds())); };
  function updateTerrain() {
    if (gone || !ready || !map.getSource('world-elevation')) return;
    const enable = in3D && navigator.onLine && !terrainFailed && map.getZoom() >= detailZoom;
    if (map.getLayer('world-relief')) map.setLayoutProperty('world-relief','visibility',in3D && navigator.onLine && !terrainFailed ? 'visible' : 'none');
    if (enable !== !!map.getTerrain()) {
      map.setTerrain(enable ? { source:'world-elevation', exaggeration:1 } : null);
    }
  }
  function scheduleCanopies() {
    if (performanceMode || gone || canopyTimer !== undefined) return;
    canopyTimer = setTimeout(() => {
      canopyTimer = undefined;
      const source = map.getSource('world-canopies');
      if (!source) return;
      const drawTrees = in3D && map.getZoom() >= 15;
      const data = drawTrees ? worldCanopies([
        ...map.querySourceFeatures('buildings', { sourceLayer:'park' }),
        ...map.querySourceFeatures('buildings', { sourceLayer:'landcover', filter:['==',['get','class'],'wood'] })
      ],map.getCenter(),map.getBounds()) : empty();
      const signature = JSON.stringify(data);
      if (signature !== canopySignature) {
        canopySignature = signature;
        source.setData(data);
      }
    },120);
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
    if (!ready || gone || updateView()) return;
    updateTerrain();
    updateGrid();
    showTerritory(map);
    scheduleContours();
    atmosphere.update();
    campus.update();
    scheduleCanopies();
    refresh();
  });
  let lastVisibilityCheck = 0;
  map.on('render', () => {
    const now = performance.now(), elapsed=now-frameAt;
    frameAt=now;
    if (!constrained && !document.hidden && map.isMoving()) {
      slowFrames = elapsed>34 && elapsed<250 ? slowFrames+1 : 0;
      if (slowFrames>=12) {
        constrained=true;
        if(map.getLayer('world-shadows')) map.setLayoutProperty('world-shadows','visibility','none');
        atmosphere.update();
      }
    }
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
    if (e.sourceId === 'buildings' && navigator.onLine) {
      if (map.getLayer('world-vector-ground')) showRasterFallback();
      basemap('Detailed map tiles are unavailable. The base map and staircase list remain available.');
      return;
    }
    basemap('Map tiles may be unavailable. You can still browse shared stops and use coordinates.');
  });
  function connectivity() {
    if (!ready || gone) return;
    terrainFailed = false;
    map.getSource('buildings')?.setUrl(navigator.onLine ? planetUrl : offlinePlanet);
    map.getSource('world-structures')?.setTiles([buildings.url]);
    if (map.getLayer('base')) map.setLayoutProperty('base','visibility','none');
    map.setLayoutProperty('world-vector-ground','visibility','visible');
    updateTerrain();
    scheduleContours();
    basemap(navigator.onLine ? '' : 'Offline. Local campus details are available at KMKU.');
  }
  window.addEventListener('online',connectivity);
  window.addEventListener('offline',connectivity);
  map.on('sourcedata', e => {
    if (!gone && e.sourceId === 'world-elevation' && e.tile?.state === 'loaded') scheduleContours();
    if (gone || e.sourceId !== 'buildings' || e.tile?.state !== 'loaded') return;
    scheduleCanopies();
    if (map.getLayer('base') && map.getLayoutProperty('base','visibility') !== 'none') {
      map.setLayoutProperty('base','visibility','none');
      map.setLayoutProperty('world-vector-ground','visibility','visible');
      basemap('');
    }
  });
  map.on('load', () => {
    if (gone) return;
    if (!in3D) map.setProjection({ type:'mercator' });
    ready = true;
    refresh();
    addWorldScenery(map,{ in3D, performanceMode,buildingUrl:buildings.url });
    addExploration(map);
    explorationStatus?.(explored());
    atmosphere.update();
    updateTerrain();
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
  map.on('click', e => {
    if (!ready || gone) return;
    if (!gridOn || !gridBounds || map.queryRenderedFeatures(e.point, { layers:['cluster'] }).length) return;
    const column = tileColumn(wrap(e.lngLat.lng));
    const key = gridZoom + '/' + column + '/' + tileRow(e.lngLat.lat);
    gridCell = gridCell === key ? '' : key;
    map.setFilter('world-grid-selection', ['==',['get','key'],gridCell]);
    updateGrid();
  });
  map.on('click','cluster', async e => {
    const feature = e.features[0];
    try {
      const zoom = await map.getSource('stairs').getClusterExpansionZoom(feature.properties.cluster_id);
      if (!gone) map.jumpTo({ center: feature.geometry.coordinates, zoom });
    } catch (_) { /* The viewport may have changed before expansion. */ }
  });
  return {
    map, refresh,visit,inMalaysia,
    loop:(km,signal)=>walkingLoop(avatarFix,km,map,signal),
    showLoop(route) {
      const data={type:'Feature',properties:{},geometry:{type:'LineString',coordinates:route.line}};
      if(map.getSource('quest')) map.getSource('quest').setData(data);
      else {map.addSource('quest',{type:'geojson',data});map.addLayer({id:'quest-path',type:'line',source:'quest',paint:{'line-width':4,'line-color':'#8053b4'}},'cluster');}
      const bounds=new ML.LngLatBounds();
      route.line.forEach(p=>bounds.extend(p));
      following=false;
      map.fitBounds(bounds,{padding:40,duration:reduced()?0:500});
    },
    checkShrine(){
      if (!avatarFix || Date.now()-avatarFix.time>60000 || !(avatarFix.accuracy<=35) || !inMalaysia(avatarFix.lng,avatarFix.lat)) return 'Use your location in Malaysia and wait for an accurate fix.';
      const found=['poi-shrines','lake-shrines'].flatMap(id=>{
        const layer=map.getLayer(id);
        return layer ? map.querySourceFeatures('buildings',{sourceLayer:layer.sourceLayer,filter:map.getFilter(id)}) : [];
      }).map(f=>({f,d:HWGps.dist(avatarFix.lat,avatarFix.lng,f.geometry.coordinates[1],f.geometry.coordinates[0])}))
        .filter(item=>item.d<=50).sort((a,b)=>a.d-b.d)[0]?.f;
      if(!found) return 'Walk within 50 metres of a marked shrine and zoom in to check in.';
      const kind=found.properties.subclass || found.properties.class;
      const key=kind+'@'+found.geometry.coordinates.map(v=>v.toFixed(4)).join(',');
      const visited=st.ex.shrines ||= {}, name=found.properties.name || kind;
      if(visited[key]) return name+' · Already discovered.';
      visited[key]=1;gain(5,'Discovered '+String(name).replace(/[<>&]/g,''));save();
      return name+' · Shrine discovered (+5 XP).';
    },
    focusStop(row) {
      following = false;
      map.easeTo({center:[wrapNear(row.lng,map.getCenter().lng),row.lat],zoom:Math.max(17,map.getZoom()),duration:reduced()?0:550});
    },
    showAvatar, hideAvatar,
    heartOffset(row) {
      const q = map.project([wrapNear(row.lng,map.getCenter().lng),row.lat]);
      return [Math.round(q.x-container.clientWidth/2), Math.round(q.y-container.clientHeight/2-26)];
    },
    set3D(on) {
      in3D = on;
      if (ready) map.setProjection({ type:on ? 'globe' : 'mercator' });
      for (const layer of ['world-buildings','world-building-parts','world-rooftops','world-part-rooftops','world-shadows','world-trees','world-contours']) {
        if (map.getLayer(layer)) map.setLayoutProperty(layer,'visibility',on && !(layer==='world-shadows' && constrained) ? 'visible' : 'none');
      }
      updateTerrain();
      campus.update();
      scheduleCanopies();
      map.easeTo({ pitch: on && closeView ? 52 : 0, bearing: on ? map.getBearing() : 0, duration: reduced() ? 0 : 280 });
    },
    setMode() { campus.update(); atmosphere.update(); avatar?.setMode(mode()); if (lighting) avatar?.light(lighting); },
    releaseFollow() { following = false; },
    overview() {
      following = false;
      map.easeTo({ center:[104,4], zoom:fitGlobe(), pitch:0, bearing:0, duration:reduced() ? 0 : 600 });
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
      visibleStops();
      const data = { ...empty(), features: rows.map(row => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [row.lng,row.lat] },
        properties: { id: row.id }
      })) };
      const key = JSON.stringify(data);
      if (key !== lastData) {
        lastData = key;
        map.getSource('stairs').setData(data);
        if (!rows.length) removeMissingHearts(new Set());
      }
    },
    destroy() {
      if (gone) return;
      gone = true;
      unsubscribeMotion();
      clearTimeout(contourTimer);
      campus.destroy();
      atmosphere.destroy();
      buildings.destroy();
      window.removeEventListener('online',connectivity);
      window.removeEventListener('offline',connectivity);
      clearTimeout(canopyTimer);
      hideAvatar();
      stopChooser?.remove();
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
