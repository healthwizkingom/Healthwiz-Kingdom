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
  const within=['within',{type:'MultiPolygon',coordinates:rings.map(ring=>[ring])}];
  const water=['all',['==',['geometry-type'],'Point'],['has','name'],['==',['get','class'],'lake'],within];
  const poi=['all',['==',['geometry-type'],'Point'],within,
    ['any',['in',['get','subclass'],['literal',['park','mosque','lake','pitch','sports_centre','stadium']]],
      ['in',['get','class'],['literal',['park','pitch','sports_centre','stadium']]]]];
  for (const [id,layer,filter] of [['poi-shrines','poi',poi],['lake-shrines','water_name',water]]) {
    map.addLayer({id,type:'circle',source:'buildings','source-layer':layer,minzoom:13,filter,
      paint:{'circle-radius':6,'circle-color':'#87e3cf','circle-stroke-color':'#34596d','circle-stroke-width':2}},'cluster');
  }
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
export async function walkingLoop(fix,km,map,signal) {
  if(!fix || Date.now()-fix.time>90000 || !inMalaysia(fix.lng,fix.lat) || !(fix.accuracy<=40)) throw Error('Use your location in Malaysia and wait for an accurate GPS fix.');
  if (![1,3,5].includes(km)) throw Error('Choose a 1, 3 or 5 km route.');
  const start=[fix.lng,fix.lat], bearing=Math.random()*2*Math.PI;
  let radius=km*1000/4;
  for(let attempt=0;attempt<3;attempt++){
    if(attempt) await new Promise(resolve=>setTimeout(resolve,1100));
    const waypoints=[start,...[bearing,bearing+Math.PI/3].map(a=>[start[0]+radius*Math.cos(a)/(111320*Math.cos(start[1]*Math.PI/180)), start[1]+radius*Math.sin(a)/111320]),start];
    const url='https://routing.openstreetmap.de/routed-foot/route/v1/driving/'+waypoints.map(p=>p.map(n=>n.toFixed(5)).join(',')).join(';');
    const response=await fetch(url+'?overview=full&geometries=geojson&steps=false',{signal});
    if(!response.ok) throw Error('Walking directions are unavailable. Try again later.');
    const route=(await response.json()).routes?.[0], line=route?.geometry?.coordinates;
    if(!line?.length || !route.distance) continue;
    if(route.distance>=km*800 && route.distance<=km*1200 && line.every(([x,y])=>inMalaysia(x,y)) &&
      HWGps.dist(fix.lat,fix.lng,line[0][1],line[0][0])<=80) {
      const heights=line.map(p=>map.getTerrain()?map.queryTerrainElevation(p):null);
      const ascent=heights.every(Number.isFinite)?heights.reduce((sum,h,i)=>sum+(i?Math.max(0,h-heights[i-1]):0),0):null;
      return {line,distance:route.distance,ascent,km};
    }
    radius*=Math.max(.4,Math.min(2,km*1000/route.distance));
  }
  throw Error('No walking loop near that length was found from this location.');
}
