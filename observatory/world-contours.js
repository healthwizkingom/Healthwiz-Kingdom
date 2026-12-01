// Sample the already loaded terrain on a world-aligned grid. Split each cell into
// two triangles so saddles have a consistent topology even on neighbouring cells.
export function terrainContours(bounds, elevation, zoom) {
  const features = [];
  const west = bounds.getWest(), east = bounds.getEast(), south = bounds.getSouth(), north = bounds.getNorth();
  const step = 2 ** Math.ceil(Math.log2(Math.max((east-west)/24,(north-south)/24,0.00025)));
  const interval = zoom < 14 ? 50 : 20;
  const rows = [];
  for (let j = Math.floor(south/step); j <= Math.ceil(north/step); j++) {
    const row = [];
    for (let i = Math.floor(west/step); i <= Math.ceil(east/step); i++) {
      const x = i*step, y = j*step;
      row.push([x,y,elevation([x,y])]);
    }
    rows.push(row);
  }
  const segments = [];
  function trace(points) {
    const heights = points.map(p => p[2]);
    if (!heights.every(Number.isFinite)) return;
    const max = Math.max(...heights);
    for (let h = interval*Math.ceil(Math.min(...heights)/interval); h < max; h += interval) {
      const line = [];
      for (let i = 0; i < 3; i++) {
        const a = points[i], b = points[(i+1)%3];
        if ((a[2] > h) === (b[2] > h)) continue;
        const t = (h-a[2])/(b[2]-a[2]);
        line.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);
      }
      if (line.length === 2) segments.push(line);
    }
  }
  for (let j = 1; j < rows.length; j++) for (let i = 1; i < rows[j].length; i++) {
    const a = rows[j-1][i-1], b = rows[j-1][i], c = rows[j][i], d = rows[j][i-1];
    trace([a,b,c]); trace([a,c,d]);
  }
  if (segments.length) features.push({ type:'Feature',properties:{},geometry:{ type:'MultiLineString',coordinates:segments } });
  return { type:'FeatureCollection',features };
}
