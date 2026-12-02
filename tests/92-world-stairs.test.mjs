import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RETURNING } from './helpers.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(import.meta.url);
const { chromium } = (() => { try { return req('playwright'); } catch { return createRequire(path.join(execSync('npm root -g').toString().trim(), 'noop.js'))('playwright'); } })();
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', geojson: 'application/geo+json', css: 'text/css', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json', mp3: 'audio/mpeg' };
let server, base, browser;
before(async () => {
  server = http.createServer((q, res) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, path.normalize(p));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port + '/';
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
});
after(async () => { if (browser) await browser.close(); await new Promise(r => server.close(r)); });

const SEED = { ...RETURNING, s: { ...RETURNING.s, live: 0 } };
const STUB_BUILDINGS = 'export function createModelLayer() { return { id: "models", type: "custom", renderingMode: "3d", onAdd() {}, render() {}, onRemove() {}, replace() {}, get ready() { return false; } }; }';
const STUB = 'export function createViewer() { return { show() { return Promise.resolve(); }, hide() {}, destroy() {}, setMode() {}, setShape() {}, spin() {}, rotateBy() {}, zoomBy() {}, reset() {}, '
  + 'get shape() { return "straight-landing"; }, get spinning() { return false; }, get isOpen() { return true; }, get debug() { return { source: "stub" }; } }; }';
async function openHttp({ viewport, init, route, ctxOpt } = {}) {
  // software WebGL: a small map keeps each frame quick
  const ctx = await browser.newContext({ viewport: viewport || { width: 760, height: 640 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...ctxOpt });
  const page = await ctx.newPage(), errors = [], reqs = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type()==='error' || (m.type()==='warning' && /WebGL.*(?:INVALID|error|context lost)/i.test(m.text()))) errors.push('console: '+m.text().slice(0,300));
  });
  page.on('request', r => reqs.push(r.url()));
  await page.addInitScript(s => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('healthwiz', s); localStorage.setItem('hwtut', '1'); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(SEED));
  if (init) await page.addInitScript(init);
  // the 3D preview has its own tests (75–77); here a do-nothing stand-in keeps the CPU (software WebGL) for the map
  await page.route('**/observatory/viewer3d.js', r => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  // the Blender buildings have their own tests (79, 80); here a stand-in that never loads keeps the CPU for this file
  await page.route('**/observatory/models3d.js', r => r.fulfill({ contentType: 'text/javascript', body: STUB_BUILDINGS }));
  await page.routeWebSocket('wss://*.supabase.co/**', socket=>socket.onMessage(()=>{}));
  if (route) await route(page);
  await page.goto(base); await page.waitForSelector('.wl');
  return { ctx, page, errors, reqs };
}
test('390px World view loads, saves, submits, handles failure and returns to KMKU', {timeout:150000}, async () => {
  const calls = [];
  let photo, onPanRequest, finishPanRequest, submitted;
  const id = 'c36f047b-6668-455d-803d-78ef91739701';
  const { page, ctx, reqs, errors } = await openHttp({
    viewport: { width:390, height:844 },
    init: () => { navigator.geolocation.watchPosition = (_, deny) => deny({ code:1 }); },
    route: async page => {
      await page.route('https://stac.overturemaps.org/**', r => r.abort());
      await page.route('https://tile.openstreetmap.org/**', r => r.abort());
      await page.route('https://tiles.openfreemap.org/**', r => r.abort());
      await page.route('https://tiles.mapterhorn.com/**', r => r.abort());
      // Campus WebGL is covered separately. Exercise the campus fallback on return.
      await page.route('**/data/campus-osm.geojson', route => route.abort());
      await page.exposeFunction('stairRequest', async (path, options) => {
        calls.push({ path, ...options });
        if (path.endsWith('_photo')) return photo;
        if (path.endsWith('_submit')) {
          const v=options.body;
          submitted={id:v.stop,name:v.label,notes:v.details,steps:v.count_steps,lat:v.lat,lng:v.lng,
            intensity:v.intensity,angle:v.angle,has_photo:true};
          return v.stop;
        }
        if (path.endsWith('_overview')) return [];
        if (!path.endsWith('_visible')) return id;
        if (options.body.w < 0) throw new Error('offline');
        if (onPanRequest) {
          await new Promise(resolve => {
            finishPanRequest = resolve;
            onPanRequest();
            onPanRequest = null;
          });
        }
        const {w,s,e,n}=options.body;
        return [{ id, name:'Public park steps', notes:'<b>Public path</b>', steps:null, intensity:'VIGOROUS', lat:35, lng:139, has_photo:true },submitted]
          .filter(r=>r && r.lng>=w && r.lng<=e && r.lat>=s && r.lat<=n);
      });
    }
  });
  page.setDefaultTimeout(15000);
  try {
    photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 30;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#eb0cbc';
      ctx.fillRect(0,0,30,30);
      return canvas.toDataURL('image/jpeg').split(',')[1];
    });
    await page.evaluate(async () => {
      HWCloud.api = window.stairRequest;
      HWCloud.who = () => 'test-user';
      await import('/observatory/main.js');
      const create = HWObsMap.world;
      HWObsMap.world = async options => window.testWorld = await create(options);
      go('campus');
      acts.cmpworld();
    });
    await page.locator('#world-slot .maplibregl-canvas').waitFor();
    await page.locator('#world-map-menu summary').click();
    await page.getByText('Map controls', { exact:true }).waitFor();
    await page.getByRole('button', { name:'Enter fullscreen' }).click();
    await page.locator('#world-stage.cmpfull').waitFor();
    await page.getByRole('button', { name:'Leave full screen' }).click();
    await page.locator('#world-stage.cmpfull').waitFor({ state:'detached' });
    await page.getByRole('button', { name:'2D view' }).click();
    await page.getByRole('button', { name:'3D view' }).click();
    await page.getByRole('button', { name:'Use my location' }).click();
    await page.getByText('Device location is unavailable.', { exact:false }).waitFor();
    const jump = async (lat, lng) => {
      const form = page.locator('#world-jump');
      if (!await form.isVisible()) await page.getByText('Go to coordinates', { exact:true }).click();
      await form.locator('[name=lat]').fill(lat);
      await form.locator('[name=lng]').fill(lng);
      await form.locator('button').click();
    };
    await jump('35','139');
    await page.getByRole('button', { name:'Public park steps', exact:true }).waitFor();
    const canvas=page.locator('#world-slot .maplibregl-canvas');
    const stopPoint=key=>page.evaluate(key=>window.testWorld.map.getLayer('stops3d')?.implementation.screenOf(key),key);
    await page.waitForFunction(key=>window.testWorld.map.getLayer('stops3d')?.implementation.screenOf(key),id);
    assert.equal(await page.locator('.world-heart-button').count(),0);
    assert.equal(await page.locator('#world-slot .maplibregl-ctrl-attrib-button').count(),1);
    for (const [zoom,pitch,bearing] of [[16,0,45],[18,58,120],[15,52,0]]) {
      await page.evaluate(([zoom,pitch,bearing])=>window.testWorld.map.jumpTo({zoom,pitch,bearing}),[zoom,pitch,bearing]);
      await page.waitForFunction(key=>{
        const map=window.testWorld.map, layer=map.getLayer('stops3d').implementation;
        const point=layer.screenOf(key), ground=map.project([139,35]);
        return point && Math.hypot(point.x-ground.x,point.y-ground.y)<76 && layer.hitTest(point).includes(key);
      },id);
    }
    await page.waitForFunction(key=>window.testWorld.map.getLayer('stops3d').implementation.hasPhoto(key),id);
    const photoPixels=await page.evaluate(key=>new Promise(resolve=>{
      const map=window.testWorld.map, layer=map.getLayer('stops3d').implementation;
      map.once('render',()=>{
        const point=layer.screenOf(key), gl=layer.debug.renderer.getContext();
        const ratio=gl.drawingBufferWidth/map.getCanvas().clientWidth;
        const size=40, bytes=new Uint8Array(size*size*4);
        gl.readPixels(Math.round(point.x*ratio)-size/2,gl.drawingBufferHeight-Math.round(point.y*ratio)-size/2,
          size,size,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
        let matching=0;
        for(let i=0;i<bytes.length;i+=4) if(bytes[i]>180 && bytes[i+1]<60 && bytes[i+2]>120) matching++;
        resolve(matching);
      });
      map.triggerRepaint();
    }),id);
    assert.ok(photoPixels>30,'the uploaded photo is drawn onto the model in WebGL');
    await canvas.scrollIntoViewIfNeeded();
    await page.emulateMedia({ reducedMotion:'no-preference' });
    await page.evaluate(()=>window.testWorld.map.getLayer('stops3d').implementation.replace());
    await page.waitForFunction(key=>{
      const layer=window.testWorld.map.getLayer('stops3d').implementation;
      const stop=layer.debug.list.find(entry=>entry.key===key);
      return layer.spinning && stop?.frame>105 && stop.frame<217 && layer.hitTest(layer.screenOf(key)).includes(key);
    },id);
    await page.emulateMedia({ reducedMotion:'reduce' });
    await page.evaluate(()=>window.testWorld.map.getLayer('stops3d').implementation.replace());
    const panRequested = new Promise(resolve => { onPanRequest = resolve; });
    await page.evaluate(() => window.testWorld.map.panBy([20,0], { duration:0 }));
    await page.getByText('Looking for shared staircases…').waitFor();
    await panRequested;
    await page.evaluate(() => new Promise(resolve => {
      const map = window.testWorld.map;
      map.once('render', () => resolve());
      map.triggerRepaint();
    }));
    assert.ok(await stopPoint(id), 'the heart stays on screen while panning loads stops');
    finishPanRequest();
    await page.getByText('1 shared stops in view.', { exact:true }).waitFor();
    await canvas.scrollIntoViewIfNeeded();
    await canvas.click({position:await stopPoint(id)});
    await page.waitForFunction(() => document.querySelector('#cmpstop img.cmpimg')?.naturalWidth === 30);
    await page.getByRole('dialog', { name:'Public park steps' }).waitFor();
    await page.getByRole('button', { name:'Close and go back to the map' }).press('Escape');
    await page.locator('#cmpstop').waitFor({ state:'hidden' });
    await page.getByRole('button', { name:'Public park steps', exact:true }).click();
    await page.getByRole('button', { name:'Log a climb here' }).click();
    assert.match(await page.locator('#world-detail').textContent(), /Step count unavailable.*<b>Public path<[/]b>/s);
    await page.locator('#ss').fill('24');
    await page.locator('#sc').fill('2');
    await page.getByRole('button', { name:'Save climb' }).click();
    const saved = await page.evaluate(() => HWStairs.all().at(-1));
    assert.equal(saved.sid, 'shared:' + id);
    assert.equal(saved.total, 48);
    assert.equal(saved.diff, null);
    await page.getByRole('tab', { name:'Workout' }).click();
    await page.locator('#wk-s').fill('12');
    await page.locator('#wk-c').fill('3');
    await page.locator('#wk-b').fill('72');
    await page.locator('#wk-a').fill('120');
    await page.locator('[data-a=stwsave]').click();
    const workout = await page.evaluate(() => HWStairs.all().at(-1));
    assert.deepEqual([workout.sid, workout.total, workout.hrA], ['shared:'+id, 36, 120]);
    await page.locator('#world-report button').click();
    await page.getByText('Report received for review.').waitFor();
    await page.getByText('Add a new stair', { exact:true }).click();
    await page.getByRole('button', { name:'Use map centre' }).click();
    await page.locator('#world-submit [name=name]').fill('Another public staircase');
    await page.locator('#world-submit summary[aria-label]').click();
    await page.getByText('Quick 5-step average',{exact:true}).waitFor();
    await page.locator('#world-submit [name=angle]').fill('30');
    await page.locator('#world-submit [name=intensity]').selectOption('MILD');
    await page.locator('#world-submit [name=picture]').setInputFiles({
      name:'stairs.jpg', mimeType:'image/jpeg', buffer:Buffer.from(photo,'base64')
    });
    const submission=page.locator('#world-submit');
    assert.deepEqual(await submission.locator(':invalid').evaluateAll(fields=>fields.map(f=>[f.name,f.validationMessage])),[]);
    await page.getByRole('button', { name:'Publish staircase' }).click();
    await page.getByText('Staircase published.', { exact:false }).waitFor().catch(async error=>{
      const status=await page.locator('#world-submit-result').textContent();
      throw new Error('Publication status: '+status,{cause:error});
    });
    assert.equal(calls.find(c => c.path.endsWith('_submit')).body.count_steps, null);
    assert.equal(calls.find(c => c.path.endsWith('_submit')).body.intensity, 'MILD');
    assert.equal(Buffer.from(calls.find(c => c.path.endsWith('_submit')).body.photo,'base64').subarray(0,3).toString('hex'), 'ffd8ff');
    assert.equal(calls.find(c => c.path.endsWith('_visible')).auth, false);
    assert.equal(calls.find(c => c.path.endsWith('_submit')).body.angle,30);
    await page.waitForFunction(key=>{
      const layer=window.testWorld.map.getLayer('stops3d')?.implementation;
      return layer?.screenOf(key) && layer.hasPhoto(key);
    },submitted.id);
    await jump('40','-73');
    await page.getByText('Shared stops are unavailable.', { exact:false }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(!reqs.some(url => /campus-osm|campus[^/]*[.]glb$/.test(url)));
    await page.evaluate(() => {
      navigator.geolocation.watchPosition = allow => {
        window.worldFix = allow;
        allow({coords:{latitude:35,longitude:139},timestamp:1000});
        return 73;
      };
      navigator.geolocation.clearWatch = id => { window.clearedWorldWatch = id; };
    });
    await page.getByRole('button', { name:'Use my location' }).click();
    await page.waitForSelector('#world-slot .world-avatar-ready', { timeout:30000 });
    const motion = await page.evaluate(() => {
      const avatar = window.testWorld.map.getLayer('avatar').implementation;
      window.worldFix({coords:{latitude:35.0001,longitude:139,speed:3.3,heading:0},timestamp:2000});
      return avatar.state;
    });
    assert.equal(motion.goal.lat,35.0001);
    assert.ok(motion.pos.lat < motion.goal.lat,'a fresh fix starts an interpolated walk');
    await page.waitForFunction(() => window.testWorld.map.getSource('avatar-trail')._data.geometry?.coordinates.length >= 2);
    assert.ok(reqs.some(url => /assets\/models\/avatars\/[^/]+[.]glb$/.test(url)));
    await page.locator('#world-map-menu summary').click();
    await page.getByRole('button', { name:'Hide character' }).click();
    await page.locator('#world-slot .world-avatar-ready').waitFor({ state:'hidden' });
    assert.equal(await page.evaluate(() => window.clearedWorldWatch),73);
    assert.deepEqual(await page.evaluate(() => window.testWorld.map.getSource('avatar-trail')._data.features),[]);
    await page.locator('#world-map-menu[open] summary').click();
    const campusStop=await page.evaluate(()=>HWCampusData.records().find(r=>r.id==='ST14'));
    await jump(String(campusStop.latitude),String(campusStop.longitude));
    // The results list provides keyboard access even when campus models overlap.
    await page.locator('#world-results [data-stop="ST14"]').press('Enter');
    await page.getByRole('button',{name:'Log a climb here'}).click();
    await page.locator('#world-stage #hudsheet #cmplog').waitFor();
    assert.equal(await page.evaluate(()=>HWStairs.pick),'ST14');
    await page.getByRole('tab',{name:'Workout'}).click();
    assert.equal(await page.evaluate(()=>HWStairs.pick),'ST14');
    await page.locator('#world-map-menu summary').click();
    await page.getByRole('button', { name:'Return to KMKU' }).click();
    await page.getByRole('button', { name:'Explore world stairs' }).waitFor();
    assert.equal(await page.evaluate(() => HWCampusData.record('ST14').id), 'ST14');
    assert.equal(await page.evaluate(() => HWStairs.all().at(-1).sid), 'shared:' + id);
    const savedEntries = await page.evaluate(() => JSON.parse(localStorage.getItem('healthwiz')).e);
    assert.equal(savedEntries.filter(entry => entry.m?.sid === 'shared:' + id).length, 2);
    assert.deepEqual(errors.filter(e => !/^console: Failed to load resource: net::ERR_(FAILED|ABORTED|INTERNET_DISCONNECTED)/.test(e)), []);
  } finally { finishPanRequest?.(); await ctx.close(); }
});

test('390px World map fits the globe, toggles dense scenery in place, recovers WebGL and works offline', {timeout:150000}, async () => {
  const { page, ctx, reqs, errors } = await openHttp({
    viewport: { width:390, height:844 },
    ctxOpt: { serviceWorkers:'allow' },
    route: async page => {
      await page.route('https://stac.overturemaps.org/**', r => r.abort());
      await page.route('https://tile.openstreetmap.org/**', r => r.abort());
      await page.route('https://tiles.openfreemap.org/**', r => r.abort());
      await page.route('https://tiles.mapterhorn.com/**', r => r.abort());
      await page.route('**/data/campus-osm.geojson', r => r.abort());
    }
  });
  try {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.evaluate(async () => {
      HWCloud.api = async () => [];
      HWMotion.set('perf','balanced');
      await import('/observatory/main.js');
      const create = HWObsMap.world;
      HWObsMap.world = async options => window.testWorld = await create(options);
      go('campus');
      acts.cmpworld();
    });
    await page.waitForFunction(() => window.testWorld?.map.getLayer('world-grid-line'));
    const view = () => page.evaluate(() => {
      const map = window.testWorld.map;
      return { mode:map.getProjection().type, globe:map.transform.isGlobeRendering, zoom:map.getZoom(), pitch:map.getPitch() };
    });
    const initial = await view();
    assert.equal(initial.mode, 'globe');
    assert.equal(initial.globe, true);
    assert.ok(initial.zoom < 1.65, 'fit the globe to the phone viewport');
    assert.equal(initial.pitch, 0);
    await page.evaluate(()=>window.testWorld.show([{id:'globe-stop',name:'Globe stair',lat:5.35,lng:100.54,
      photo:'data:image/jpeg;base64,invalid'}]));
    await page.waitForFunction(()=>{
      const map=window.testWorld.map, layer=map.getLayer('stops3d')?.implementation;
      const point=layer?.screenOf('globe-stop');
      return point && map.transform.isGlobeRendering && layer.hitTest(point).includes('globe-stop') && !layer.hasPhoto('globe-stop');
    });
    assert.equal(await page.locator('#world-slot .maplibregl-ctrl-attrib-button').count(),1);
    assert.equal(await page.getByRole('button',{name:'Check in at a nearby shrine'}).count(),0);
    const scenery = await page.evaluate(() => {
      const map = window.testWorld.map;
      return {
        stars: document.querySelector('#world-slot .world-stars')?.width,
        landmarks: map.hasImage('world-poi-culture'),
        relief: map.getLayer('world-relief')?.type,
        minzoom: map.getLayer('world-buildings')?.minzoom,
        extraPasses: ['world-shadows','world-rooftops','world-trees'].filter(id=>map.getLayer(id))
      };
    });
    assert.deepEqual(scenery, { stars:800, landmarks:true, relief:'hillshade', minzoom:15, extraPasses:[] });
    await page.getByText('Zoom in to find staircase stops in this area.').waitFor();
    await page.getByRole('button', { name:'2D view' }).click();
    assert.equal((await view()).mode, 'globe');
    assert.equal(await page.evaluate(() => window.testWorld.map.getLayoutProperty('world-buildings','visibility')), 'none');
    await page.getByRole('button', { name:'3D view' }).click();
    assert.equal((await view()).mode, 'globe');
    await page.locator('#world-map-menu summary').click();
    await page.getByRole('button', { name:'Tile grid' }).click();
    await page.locator('#world-map-menu summary').click();
    assert.match(await page.locator('#world-grid-status').textContent(), /Zoom in/);

    await page.getByText('Go to coordinates', { exact:true }).click();
    const form = page.locator('#world-jump');
    await form.locator('[name=lat]').fill('35');
    await form.locator('[name=lng]').fill('139');
    await form.getByRole('button').click();
    await page.waitForFunction(() => {
      const map = window.testWorld.map;
      return map.getZoom() >= 14 && map.getPitch() > 45 && !map.transform.isGlobeRendering;
    });
    assert.match(await page.locator('#world-grid-status').textContent(), /Tap a tile/);
    const clickTile = () => page.locator('#world-slot .maplibregl-canvas').click({ position:{ x:70, y:170 } });
    await clickTile();
    assert.match(await page.locator('#world-grid-status').textContent(), /^Tile 15\/\d+\/\d+$/);
    await clickTile();
    assert.match(await page.locator('#world-grid-status').textContent(), /Tap a tile/);

    // Load a deterministic high-density vector tile on the native building
    // pipeline so this exercise remains independent of public tile servers.
    const varint=n=>{
      const bytes=[];
      for (;n>127;n=Math.floor(n/128)) bytes.push((n%128)|128);
      return Buffer.from([...bytes,n]);
    };
    const field=(number,value)=>typeof value==='number' ?
      Buffer.concat([varint(number*8),varint(value)]) :
      Buffer.concat([varint(number*8+2),varint(value.length),value]);
    const polygon=(x,y)=>Buffer.concat([9,x*2,y*2,26,150,0,0,150,149,0,15].map(varint));
    const dense=[];
    for(let y=0;y<32;y++) for(let x=0;x<32;x++){
      const geometry=polygon(x*126+8,y*126+8);
      dense.push(field(2,Buffer.concat([field(3,3),field(4,geometry)])));
    }
    const tile=field(3,Buffer.concat([field(15,2),field(1,Buffer.from('building')),field(5,4096),...dense]));
    await page.evaluate(encoded=>{
      const tile=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      maplibregl.addProtocol('dense-test',async()=>({data:tile.buffer.slice(0)}));
      const map=window.testWorld.map;
      map.getSource('world-structures').setTiles(['dense-test://{z}/{x}/{y}']);
      window.sameWorldMap=map;
      window.sameWorldCanvas=map.getCanvas();
    },tile.toString('base64'));
    for (const center of [[101.7117,3.1579],[100.3354,5.414],[100.5385,5.3505]]) {
      await page.evaluate(center=>window.testWorld.map.jumpTo({center,zoom:16.25}),center);
      await page.getByRole('button',{name:'2D view',exact:true}).click();
      assert.equal((await view()).pitch,0);
      await page.getByRole('button',{name:'3D view',exact:true}).click();
      assert.ok(Math.abs((await view()).pitch-55)<.001);
      assert.ok(await page.evaluate(()=>window.testWorld.map===window.sameWorldMap &&
        window.testWorld.map.getCanvas()===window.sameWorldCanvas));
    }
    await page.waitForFunction(()=>window.testWorld.map.querySourceFeatures('world-structures',{sourceLayer:'building'}).length>=1024);
    await page.evaluate(()=>{go('home');go('campus');});
    await page.locator('#world-slot canvas.maplibregl-canvas').waitFor();
    assert.ok(await page.evaluate(()=>document.querySelector('#world-slot .maplibregl-canvas')===window.sameWorldCanvas));
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const map=window.testWorld.map;
      const gl=map.getCanvas().getContext('webgl2');
      const extension=gl.getExtension('WEBGL_lose_context');
      if(!extension) return reject(Error('WebGL context loss extension is unavailable'));
      map.once('webglcontextlost',()=>setTimeout(()=>extension.restoreContext(),100));
      map.once('webglcontextrestored',()=>map.once('render',resolve));
      extension.loseContext();
    }));
    await page.waitForFunction(()=>window.testWorld.map.getLayer('world-buildings'));
    assert.ok(await page.evaluate(()=>window.testWorld.map===window.sameWorldMap &&
      window.testWorld.map.getCanvas()===window.sameWorldCanvas &&
      window.testWorld.map.getLayoutProperty('world-buildings','visibility')==='visible'));

    await page.getByRole('button', { name:'World overview' }).click();
    const overview = await view();
    assert.equal(overview.mode, 'globe');
    assert.ok(Math.abs(overview.zoom - initial.zoom) < 0.01, 'restore the fitted globe zoom');
    assert.equal(overview.pitch, 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(reqs.some(url => url.startsWith('https://tile.openstreetmap.org/')), 'fall back when vector tiles are unavailable');

    await page.waitForFunction(async () => {
      const assets = ['observatory/world.js','observatory/world-scenery.js','observatory/observatory.css','vendor/maplibre-gl/maplibre-gl.js','observatory/stops3d.js','assets/models/heart-stop.glb'];
      return (await Promise.all(assets.map(path => caches.match(new URL(path, location.href))))).every(Boolean);
    });
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.wl');
    await page.waitForSelector('#v6net');
    await page.evaluate(async () => {
      HWCloud.api=async()=>[];
      await import('/observatory/main.js');
      const create=HWObsMap.world;
      HWObsMap.world=async options=>window.testWorld=await create(options);
      go('campus');acts.cmpworld();
    });
    await page.waitForFunction(()=>window.testWorld?.map.getLayer('world-grid-line'));
    await page.evaluate(()=>window.testWorld.show([{id:'offline-stop',name:'Offline stair',lat:5.35,lng:100.54}]));
    await page.waitForFunction(()=>window.testWorld.map.getLayer('stops3d')?.implementation.screenOf('offline-stop'));
    await page.getByRole('button', { name:'2D view', exact:true }).click();
    assert.equal(await page.getByRole('button', { name:'2D view', exact:true }).getAttribute('aria-pressed'), 'true');
    await page.locator('#world-map-menu summary').click();
    const grid = page.getByRole('button', { name:'Tile grid', exact:true });
    await grid.click();
    assert.equal(await grid.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors.filter(e => !/^console: Failed to load resource: net::ERR_(FAILED|ABORTED|INTERNET_DISCONNECTED)/.test(e)), []);
  } finally { await ctx.close(); }
});

test('viewport bounds follow the antimeridian and skip broad views', async () => {
  const { viewport } = await import('../observatory/world.js');
  const bounds = (w,s,e,n) => ({ getWest:()=>w, getSouth:()=>s, getEast:()=>e, getNorth:()=>n });
  assert.deepEqual(viewport(bounds(179,2,181,3)), { w:179, s:2, e:-179, n:3 });
  assert.equal(viewport(bounds(-90,-20,90,30)), null);
});

test('explicit Performance quality keeps campus markers and generated scenery', async () => {
  const { page, ctx, reqs } = await openHttp({ viewport: { width:380, height:800 } });
  try {
    await page.evaluate(() => {
      HWMotion.set('perf','performance');
      go('campus');
    });
    await page.waitForFunction(() => HWCampus.state.map === 'ready', null, { timeout:60000 });
    assert.equal(await page.evaluate(() => HWCampus.map.models), 'stand-ins');
    assert.equal(await page.evaluate(() => HWCampus.map.decoSettled), true);
    assert.ok(await page.locator('.stm').count() > 30);
    assert.ok(!reqs.some(url => /(?:campus|heart-stop).*\.glb$/.test(url)));
  } finally { await ctx.close(); }
});

test('world elevations trace DEM slopes and leave missing or level ground clear', async () => {
  const {terrainContours} = await import('../observatory/world-contours.js');
  const bounds = {getWest:()=>100.53,getEast:()=>100.55,getSouth:()=>5.34,getNorth:()=>5.36};
  const height = ([x]) => (x-100.5)*10000;
  const lines = terrainContours(bounds,height,15).features[0].geometry.coordinates;
  assert.ok(lines.length > 0);
  for (const line of lines) for (const point of line) {
    assert.ok(Math.abs(height(point)/20-Math.round(height(point)/20)) < 1e-8);
  }
  for (const h of [null, 37]) assert.deepEqual(terrainContours(bounds,()=>h,15).features,[]);
});

test('building archive uses PMTiles Hilbert order at Malaysian street zoom', async () => {
  const {tileId} = await import('../observatory/building-tiles.js');
  assert.deepEqual([[0,0],[0,1],[1,1],[1,0]].map(([x,y])=>tileId(1,x,y)),[1,2,3,4]);
  const ids = new Set();
  for (let x=0; x<16; x++) for (let y=0; y<16; y++) ids.add(tileId(4,x,y));
  assert.deepEqual([ids.size,Math.min(...ids),Math.max(...ids)],[256,85,340]);
});

test('Overture reads a compressed leaf and falls back to the matching OpenFreeMap tile', async t => {
  const {gzipSync} = await import('node:zlib');
  const {buildingProtocol} = await import('../observatory/building-tiles.js');
  const payload = Uint8Array.of(26,0), compressed = gzipSync(payload);
  const leaf = gzipSync(Uint8Array.of(1,1,1,compressed.length,1));
  const rootPage = gzipSync(Uint8Array.of(1,1,0,leaf.length,1));
  const header = new Uint8Array(127), view = new DataView(header.buffer);
  header.set(new TextEncoder().encode('PMTiles')); header[7]=3; header[97]=2; header[98]=2;
  const offsets = [127,rootPage.length,0,0,127+rootPage.length,leaf.length,127+rootPage.length+leaf.length];
  offsets.forEach((value,i)=>view.setBigUint64(8+i*8,BigInt(value),true));
  const archive = Buffer.concat([header,rootPage,leaf,compressed]);
  let getTile, removed, reads = 0, fallback;
  const reader = buildingProtocol({addProtocol:(_,f)=>{getTile=f;},removeProtocol:id=>{removed=id;}},()=>'/osm/{z}/{x}/{y}');
  t.mock.method(globalThis,'fetch',async (url,options) => {
    if (url.includes('catalog.json')) return Response.json({latest:'2026-11-18.0'});
    if (url.startsWith('/osm/')) { fallback=url; return new Response(payload); }
    const [,a,b] = /bytes=(\d+)-(\d+)/.exec(options.headers.Range);
    reads++;
    return new Response(archive.subarray(+a,+b+1),{status:206});
  });
  const get = async y => new Uint8Array((await getTile({url:reader.url.replace('{z}',1).replace('{x}',0).replace('{y}',y)},new AbortController())).data);
  try {
    assert.deepEqual(await get(0),payload);
    assert.equal(reads,4);
    assert.deepEqual(await get(0),payload);
    assert.equal(reads,5,'only the MVT payload is read again');
    assert.deepEqual(await get(1),payload);
    assert.equal(fallback,'/osm/1/0/1');
  } finally { reader.destroy(); }
  assert.ok(reader.url.startsWith(removed+'://'));
});

test('Malaysia exploration records one cell per accurate GPS location and accepts a routed foot loop', async t => {
  const {cellAt,explored,inMalaysia,visit,walkingLoop}=await import('../observatory/exploration.js');
  const fix={lng:100.5385,lat:5.3505,accuracy:10,time:Date.now()};
  globalThis.st={ex:{}};
  let saves=0;
  globalThis.save=()=>saves++;
  globalThis.HWGps={dist:()=>0};
  t.after(()=>{delete globalThis.st;delete globalThis.save;delete globalThis.HWGps;});
  assert.ok(inMalaysia(fix.lng,fix.lat));
  assert.equal(inMalaysia(103.85,1.28),false);
  visit({...fix,accuracy:80});visit(fix);visit(fix);
  assert.equal(saves,1);
  assert.deepEqual(Object.keys(st.ex.territory),[String(cellAt(fix.lng,fix.lat))]);
  assert.match(explored(),/1 Flourishing cells/);
  const line=[[fix.lng,fix.lat],[100.542,5.35],[fix.lng,fix.lat]];
  t.mock.method(globalThis,'fetch',async url=>{
    assert.match(url,/routing.openstreetmap.de\/routed-foot/);
    return Response.json({routes:[{distance:1100,geometry:{coordinates:line}}]});
  });
  assert.deepEqual(await walkingLoop(fix,1,{getTerrain:()=>false}),{distance:1100,km:1,ascent:null,line});
});
