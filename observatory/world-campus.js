// The world tiles leave KMKU clear for the same local footprints and models
// as the campus view. Load them only when the campus enters a street-level view.
export function worldCampus(map, ML, { mode, in3D, performanceMode, lighting }) {
  const source = 'world-campus', center = [100.5385,5.3505];
  let closed = false, loading, model, look, version = 0;
  const visible = () => {
    if (map.getZoom() < 14) return false;
    const b = map.getBounds(), shift = 360*Math.round((map.getCenter().lng-center[0])/360);
    return b.getWest() <= 100.5404+shift && b.getEast() >= 100.5365+shift &&
      b.getSouth() <= 5.3536 && b.getNorth() >= 5.3481;
  };
  const layout = (id,show) => {
    const value = show ? 'visible' : 'none';
    if (map.getLayer(id) && map.getLayoutProperty(id,'visibility') !== value) map.setLayoutProperty(id,'visibility',value);
  };
  function sync() {
    const show = visible() && in3D();
    layout('models',show);
    layout('world-campus-blocks',show && !model?.ready);
  }
  async function update() {
    if (closed) return;
    sync();
    if (!visible()) return;
    if (!map.getSource(source)) {
      map.addSource(source,{type:'geojson',data:new URL('../data/campus-osm.geojson',import.meta.url).href,
        attribution:'<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'});
      map.addLayer({id:'world-campus-lawn',type:'fill',source,minzoom:14,filter:['==','kind','campus'],
        paint:{'fill-color':'#9eaf85','fill-opacity':.46}},'world-road-glow');
      map.addLayer({id:'world-campus-paths',type:'line',source,minzoom:14,filter:['in','kind','footway_covered','road','road_major'],
        paint:{'line-width':2,'line-color':'#ece2cf'}},'world-road-glow');
      map.addLayer({id:'world-campus-blocks',type:'fill-extrusion',source,minzoom:14,
        filter:['in','kind','building','roof','water_tower'],
        paint:{'fill-extrusion-height':['match',['get','kind'],'water_tower',12,'roof',3,7],
          'fill-extrusion-color':'#ba9f8b'}},'cluster');
      sync();
    }
    if (performanceMode || !in3D() || look === mode()) return;
    look = mode();
    const generation = ++version;
    if (model && map.getLayer('models')) map.removeLayer('models');
    model = null;
    sync();
    // An offline first visit may have only the local footprints cached.
    let library;
    try { library = await (loading ||= import('./models3d.js')); }
    catch { loading = null; return; }
    if (closed || generation !== version) return;
    model = library.createModelLayer({ML,look:look === 'fantasy' ? 'night' : 'day',
      url:new URL('../assets/models/campus-'+look+'.glb',import.meta.url).href,
      heightAt:(lng,lat) => map.queryTerrainElevation([lng,lat]) ?? map.queryTerrainElevation(center) ?? 0,
      terrainOn:() => !!map.getTerrain(),quality:() => 'low',sky:lighting,
      onReady:() => { if (!closed && generation === version) sync(); }});
    map.addLayer(model,'cluster');
    sync();
  }
  return {update,light:() => model?.light(lighting()),destroy() { closed = true; ++version; }};
}
