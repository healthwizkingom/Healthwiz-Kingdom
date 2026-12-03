import {rings,totalCells} from './malaysia.js';

const side = .006, width = Math.sqrt(3)*side;
const outlines = rings.map(ring => ({ring, west:Math.min(...ring.map(p=>p[0])), east:Math.max(...ring.map(p=>p[0])),
  south:Math.min(...ring.map(p=>p[1])), north:Math.max(...ring.map(p=>p[1]))}));
export function inMalaysia(lng,lat) {
  return outlines.some(({ring,west,east,south,north})=>{
    if (lng<west || lng>east || lat<south || lat>north) return false;
    let inside=false;
    for(let i=1;i<ring.length;i++){
      const [x,y]=ring[i-1], [u,v]=ring[i];
      if ((y>lat)!==(v>lat) && lng < x+(u-x)*(lat-y)/(v-y)) inside=!inside;
    }
    return inside;
  });
}
const center=(q,r)=>[width*(q+r/2),1.5*side*r];
export function cellAt(lng,lat) {
  const r=lat/(1.5*side), q=lng/width-r/2, s=-q-r;
  let x=Math.round(q), y=Math.round(r), z=Math.round(s);
  const dx=Math.abs(x-q), dy=Math.abs(y-r), dz=Math.abs(z-s);
  if(dx>dy && dx>dz) x=-y-z;
  else if(dy>dz) y=-x-z;
  return [x,y];
}
const collection=features=>({type:'FeatureCollection',features});
const point=(name,coordinates)=>({type:'Feature',properties:{name},geometry:{type:'Point',coordinates}});
const book=()=>st.ex.territory && typeof st.ex.territory==='object' && !Array.isArray(st.ex.territory) ? st.ex.territory : {};
export function visit(fix) {
  if (!(Number.isFinite(fix.accuracy) && fix.accuracy>=0 && fix.accuracy<=40) || !inMalaysia(fix.lng,fix.lat)) return;
  const cell=cellAt(fix.lng,fix.lat);
  const visited=book();
  if (!inMalaysia(...center(...cell)) || visited[cell]) return false;
  visited[cell]=1;
  st.ex.territory=visited;
  save();
  return true;
}
export function explored() {
  const n=Object.keys(book()).length;
  return (100*n/totalCells).toFixed(n && n<100 ? 5 : 2)+'% explored · '+n+' Flourishing cells';
}
export function addExploration(map) {
  const beacons=[['Kolej MARA Kulim',[100.5385,5.3505]],['Penang Bridge',[100.35,5.353]],['KLCC',[101.712,3.158]],['Mount Kinabalu',[116.558,6.075]]];
  map.addSource('landmarks',{type:'geojson',data:collection(beacons.map(([n,p])=>point(n,p)))});
  map.addLayer({id:'landmark-glow',type:'circle',source:'landmarks',maxzoom:13,
    paint:{'circle-radius':15,'circle-color':'#fff0a1','circle-opacity':.34,'circle-blur':.9}},'cluster');
  map.addLayer({id:'landmark-beacons',type:'circle',source:'landmarks',maxzoom:13,
    paint:{'circle-radius':5,'circle-color':'#ffe89c','circle-stroke-color':'#cd9535','circle-stroke-width':2}},'cluster');
  map.addSource('territory',{type:'geojson',data:collection([])});
  map.addLayer({id:'territory-mist',type:'fill',source:'territory',paint:{
    'fill-color':['case',['get','visited'],'#6ed797','#616477'],'fill-opacity':.17,'fill-outline-color':'#999a9a'}},'world-road-glow');
}
export function showTerritory(map) {
  const source=map.getSource('territory');
  if (!source) return;
  const b=map.getBounds(), cells=[];
  if(map.getZoom()>=11 && b.getEast()-b.getWest()<1 && b.getNorth()-b.getSouth()<1){
    const visited=book();
    for(let r=Math.floor(b.getSouth()/(1.5*side))-1;r<=Math.ceil(b.getNorth()/(1.5*side))+1;r++){
      for(let q=Math.floor(b.getWest()/width-r/2)-1;q<=Math.ceil(b.getEast()/width-r/2)+1;q++){
        const [x,y]=center(q,r);
        if (!inMalaysia(x,y)) continue;
        const ring=Array.from({length:6},(_,i)=>{const a=(60*i+30)*Math.PI/180;return [x+side*Math.cos(a),y+side*Math.sin(a)];});
        cells.push({type:'Feature',properties:{visited:!!visited[[q,r]]},geometry:{type:'Polygon',coordinates:[[...ring,ring[0]]]}});
      }
    }
  }
  source.setData(collection(cells));
}
const routeCache = new Map();
const valhallaTurns = {9:'right',10:'right',11:'right',12:'uturn',13:'uturn',14:'left',15:'left',16:'left',40:'stairs'};
function decodeShape(shape) {
  const line = [];
  let offset = 0, lat = 0, lng = 0;
  function read() {
    let shift = 0, value = 0, byte;
    do {
      byte = shape.charCodeAt(offset++) - 63;
      if (!(byte >= 0 && byte <= 63) || shift > 28) throw Error('Invalid route geometry');
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return (value & 1) ? ~(value >> 1) : value >> 1;
  }
  while (offset < shape.length) {
    lat += read(); lng += read();
    line.push([lng / 1e6, lat / 1e6]);
  }
  return line;
}
function checkRouteAbort(signal) {
  if (signal?.aborted) throw new DOMException('Route request cancelled', 'AbortError');
}
async function routeJSON(url, signal, timeout) {
  checkRouteAbort(signal);
  const request = new AbortController(), abort = () => request.abort();
  const timer = setTimeout(abort,timeout);
  signal?.addEventListener('abort',abort,{once:true});
  try {
    const response = await fetch(url,{signal:request.signal});
    if (!response.ok) throw Error('Walking directions are unavailable. Try again later.');
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}
async function valhalla(waypoints, signal) {
  const query = {costing:'pedestrian', units:'kilometers', locations:waypoints.map(([lon,lat]) =>
    ({lat:+lat.toFixed(5),lon:+lon.toFixed(5),radius:80}))};
  const {trip} = await routeJSON('https://valhalla1.openstreetmap.de/route?json='+encodeURIComponent(JSON.stringify(query)),signal,4500);
  const line = [], turns = [];
  for (const leg of trip.legs) {
    const points = decodeShape(leg.shape), offset = line.length;
    for (const m of leg.maneuvers) {
      const kind = valhallaTurns[m.type];
      if (kind && points[m.begin_shape_index]) turns.push({kind,index:offset+m.begin_shape_index});
    }
    line.push(...points);
  }
  return {line, turns, distance:trip.summary.length*1000};
}
async function osrm(waypoints, signal) {
  const coordinates = waypoints.map(p=>p.map(n=>n.toFixed(5)).join(',')).join(';');
  // The routed-foot service uses a pedestrian graph. The profile segment is its OSRM compatibility path.
  const {routes} = await routeJSON('https://routing.openstreetmap.de/routed-foot/route/v1/driving/'+coordinates+
    '?overview=full&geometries=geojson&steps=true',signal,6500);
  const route = routes?.[0], line = route?.geometry?.coordinates;
  if (!line) return null;
  const turns = [];
  let offset = 0;
  for (const leg of route.legs || []) {
    for (const {maneuver:m} of leg.steps) {
      if (!m || ['arrive','depart'].includes(m.type)) continue;
      const kind = /left/.test(m.modifier) ? 'left' : /right/.test(m.modifier) ? 'right' : m.modifier==='uturn' ? 'uturn' : '';
      if (!kind) continue;
      const index = line.findIndex(([lng,lat],i)=>i>=offset && lng===m.location[0] && lat===m.location[1]);
      if (index >= 0) { turns.push({kind,index}); offset=index+1; }
    }
  }
  return {line, turns, distance:route.distance};
}
export async function walkingLoop(fix,km,map,signal) {
  if(!fix || Date.now()-fix.time>90000 || !inMalaysia(fix.lng,fix.lat) || !(fix.accuracy<=40)) throw Error('Use your location in Malaysia and wait for an accurate GPS fix.');
  if (![1,3,5].includes(km)) throw Error('Choose a 1, 3 or 5 km route.');
  const start=[fix.lng,fix.lat], bearing=Math.random()*2*Math.PI, key=start.map(n=>n.toFixed(4)).join(',')+'|'+km;
  const cached=routeCache.get(key);
  if (cached && Date.now()-cached.at<15*60000) return cached.route;
  if (globalThis.navigator?.onLine === false) throw Error('Reconnect to generate a walking loop.');
  let radius=km*1000/4, preferValhalla=true;
  for(let attempt=0;attempt<4;attempt++){
    if (attempt) await new Promise(resolve=>setTimeout(resolve,1100));
    if (attempt===3 && !preferValhalla) break;
    if (attempt===3) preferValhalla=false;
    checkRouteAbort(signal);
    const angle=bearing+attempt*Math.PI/2;
    const waypoints=[start,...[angle,angle+Math.PI/3].map(a=>[start[0]+radius*Math.cos(a)/(111320*Math.cos(start[1]*Math.PI/180)), start[1]+radius*Math.sin(a)/111320]),start];
    let route;
    if (preferValhalla) {
      try { route=await valhalla(waypoints,signal); }
      catch { checkRouteAbort(signal); preferValhalla=false; }
    }
    route ||= await osrm(waypoints,signal);
    const {line,distance,turns} = route || {};
    if(!line?.length || !(distance>0)) continue;
    if(distance>=km*800 && distance<=km*1200 && line.every(([x,y])=>inMalaysia(x,y)) &&
      [line[0],line.at(-1)].every(([lng,lat])=>HWGps.dist(fix.lat,fix.lng,lat,lng)<=80)) {
      const sample = line.filter((p,i)=>i%Math.ceil(line.length/256)===0 || i===line.length-1);
      const heights=map.getTerrain() ? sample.map(p=>map.queryTerrainElevation(p)) : [];
      const ascent=heights.length && heights.every(Number.isFinite)?heights.reduce((sum,h,i)=>sum+(i?Math.max(0,h-heights[i-1]):0),0):null;
      const plan = {line,distance,ascent,km};
      if (turns.length) {
        let metres = 0;
        const offsets = line.map(([lng,lat],i) => {
          if (i) metres += HWGps.dist(lat,lng,line[i-1][1],line[i-1][0]);
          return metres;
        });
        plan.turns = turns.map(({kind,index}) => ({kind,lng:line[index][0],lat:line[index][1],at:offsets[index]}));
      }
      routeCache.set(key,{at:Date.now(),route:plan});
      if (routeCache.size>12) routeCache.delete(routeCache.keys().next().value);
      return plan;
    }
    radius*=Math.max(.4,Math.min(2,km*1000/distance));
  }
  throw Error('No walking loop near that length was found from this location.');
}
