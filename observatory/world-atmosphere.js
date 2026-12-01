import { skyLook, skyState, sun } from './sky.js';

const clamp = value => Math.max(0,Math.min(1,value));
const radians = Math.PI/180;

// Solar altitude at each texel of one Mercator world tile. Regenerated once
// per minute at overview zoom, independent of the user's phone timezone.
function nightTile(now) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d'), pixels = ctx.createImageData(256,256);
  const noon = sun(now,0,0);
  const vertical = Math.sin(noon.alt*radians), horizon = Math.cos(noon.alt*radians);
  const north = horizon*Math.cos(noon.az*radians), east = horizon*Math.sin(noon.az*radians);
  const equator = Array.from({length:256},(_,i) => {
    const lon = ((i+0.5)/256*360-180)*radians;
    return vertical*Math.cos(lon) + east*Math.sin(lon);
  });
  for (let y = 0; y < 256; y++) {
    const lat = Math.atan(Math.sinh(Math.PI*(1-2*(y+0.5)/256)));
    const a = Math.sin(lat)*north, b = Math.cos(lat);
    for (let x = 0; x < 256; x++) {
      const i = (y*256+x)*4;
      pixels.data[i] = 13; pixels.data[i+1] = 22; pixels.data[i+2] = 58;
      pixels.data[i+3] = 132*clamp((0.06-a-b*equator[x])/0.22);
    }
  }
  ctx.putImageData(pixels,0,0);
  return canvas.toDataURL();
}

export function worldAtmosphere(map,container,{ mode, reduced, performanceMode, position, illuminate }) {
  const weather = document.createElement('div');
  weather.className = 'world-weather';
  weather.setAttribute('aria-hidden','true');
  map.getCanvasContainer().append(weather);
  let signature, minute = -1, regions = HWKingdom.all();
  function update() {
    if (document.hidden || !map.getLayer('world-road-glow')) return;
    const now = new Date(), clock = Math.floor(+now/60000);
    if (clock !== minute && map.getZoom() < 7) {
      minute = clock;
      const tiles = [nightTile(now)], source = map.getSource('world-night');
      if (source) source.setTiles(tiles);
      else {
        map.addSource('world-night',{ type:'raster',tiles,tileSize:256,maxzoom:0 });
        map.addLayer({ id:'world-terminator',source:'world-night',type:'raster',maxzoom:7,
          paint:{ 'raster-opacity':['interpolate',['linear'],['zoom'],5,1,7,0],'raster-fade-duration':0 } },'world-boundaries');
      }
    }
    const {lng,lat} = position() || map.getCenter(), look = mode();
    const effect = look !== 'fantasy' || reduced() ? '' : regions.some(r => r.flourish) ? 'spores' :
      regions.every(r => r.lv < 2) ? 'rain' : '';
    const key = [clock,lng.toFixed(1),lat.toFixed(1),look,effect,map.getZoom() >= 12].join('/');
    if (key === signature) return;
    signature = key;
    weather.dataset.effect = map.getZoom() >= 12 ? effect : '';
    const state = skyState({now,lng,lat}), palette = skyLook(state,look);
    const night = clamp((5-state.alt)/13);
    const [,az,polar] = palette.light.position;
    map.setSky({...palette.sky,'atmosphere-blend':performanceMode ? 0 : palette.sky['atmosphere-blend']});
    map.setLight(palette.light);
    illuminate({ az, alt:90-polar, night },palette);
    map.setPaintProperty('world-road-glow','line-opacity',night*(look === 'fantasy' ? .6 : .42));
    for (const layer of ['world-buildings','world-building-parts']) {
      map.setPaintProperty(layer,'fill-extrusion-pattern',night > .65 ? 'world-evening-windows' : null);
    }
    if (map.getLayer('world-relief')) map.setPaintProperty('world-relief','hillshade-illumination-direction',az);
    if (map.getLayer('world-shadows')) {
      const length = Math.min(12,3/Math.tan((90-polar)*radians));
      map.setPaintProperty('world-shadows','fill-translate',[-length*Math.sin(az*radians),length*Math.cos(az*radians)]);
    }
    if (map.getLayer('world-water-glints')) map.setPaintProperty('world-water-glints','fill-opacity',.12+.16*(1-night));
    // A single translucent layer tones ground, greenery and water together.
    // Road casings, rooftops and labels stay above it.
    map.setPaintProperty('world-ground-dusk','background-opacity',night*.48);
  }
  const timer = setInterval(update,60000);
  const off = HWEvents.on('kingdom:state',() => { regions = HWKingdom.all(); update(); });
  document.addEventListener('visibilitychange',update);
  return { update,destroy() { clearInterval(timer); off(); document.removeEventListener('visibilitychange',update); weather.remove(); } };
}
