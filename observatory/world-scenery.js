// Cartography for the World map. Layer data comes from OpenFreeMap and Mapterhorn.
// Canopies are illustrative scenery sampled inside mapped parks and woods.
const source = 'buildings';
// Surveyed KMKU boundary from data/campus-osm.geojson (OSM way 463269144).
const campus = {"type":"Polygon","coordinates":[[[100.5403277,5.3481612],[100.5403313,5.3488908],[100.5402669,5.3493331],[100.5402492,5.3495533],[100.5400945,5.3518018],[100.5399924,5.3532596],[100.5387238,5.3535],[100.538528,5.353484],[100.5382168,5.3531101],[100.538241,5.353038],[100.5378708,5.3526107],[100.5370455,5.3523002],[100.5369044,5.3519417],[100.5365287,5.3507954],[100.5365817,5.3502681],[100.5367346,5.349727],[100.5371789,5.3488081],[100.5376081,5.3488508],[100.5387527,5.3484879],[100.5403277,5.3481612]]]};
const elevation = 'world-elevation';
export const planetUrl = 'https://tiles.openfreemap.org/planet';
export const offlinePlanet = 'data:application/json,' + encodeURIComponent(JSON.stringify({
  tilejson:'3.0.0',tiles:['data:application/x-protobuf;base64,'],minzoom:0,maxzoom:0
}));
const placeName = ['coalesce', ['get','name:latin'], ['get','name']];
const kind = ['get','class'];
const geometry = ['geometry-type'];
const classes = types => ['in',kind,['literal',types]];
const atZoom = (start, low, end, high) => ['interpolate',['linear'],['zoom'],start,low,end,high];

export const worldSky = atmosphere => ({
  'sky-color':'rgba(14,26,57,0.2)', 'horizon-color':'#99c8cc', 'fog-color':'#c3d9cd',
  'sky-horizon-blend':0.65, 'horizon-fog-blend':0.78, 'fog-ground-blend':0.87,
  'atmosphere-blend':atmosphere ? 0.46 : 0
});

export const worldLight = { anchor:'map', color:'#fff0d8', intensity:0.54, position:[1.5,225,53] };

function random(seed) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export function addWorldStars(container) {
  const canvas = document.createElement('canvas');
  canvas.className = 'world-stars';
  canvas.setAttribute('aria-hidden','true');
  canvas.width = 800;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 150; i++) {
    const x = Math.floor(random(i + 1) * canvas.width), y = Math.floor(random(i + 190) * canvas.height);
    const bright = i % 23 === 0;
    ctx.fillStyle = bright ? '#d7faff' : `rgba(205,223,255,${0.16 + random(i + 500) * 0.45})`;
    ctx.fillRect(x,y,bright ? 2 : 1,bright ? 2 : 1);
    if (bright) {
      ctx.fillStyle = '#719bc5';
      ctx.fillRect(x - 3,y,8,1);
      ctx.fillRect(x,y - 3,1,8);
    }
  }
  container.prepend(canvas);
}

export function addWorldScenery(map, { in3D, performanceMode, buildingUrl }) {
  const add = layer => map.addLayer(layer,'cluster');
  const vector = (id, type, sourceLayer, paint, extras = {}) =>
    add({ id, type, source, 'source-layer':sourceLayer, paint, ...extras });
  add({ id:'world-vector-ground', type:'background', paint:{ 'background-color':'#e5e0c2' } });
  map.addSource(source, {
    type:'vector', url:navigator.onLine ? planetUrl : offlinePlanet,
    attribution:'<a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
  });
  map.addSource(elevation, {
    type:'raster-dem', tiles:['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
    encoding:'terrarium', tileSize:512, maxzoom:12,
    attribution:'<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>'
  });
  vector('land-cover','fill','landcover',{
    'fill-color':['match',kind,'wood','#8daf81','grass','#b1cb8d','scrub','#b4be87','sand','#e9d29a',
      'wetland','#92c2a2',['ice','glacier'],'#f6f7f1','#c9d6a1']
  });
  vector('land-use','fill','landuse',{
    'fill-color':['match',kind,'residential','#e2d9c6','industrial','#ded2c6','commercial','#ebdccc',
      'cemetery','#a8bb8c',['pitch','track'],'#a9c18e',['school','college','university'],'#e5d5b3',['farmland','farmyard'],'#d8ce95',['orchard','plantation'],'#a3bc77','hospital','#eed1ce','#e7ddc3']
  },{ minzoom:7 });
  vector('parks','fill','park',{ 'fill-color':'#a5c58b', 'fill-opacity':0.68 },{
    filter:['==',geometry,'Polygon']
  });
  vector('world-park-edges','line','park',{
    'line-color':'#729f7b','line-width':atZoom(11,0.6,17,1.6),'line-opacity':0.6
  },{ minzoom:11, filter:['==',geometry,'Polygon'] });

  if (!performanceMode) add({
    id:'world-relief', type:'hillshade', source:elevation, minzoom:9, maxzoom:15,
    layout:{ visibility:in3D && navigator.onLine ? 'visible' : 'none' },
    paint:{
      'hillshade-illumination-anchor':'map','hillshade-illumination-direction':315,
      'hillshade-shadow-color':'#454766','hillshade-highlight-color':'#fff4db',
      'hillshade-accent-color':'#707461','hillshade-exaggeration':0.54
    }
  });
  vector('water','fill','water',{ 'fill-color':atZoom(2,'#4e9eb0',15,'#74bfc4') });
  if (!performanceMode) {
    const glints = document.createElement('canvas');
    glints.width = glints.height = 64;
    const ctx = glints.getContext('2d');
    ctx.fillStyle = '#effff8';
    for (let i = 0; i < 9; i++) ctx.fillRect(random(i+3)*60,random(i+18)*60,3+random(i+31)*7,1);
    map.addImage('world-water-glints',ctx.getImageData(0,0,64,64),{pixelRatio:2});
    vector('world-water-glints','fill','water',{ 'fill-pattern':'world-water-glints','fill-opacity':.23 },{minzoom:13});
  }
  vector('world-shorelines','line','water',{
    'line-color':'#3c8998','line-width':atZoom(6,0.4,16,1.7),'line-opacity':0.62
  },{ minzoom:6 });
  vector('world-streams','line','waterway',{
    'line-color':'#6faeb2','line-width':atZoom(11,0.45,18,3.2)
  },{ minzoom:11 });
  // Natural Earth shaded relief, reprojected as a single low-zoom Mercator tile.
  map.addSource('world-atlas',{
    type:'raster', tiles:[new URL('../assets/maps/world-relief.webp',import.meta.url).href], tileSize:512, maxzoom:0
  });
  add({
    id:'world-atlas-relief', type:'raster', source:'world-atlas', maxzoom:6,
    paint:{ 'raster-opacity':atZoom(3,1,6,0), 'raster-fade-duration':0, 'raster-saturation':0.12, 'raster-contrast':0.08 }
  });
  vector('world-boundaries','line','boundary',{
    'line-color':'#786987','line-width':atZoom(3,0.7,10,1.4),'line-opacity':0.75,'line-dasharray':[3,2]
  },{ filter:['==',['get','admin_level'],2] });

  add({id:'world-ground-dusk',type:'background',minzoom:7,
    paint:{'background-color':'#1b284a','background-opacity':0}});
  const major = classes(['motorway','trunk','primary','secondary']);
  const path = classes(['path','track']);
  const rail = classes(['rail','transit']);
  const minor = ['all',['!',major],['!',path],['!',rail]];
  const roads = [
    ['local-roads', minor, 11, [0.9,8], ['#bcaf9a','#fff6e4']],
    ['main-roads', major, 6, [1.45,12], ['#bb925b','#fbe0a3']],
    ['paths', path, 14, [0.7,2.6], ['#a09973','#f4e9c9']]
  ];
  // Draw all kerbs before road surfaces so crossing roads meet cleanly.
  for (const [part,index,scale] of [['edge',0,1.6],['surface',1,1]]) {
    for (const [id,filter,minzoom,widths,colors] of roads) {
      vector(id+'-'+part,'line','transportation',{
        'line-color':colors[index],'line-width':atZoom(11,widths[0]*scale,18,widths[1]*scale)
      },{
        minzoom, filter:['all',['==',geometry,'LineString'],filter],
        layout:{ 'line-join':'round','line-cap':'round' }
      });
    }
  }
  vector('world-railways','line','transportation',{
    'line-color':'#8a7d8d','line-width':atZoom(12,0.75,18,2.1),'line-dasharray':[2,2]
  },{ minzoom:12, filter:['all',['==',geometry,'LineString'],rail] });

  const bridge = ['all',['==',['get','brunnel'],'bridge'],['!',rail]];
  for (const [id,color,width] of [['edge','#857e75',11],['deck','#fff0ce',8]]) {
    vector('world-bridge-'+id,'line','transportation',{
      'line-color':color,'line-width':atZoom(13,width / 4,18,width)
    },{ minzoom:13, filter:bridge, layout:{ 'line-join':'round' } });
  }
  vector('world-road-glow','line','transportation',{
    'line-color':'#ffca79','line-width':atZoom(11,2,18,12),'line-blur':2,'line-opacity':0
  },{ minzoom:11,filter:major });

  map.addSource('world-structures',{ type:'vector', tiles:[buildingUrl], minzoom:13, maxzoom:14,
    attribution:'<a href="https://docs.overturemaps.org/attribution">© Overture Maps Foundation</a>' });
  const visible = ['all',['>', ['distance',campus],0],['!=',['get','is_underground'],true],
    ['!', ['has','hide_3d']]];
  const height = ['max',2,['coalesce',['get','height'],['get','render_height'],
    ['*',3.1,['coalesce',['get','num_floors'],['match',kind,['apartments','hospital','office'],4,'industrial',3,2]]]]];
  const stone = ['interpolate',['linear'],height,0,'#c8b6a7',12,'#dbcabb',45,'#bfbacd',180,'#919eb9'];
  const structures = (id,type,paint,extras) => add({ id,type,source:'world-structures','source-layer':'building',paint,filter:visible,...extras });
  structures('world-building-footprints','fill',{ 'fill-color':stone,'fill-outline-color':'#a99892' },{ minzoom:13 });
  const layout = { visibility:in3D ? 'visible' : 'none' };
  const walls = { 'fill-extrusion-color':stone,'fill-extrusion-vertical-gradient':true,
    'fill-extrusion-opacity':atZoom(15,0,15.55,1),
    'fill-extrusion-base':['coalesce',['get','min_height'],['get','render_min_height'],0],
    'fill-extrusion-height':height };
  structures('world-buildings','fill-extrusion',walls,{ minzoom:15,layout,
    filter:['all',visible,['!=',['get','has_parts'],true]] });
  structures('world-building-parts','fill-extrusion',walls,{ minzoom:15,layout,'source-layer':'building_part' });
  if (!performanceMode) {
    map.addSource('world-isolines',{ type:'geojson',data:featureCollection([]) });
    add({ id:'world-contours',type:'line',source:'world-isolines',minzoom:12,
      paint:{ 'line-width':0.8,'line-color':'#776c58','line-opacity':0.35 } });
  }

  const largePlace = ['match',kind,['continent','country','state','city'],true,false];
  const labels = [
    ['world-places-major','place',2,'point',largePlace,atZoom(2,11,11,17),'#29354a'],
    ['world-place-names','place',5,'point',['!',largePlace],atZoom(6,10,15,14),'#344659'],
    ['world-road-names','transportation_name',14,'line',true,atZoom(14,10,18,13),'#514655'],
    ['world-waters','water_name',8,'point',['==',geometry,'Point'],atZoom(8,10,16,13),'#235267']
  ];
  for (const [id,layer,minzoom,placement,filter,size,color] of labels) {
    vector(id,'symbol',layer,{
      'text-color':color,'text-halo-color':id === 'world-waters' ? '#d9f0df' : '#fff5db','text-halo-width':1.25
    },{
      minzoom, filter:['all',['has','name'],filter],
      layout:{
        'text-field':placeName, 'text-font':['Noto Sans Regular'], 'text-size':size, 'symbol-placement':placement,
        'symbol-sort-key':['coalesce',['get','rank'],99], 'text-max-width':10, 'text-padding':5
      }
    });
  }

  addLandmarkIcons(map);
  const types = ['park','garden','zoo','peak','viewpoint','museum','attraction','monument','castle','rail','airport','stadium','college','university','school','hospital','bus','place_of_worship'];
  const icon = ['match',kind,
    ['park','garden','zoo'],'grove',['peak','viewpoint'],'summit',
    ['museum','attraction','monument','castle'],'culture',['rail','airport'],'transport','place'];
  vector('world-landmarks','symbol','poi',{
    'text-color':'#273d48','text-halo-color':'#fff8df','text-halo-width':1.5
  },{
    minzoom:14,
    filter:['all',['has','name'],['==',geometry,'Point'],
      ['any',classes(types),['<=',['coalesce',['get','rank'],99],7]]],
    layout:{
      'icon-image':['concat','world-poi-',icon],'icon-size':atZoom(14,0.8,17,1),
      'text-field':placeName,'text-font':['Noto Sans Regular'],'text-size':atZoom(14,10,17,12),
      'text-anchor':'top','text-offset':[0,1.1],'text-max-width':10,'text-padding':4,'text-optional':true,
      'symbol-sort-key':['coalesce',['get','rank'],99]
    }
  });
}

function addLandmarkIcons(map) {
  const icons = [
    ['grove','#326d55','M12 5 18 15H14V19H10V15H6Z'],
    ['summit','#3c6683','M4 17 10 7 13 12 16 9 20 17Z'],
    ['culture','#805b85','M5 10 12 5 19 10ZM6 18H18V20H6ZM7 11H9V18H7ZM11 11H13V18H11ZM15 11H17V18H15Z'],
    ['transport','#485b94','M7 6H17V16H7ZM7 19 10 15 11 16 9 19ZM15 19 13 16 14 15 17 19Z'],
    ['place','#856538','M12 6 18 12 12 18 6 12Z']
  ];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  for (const [id,color,path] of icons) {
    ctx.clearRect(0,0,24,24);
    ctx.beginPath();
    ctx.arc(12,12,10.4,0,Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff4d8';
    ctx.stroke();
    ctx.fillStyle = '#fff4d8';
    ctx.fill(new Path2D(path));
    map.addImage('world-poi-'+id,ctx.getImageData(0,0,48,48),{ pixelRatio:2 });
  }
}

const featureCollection = features => ({ type:'FeatureCollection', features });
