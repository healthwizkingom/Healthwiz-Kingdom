// Read the gzip/MVT subset of the public PMTiles v3 format used by Overture.
// Only directory pages are retained here. MapLibre owns the visible tile cache.
const tileHost = 'https://tiles.overturemaps.org/';

export function tileId(z, x, y) {
  let id = (4 ** z - 1) / 3;
  for (let size = 2 ** z / 2; size >= 1; size /= 2) {
    const east = (x & size) !== 0, north = (y & size) !== 0;
    id += size * size * ((3 * Number(east)) ^ Number(north));
    if (!north) {
      if (east) { x = size - 1 - x; y = size - 1 - y; }
      [x, y] = [y, x];
    }
  }
  return id;
}

async function range(archive, offset, length, signal) {
  const response = await fetch(archive, { headers:{ Range:`bytes=${offset}-${offset + length - 1}` }, signal });
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error('Building archive requires byte ranges');
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength !== length) throw new Error('Incomplete building archive range');
  return bytes;
}

const inflate = bytes => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();

function directory(bytes) {
  const data = new Uint8Array(bytes);
  let cursor = 0, id = 0;
  function integer() {
    let value = 0;
    for (let scale = 1; cursor < data.length && scale <= 2 ** 49; scale *= 128) {
      const byte = data[cursor++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw new Error('Invalid building directory');
  }
  const count = integer();
  if (count > data.length / 4) throw new Error('Invalid directory length');
  const entries = Array.from({ length:count }, () => ({ id:id += integer() }));
  for (const item of entries) item.run = integer();
  for (const item of entries) item.length = integer();
  let end = 0;
  for (const item of entries) {
    const offset = integer();
    item.offset = offset ? offset - 1 : end;
    end = item.offset + item.length;
  }
  return entries;
}

let sequence = 0;
export function buildingProtocol(ML, osmTemplate) {
  const name = 'hwbuild' + ++sequence;
  const lifetime = new AbortController(), pages = new Map();
  let header, archive, retryAfter = 0;
  const page = (offset,length) => {
    if (!pages.has(offset)) {
      if (pages.size >= 20) pages.delete(pages.keys().next().value);
      pages.set(offset, range(archive,offset,length,lifetime.signal).then(inflate).then(directory)
        .catch(error => { pages.delete(offset); throw error; }));
    }
    return pages.get(offset);
  };
  async function open() {
    const catalog = await fetch('https://stac.overturemaps.org/catalog.json',{signal:lifetime.signal});
    if (!catalog.ok) throw new Error('Building catalog unavailable');
    const { latest } = await catalog.json();
    if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(latest)) throw new Error('Invalid building release');
    archive = tileHost + latest + '/buildings.pmtiles';
    const view = new DataView(await range(archive,0,127,lifetime.signal));
    const offset = i => Number(view.getBigUint64(i,true));
    if (view.getUint8(7) !== 3 || view.getUint8(97) !== 2 || view.getUint8(98) !== 2) throw new Error('Unsupported building archive');
    return { root:await page(offset(8),offset(16)), leaves:offset(40), tiles:offset(56) };
  }
  async function tile(id, signal) {
    const index = await (header ||= open().catch(error => { header = null; throw error; }));
    let entries = index.root;
    for (let depth = 0; depth < 4; depth++) {
      let low = 0, high = entries.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (entries[middle].id <= id) low = middle + 1; else high = middle;
      }
      const item = entries[low - 1];
      if (!item) return null;
      if (item.run) return id < item.id + item.run ? inflate(await range(archive,index.tiles + item.offset,item.length,signal)) : null;
      entries = await page(index.leaves + item.offset,item.length);
    }
    throw new Error('Invalid building archive depth');
  }
  ML.addProtocol(name, async ({url}, controller) => {
    const [z,x,y] = url.slice(name.length + 3).split('/').map(Number);
    const signal = controller.signal;
    if (globalThis.navigator?.onLine === false) return { data:new ArrayBuffer(0) };
    if (Date.now() >= retryAfter && typeof DecompressionStream !== 'undefined') {
      try {
        const data = await tile(tileId(z,x,y),signal);
        if (data) return { data };
      } catch (error) {
        if (signal.aborted || lifetime.signal.aborted) throw error;
        retryAfter = Date.now() + 60000;
      }
    }
    const template = osmTemplate();
    if (template) {
      const response = await fetch(template.replace('{z}',z).replace('{x}',x).replace('{y}',y), { signal });
      if (response.ok) return { data:await response.arrayBuffer() };
    }
    return { data:new ArrayBuffer(0) };
  });
  return { url:name + '://{z}/{x}/{y}', destroy() { lifetime.abort(); ML.removeProtocol(name); pages.clear(); } };
}
