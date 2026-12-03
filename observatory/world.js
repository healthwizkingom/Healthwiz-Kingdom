import {addExploration,showTerritory,explored,visit,walkingLoop,inMalaysia} from './exploration.js';
import { worldCampus } from './world-campus.js';
import { buildingProtocol } from './building-tiles.js';
import { worldAtmosphere } from './world-atmosphere.js';
import { terrainContours } from './world-contours.js';
import { addWorldScenery, addWorldStars, planetUrl, offlinePlanet, worldLight, worldSky } from './world-scenery.js';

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

export function createWorld({ container, browse, select, basemap, gridStatus, explorationStatus, photoFor, selectScout, pinAt, pinError }) {
  const ML = window.maplibregl;
  const performanceMode = document.documentElement.classList.contains('hw-q-performance');
  const mobile = matchMedia('(pointer: coarse), (max-width: 600px)').matches;
  const fitGlobe = () => overviewZoom + Math.log2(Math.min(1, Math.max(240, Math.min(container.clientWidth, container.clientHeight)) / 480));
  const baseStyle = () => ({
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
  });
  const map = new ML.Map({
    container, center: [100.5385, 5.3505], zoom: fitGlobe(),
    maxZoom: 19, maxPitch: 65, dragRotate: true, pitchWithRotate: true, touchPitch: true,
    pixelRatio: performanceMode ? 1 : Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5),
    maxTileCacheSize: mobile ? 24 : 30, canvasContextAttributes:{antialias:false},
    fadeDuration: 0, attributionControl: { compact:true },
    style:baseStyle()
  });
  addWorldStars(container);
  map.addControl(new ML.NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
  map.addControl(new ML.ScaleControl(), 'bottom-left');
  let ready = false, gone = false, active = true, contextLost = false, rows = [], lastData;
  let avatar, avatarMarker, avatarFix, avatarPath, recoveryAvatar, avatarVersion = 0;
  let stopLayer, loadingStops, stopChooser, visibleKey, styleVersion=0, questRoute;
  let in3D = true, terrainFailed = false, closeView = false;
  let gridOn = false, gridCell = '', gridBounds = '';
  const altitude = (lng, lat) => map.queryTerrainElevation([lng,lat]) || 0;
  const reduced = () => HWUI.reduced();
  let following = false, lighting, contourTimer;
  const mode = () => HWCampus.state.mode;
  const buildings = buildingProtocol(ML,() => ready ? map.getSource('buildings')?.tiles?.[0] : undefined);
  let skyLighting, weather, scouts = [], picking = false, satellite = false, pinCamera;
  const scoutData = () => ({...empty(), features:scouts.map(row => ({
    type:'Feature', properties:{id:row.id}, geometry:{type:'Point',coordinates:[row.lng,row.lat]}
  }))});
  function drawScouts() {
    const source = map.getSource('scouts');
    if (source) source.setData(scoutData());
    else {
      map.addSource('scouts',{type:'geojson',data:scoutData(),attribution:'© OpenStreetMap contributors'});
      map.addLayer({id:'world-scout-pins',type:'circle',source:'scouts',minzoom:14,
        paint:{'circle-radius':7,'circle-color':'#47a89a','circle-opacity':.9,
          'circle-stroke-width':2,'circle-stroke-color':'#fff'}});
    }
  }
  function drawSatellite() {
    if (!ready || contextLost) return;
    if (!satellite && map.getSource('stair-satellite')) {
      map.removeLayer('stair-satellite');
      map.removeSource('stair-satellite');
    } else if (satellite && !map.getSource('stair-satellite')) {
      map.addSource('stair-satellite',{type:'raster',tileSize:256,maxzoom:19,
        tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        attribution:'Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community'});
      map.addLayer({id:'stair-satellite',type:'raster',source:'stair-satellite'});
    }
  }
  function pinMode(on) {
    if (on === picking || (on && !ready)) return;
    picking = on;
    if (on) {
      pinCamera = {pitch:map.getZoom()>=detailZoom?map.getPitch():in3D?55:0,bearing:map.getBearing()};
      following = false;
      map.jumpTo({pitch:0,bearing:0,zoom:Math.max(map.getZoom(),17)});
    } else {
      satellite = false;
      drawSatellite();
      if (ready) map.jumpTo(pinCamera);
      pinCamera = null;
    }
    stopLayer?.pause(picking || !active || contextLost);
    updateTerrain();
    if (ready) campus.update();
  }
  const createCampus = () => worldCampus(map,ML,{in3D:() => in3D && !picking,lighting:() => skyLighting});
  let campus = createCampus();
  const createAtmosphere = () => worldAtmosphere(map,{ mode,performanceMode,active:()=>active && !contextLost,position:() => avatarFix,conditions:() => weather,
    illuminate(value,palette) { lighting = value; skyLighting = palette; avatar?.light(value); campus.light(); stopLayer?.night(value.night>.5); } });
  let atmosphere = createAtmosphere();
  function scheduleContours() {
    if (performanceMode || contourTimer || !ready || gone || !active || contextLost) return;
    contourTimer = setTimeout(() => {
      contourTimer = null;
      if (!ready || !active || contextLost || map.isMoving()) return;
      const source = map.getSource('world-isolines');
      if (source) source.setData(in3D && map.getTerrain() && map.getZoom() >= 12 ?
        terrainContours(map.getBounds(),point => map.queryTerrainElevation(point),map.getZoom()) : empty());
    },250);
  }
  map.on('dragstart',() => { following = false; });
  function hideAvatar() {
    ++avatarVersion;
    following = false;
    avatarFix = avatarPath = null;
    container.classList.remove('world-avatar-ready');
    avatar?.show(false);
    avatarMarker?.remove();
    avatarMarker = null;
  }

  async function showAvatar(lng, lat, path, fix = {}) {
    if (!active || contextLost) return;
    avatarPath=path;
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
  const photos = new Map();
  const unsubscribeMotion = HWEvents.on('motion:changed', () => {
    stopLayer?.replace();
    if (avatarFix) avatar?.show(closeView);
    atmosphere.update();
  });
  const individualStops = ['!', ['has','point_count']];
  function openStop(hits) {
    stopChooser?.remove();
    if (hits.length===1) return select(hits[0]);
    const list=document.createElement('div');
    list.className='world-stop-choices';
    for (const row of hits) {
      const button=document.createElement('button');
      button.type='button';
      button.className='g';
      button.textContent=row.name;
      button.onclick=()=>{stopChooser.remove();select(row);};
      list.append(button);
    }
    stopChooser=new ML.Popup({offset:38,maxWidth:'220px'}).setLngLat([hits[0].lng,hits[0].lat]).setDOMContent(list).addTo(map);
  }
  function visibleStops() {
    if (!ready || gone || !active || contextLost) return;
    const clustered = map.getZoom() < individualStopZoom && rows.length > 1;
    if (clustered && !map.isSourceLoaded('stairs')) return;
    const unclustered = clustered
      ? new Set(map.querySourceFeatures('stairs', { filter:individualStops }).map(f => f.properties.id))
      : null;
    const center = map.getCenter().lng;
    const margin = 100;
    const visible = [];
    for (const row of rows) {
      if (unclustered && !unclustered.has(row.id)) continue;
      const lng = wrapNear(row.lng,center);
      const point = map.project([lng,row.lat]);
      if (point.x < -margin || point.y < -margin ||
        point.x > container.clientWidth + margin || point.y > container.clientHeight + margin) continue;
      visible.push({key:row.id,lng,lat:row.lat,cat:category(row),photo:row.photo || photos.get(row.id)?.src});
    }
    if (!stopLayer) {
      if (!visible.length || loadingStops) return;
      const version=styleVersion;
      loadingStops = import('./stops3d.js').then(({createStopLayer})=>{
        if (gone || version!==styleVersion) return;
        stopLayer=createStopLayer({ML,colours,url:new URL('../assets/models/heart-stop.glb',import.meta.url).href,
          floating:true,glowStrength:.32,heightAt:altitude,terrainOn:()=>!!map.getTerrain(),
          shown:()=>!picking,motion:()=>!reduced(),ambient:()=>!performanceMode,night:()=>lighting?.night>.5,
          inRange:stop=>{
            const viewer=avatarFix || map.getCenter();
            return (avatarFix || map.getZoom()>=15) && HWGps.dist(viewer.lat,viewer.lng,stop.lat,stop.lng)<180;
          },
          onError:()=>{if(!gone) basemap('The 3D stair models could not load. Use the staircase list to open a stop.');}});
        map.addLayer(stopLayer);
        stopLayer.pause(picking || !active || contextLost);
        visibleStops();
      }).catch(()=>{if(!gone) basemap('The 3D stair models could not load. Use the staircase list to open a stop.');});
      return;
    }
    const key=JSON.stringify(visible.map(({photo,...stop})=>stop));
    if (key!==visibleKey) {
      visibleKey=key;
      stopLayer.set(visible);
    }
    const byId = new Map(rows.map(row=>[row.id,row]));
    const visibleIds = new Set(visible.map(stop=>stop.key));
    for (const id of photos.keys()) {
      if (photos.size<=64) break;
      if (!visibleIds.has(id)) photos.delete(id);
    }
    for (const stop of visible) {
      const row=byId.get(stop.key);
      if (stop.photo) {stopLayer.setPhoto(stop.key,stop.photo);continue;}
      if (!row.has_photo || photos.has(stop.key)) continue;
      const entry={src:null};
      photos.set(stop.key,entry);
      photoFor(stop.key).then(src=>{
        entry.src=src;
        if (!gone && src) visibleStops();
      });
    }
  }
  const refresh = () => { if (ready && !gone && active && !contextLost) browse(viewport(map.getBounds())); };
  function updateTerrain() {
    if (gone || !active || contextLost || !ready || !map.getSource('world-elevation')) return;
    const enable = !picking && in3D && navigator.onLine && !terrainFailed && map.getZoom() >= 14;
    if (map.getLayer('world-relief')) map.setLayoutProperty('world-relief','visibility',in3D && navigator.onLine && !terrainFailed ? 'visible' : 'none');
    if (enable !== !!map.getTerrain()) {
      map.setTerrain(enable ? { source:'world-elevation', exaggeration:1 } : null);
      stopLayer?.terrainChanged();
    }
  }
  function updateGrid() {
    if (!ready) return;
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
    if (!in3D || picking) return;
    const pitch = close ? 55 : 0;
    if (Math.abs(map.getPitch() - pitch) <= 1) return;
    map.easeTo({ pitch, duration: reduced() ? 0 : 280 });
    return true;
  }
  map.on('moveend', () => {
    if (!ready || gone || !active || contextLost || updateView()) return;
    updateTerrain();
    updateGrid();
    showTerritory(map);
    scheduleContours();
    atmosphere.update();
    campus.update();
    refresh();
  });
  let lastVisibilityCheck = 0;
  map.on('render', () => {
    if (!active || contextLost || document.hidden) return;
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
  // Clear the invalid GPU objects while the context is still lost. MapLibre
  // keeps the camera and canvas; context restoration builds fresh layers.
  map.on('webglcontextlost', () => {
    if (gone || contextLost) return;
    contextLost=true;
    ready=false;
    clearTimeout(contourTimer);
    contourTimer=null;
    ++styleVersion;
    recoveryAvatar=avatarFix && {fix:avatarFix,path:avatarPath};
    stopLayer?.pause(true);
    hideAvatar();
    map.stop();
    if (map.getTerrain()) map.setTerrain(null);
    campus.destroy();
    atmosphere.destroy();
    stopChooser?.remove();
    map.setStyle(null);
    stopLayer=loadingStops=avatar=visibleKey=lastData=null;
    gridBounds='';
    basemap('Graphics paused. Waiting for the map to recover.');
  });
  map.on('webglcontextrestored', () => {
    if (gone) return;
    contextLost=false;
    campus=createCampus();
    atmosphere=createAtmosphere();
    map.setStyle(baseStyle());
  });
  map.on('error', e => {
    if (gone || contextLost) return;
    if (e.sourceId === 'stair-satellite') {
      if (satellite) { satellite=false; drawSatellite(); pinError?.(); }
      return;
    }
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
    if (e.sourceId==='world-elevation' && e.tile?.state==='loaded') stopLayer?.terrainChanged();
    if (gone || !ready || e.sourceId !== 'buildings' || e.tile?.state !== 'loaded') return;
    if (map.getLayer('base') && map.getLayoutProperty('base','visibility') !== 'none') {
      map.setLayoutProperty('base','visibility','none');
      map.setLayoutProperty('world-vector-ground','visibility','visible');
      basemap('');
    }
  });
  map.on('style.load', () => {
    if (gone) return;
    ready = true;
    basemap('');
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
    if (questRoute) drawLoop(questRoute);
    if (scouts.length) drawScouts();
    drawSatellite();
    if (recoveryAvatar && active) {
      const {fix,path}=recoveryAvatar;
      showAvatar(fix.lng,fix.lat,path,fix);
    }
    recoveryAvatar=null;
    campus.update();
    refresh();
  });
  map.on('click', e => {
    if (!ready || gone) return;
    if (picking) return pinAt?.(e.lngLat.wrap());
    if (map.getLayer('world-scout-pins')) {
      const feature = map.queryRenderedFeatures(e.point,{layers:['world-scout-pins']})[0];
      if (feature) return selectScout?.(scouts.find(row => row.id === feature.properties.id));
    }
    const hits=stopLayer?.hitTest(e.point) || [];
    if (hits.length) {
      const hitIds=new Set(hits);
      const matching=rows.filter(row=>hitIds.has(row.id));
      if (matching.length) return openStop(matching);
    }
    if (!gridOn || !gridBounds || map.queryRenderedFeatures(e.point, { layers:['cluster'] }).length) return;
    const column = tileColumn(wrap(e.lngLat.lng));
    const key = gridZoom + '/' + column + '/' + tileRow(e.lngLat.lat);
    gridCell = gridCell === key ? '' : key;
    map.setFilter('world-grid-selection', ['==',['get','key'],gridCell]);
    updateGrid();
  });
  map.on('click','cluster', async e => {
    if (picking || stopLayer?.hitTest(e.point).length) return;
    const feature = e.features[0];
    try {
      const zoom = await map.getSource('stairs').getClusterExpansionZoom(feature.properties.cluster_id);
      if (!gone) map.jumpTo({ center: feature.geometry.coordinates, zoom });
    } catch (_) { /* The viewport may have changed before expansion. */ }
  });
  function drawLoop(route) {
    const data={type:'Feature',properties:{},geometry:{type:'LineString',coordinates:route.line}};
    if(map.getSource('quest')) map.getSource('quest').setData(data);
    else {map.addSource('quest',{type:'geojson',data});map.addLayer({id:'quest-path',type:'line',source:'quest',paint:{'line-width':4,'line-color':'#8053b4'}},'cluster');}
  }
  return {
    map, refresh,visit,inMalaysia,
    get ready() { return ready; },
    setWeather(value) { weather=value; atmosphere.update(); },
    showScouts(value) { scouts=value; if (ready && (value.length || map.getSource('scouts'))) drawScouts(); },
    pinMode,
    setSatellite(on) { satellite=picking && on; drawSatellite(); },
    loop:(km,signal)=>walkingLoop(avatarFix,km,map,signal),
    showLoop(route) {
      questRoute=route;
      if (ready) drawLoop(route);
      const bounds=new ML.LngLatBounds();
      route.line.forEach(p=>bounds.extend(p));
      following=false;
      map.fitBounds(bounds,{padding:40,duration:reduced()?0:500});
    },
    focusStop(row) {
      stopLayer?.select(row.id);
      following = false;
      map.easeTo({center:[wrapNear(row.lng,map.getCenter().lng),row.lat],zoom:Math.max(17,map.getZoom()),duration:reduced()?0:550});
    },
    showAvatar, hideAvatar,
    heartOffset(row) {
      const q = stopLayer?.screenOf(row.id);
      if (q) return [Math.round(q.x-container.clientWidth/2), Math.round(q.y-container.clientHeight/2)];
      const ground = map.project([wrapNear(row.lng,map.getCenter().lng),row.lat]);
      return [Math.round(ground.x-container.clientWidth/2), Math.round(ground.y-container.clientHeight/2-26)];
    },
    set3D(on) {
      in3D = on;
      if (!ready) return;
      for (const id of ['world-buildings','world-building-parts','world-contours']) {
        if (map.getLayer(id)) map.setLayoutProperty(id,'visibility',on ? 'visible' : 'none');
      }
      updateTerrain();
      if (ready && active && !contextLost) campus.update();
      map.jumpTo({pitch:on && map.getZoom()>=detailZoom ? 55 : 0,bearing:on ? map.getBearing() : 0});
    },
    setActive(on) {
      if (active===on || gone) return;
      active=on;
      stopLayer?.pause(picking || !active || contextLost);
      if (!on) {
        clearTimeout(contourTimer);
        contourTimer=null;
        hideAvatar();
        map.stop();
        return;
      }
      if (contextLost) return;
      map.resize();
      updateTerrain();
      if (ready) campus.update();
      atmosphere.update();
      refresh();
      map.triggerRepaint();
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
        if (ready && map.getLayer('world-grid-selection')) map.setFilter('world-grid-selection', ['==',['get','key'],'']);
      }
      updateGrid();
    },
    show(stops) {
      rows = stops;
      if (!ready || !active || contextLost) return;
      const data = { ...empty(), features: rows.map(row => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [row.lng,row.lat] },
        properties: { id: row.id }
      })) };
      const key = JSON.stringify(data);
      if (key !== lastData) {
        lastData = key;
        map.getSource('stairs').setData(data);
      }
      visibleStops();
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
      hideAvatar();
      stopChooser?.remove();
      photos.clear();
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
