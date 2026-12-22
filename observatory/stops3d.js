// HealthWiz Kingdom: the staircase stops as solid 3D models on the map (owner's request, 2026-10-21: "not see through to
// building, but solid model like pokestop"). Not part of the prototype.
//
// The model (assets/models/heart-stop.glb, tools/art/make_pokestop_glb.py) is the owner's Pokestop heart (prototypes/pokestop-heart,
// 2026-10-23), with its animation: a pentagonal prism tumbles in 3D, flattens into a disc, the inner circle, the rims and a white
// heart grow in, the heart pulses and a dashed orbit turns, then it all reverses to the prism and the 10 s loop starts again.
// Three meshes: "body" (the prism, with a "Disc" shape key), "tint" (inner circle and rim) and "white" (heart, thin rim, orbit).
// body and tint are multiplied by the staircase's difficulty colour (Mild, Moderate, Vigorous: the app's category); the white
// stays white. Drawn through a Three.js custom layer that shares the map's WebGL context and depth buffer, so a building in
// front of a stop hides it, as the Blender buildings (./models3d.js) and the map's own blocks do. Every stop has one fixed size
// on screen (76 px tall at the map's centre, the selected one too) and stands on the terrain.
// Light by construction (owner: "keep it but make it not laggy"):
//   * the animation is played by the GPU: the vertex shader (HEAD below) morphs, scales and turns each part from one clock
//     and the stop's own start offset, so a frame costs no JavaScript per stop beyond its place on the map;
//   * about 1,400 triangles a stop, every stop an instance of the same three meshes (three per difficulty for the tinted
//     ones, one white): about 13 draw calls for all of them, however many stops there are;
//   * idle redraws are capped at 26 fps in World and 15 fps on campus, while the map is visible. Reduced motion
//     holds the heart in place. The campus animation also pauses in Performance mode or when frames stay slow.
// Campus HTML markers keep the labels and selection rings. On the world map the
// model's animated pose drives ray-picking, and the results list supports keyboard access.
// The glow: a soft halo around the disc (always turned to the viewer) and a pool of light on the ground under it, both in the
// difficulty colour; they are depth-tested too, so a building in front hides them with the stop.
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/addons/loaders/GLTFLoader.js';

const PX = 76; // the stop's height on screen (px), the same for every stop
const DISC_Y = .66; // the disc's centre, as a fraction of the model's height (tools/art/make_pokestop_glb.py)
const WORLD_TICK = 1000/26; // cap idle repaints without tying the animation to the frame count
const TICK = 66; // ms between redraws while a stop animates (15 a second)
const SLOW = 150; // ms between frames above which the map cannot keep up with the animation

// The prototype's timeline in frames (240 at 24 fps, frames 1-241), played per vertex. Parts: 0 body, 1 inner circle, 2 cyan
// rim, 3 heart, 4 white rim, 5 orbit and bead. aAnim 0 is the finished disc with its heart (frame 130), standing still.
const HEAD = `
uniform float uTime;
attribute float aPart; attribute float aPhase; attribute float aAnim; attribute vec3 aDisc; attribute vec3 aDiscN;
float hwS(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0., 1.); return t * t * (3. - 2. * t); }
mat3 hwRx(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
mat3 hwRy(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 hwRz(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }
mat3 hwAxis(vec3 k, float a) { float c = cos(a), s = sin(a), t = 1. - c;
  return mat3(t*k.x*k.x + c, t*k.x*k.y + s*k.z, t*k.x*k.z - s*k.y, t*k.x*k.y - s*k.z, t*k.y*k.y + c, t*k.y*k.z + s*k.x, t*k.x*k.z + s*k.y, t*k.y*k.z - s*k.x, t*k.z*k.z + c); }
void hwAnim(inout vec3 p, inout vec3 n) {
  const vec3 C = vec3(0., ${DISC_Y}, 0.);
  // 0: still heart. 1: KMKU timeline. 2: resting prism.
  bool on = aAnim > .5 && aAnim < 1.5;
  float f = on ? mod(uTime * 24. + aPhase * 240., 240.) + 1. : (aAnim > 1.5 ? 1. : 130.);
  float fadeOut = 1. - hwS(217., 241., f);                 // 217-241: everything reverses to the prism
  if (aPart < .5) {                                         // the body: tumbles, flattens (50-90) into the disc
    float w = hwS(50., 90., f) * fadeOut;
    vec3 q = mix(p, aDisc, w); n = normalize(mix(n, aDiscN, w));
    float g = f < 150. ? hwS(1., 88., f) : fadeOut;         // whole turns on three axes: the shape is the same at both ends of the loop
    mat3 R = hwRz(g * 6.2832) * hwRy(g * 12.5664) * hwRx(g * 6.2832);
    p = C + R * (q - C); n = R * n;
  } else if (aPart < 4.5) {                                 // the inner circle, rims and heart grow in (85-105), the heart pulses (105-217)
    float s = hwS(85., 105., f) * fadeOut;
    if (on && aPart > 2.5 && aPart < 3.5 && f > 105. && f < 217.) s *= 1. + .07 * sin((f - 105.) * .35);
    p = C + (p - C) * s;
  } else {                                                  // the dashed orbit turns about its own axis
    mat3 R = hwAxis(vec3(-.294, .309, .905), on ? uTime * .9 + aPhase * 6.2832 : 0.);
    p = C + R * (p - C); n = R * n;
  }
}`;

/** opts: {ML, url, colours, heightAt(lng, lat), terrainOn(), shown(key), motion(), ambient(), night(), floating?, onReady(), onError(e)} */
export function createStopLayer(opts) {
  // World stops use the same instanced model with a photo inlay on either face.
  const photos = new Map();
  const faceGeometry = opts.floating ? new THREE.CircleGeometry(.22, 30) : null;
  const worldFrame = new THREE.Matrix4(), worldInverse = new THREE.Matrix4(), pose = new THREE.Matrix4();
  const clip = new THREE.Matrix4();
  const photoFront = new THREE.Matrix4().makeTranslation(0, DISC_Y, .098);
  const photoBack = new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, DISC_Y, -.098);
  let pickGeometry, pickMesh;
  const pickRotation = new THREE.Euler(0,0,0,'ZYX');
  const pickVertex = new THREE.Vector3(), pickDisc = new THREE.Vector3();
  const pickCenter = new THREE.Vector3(0,DISC_Y,0);
  function smooth(start,end,value) {
    const t = Math.max(0,Math.min(1,(value-start)/(end-start)));
    return t*t*(3-2*t);
  }
  // Match HEAD's body morph for hit tests. This work runs only after a tap.
  function posePickGeometry(frame) {
    const fade = 1-smooth(217,241,frame);
    const morph = smooth(50,90,frame)*fade;
    const turn = frame<150 ? smooth(1,88,frame) : fade;
    pickRotation.set(turn*6.2832,turn*12.5664,turn*6.2832);
    const position=pickGeometry.getAttribute('position');
    const body=geos.body.getAttribute('position'), disc=geos.body.getAttribute('aDisc');
    for(let i=0;i<position.count;i++){
      pickVertex.fromBufferAttribute(body,i).lerp(pickDisc.fromBufferAttribute(disc,i),morph)
        .sub(pickCenter).applyEuler(pickRotation).add(pickCenter);
      position.setXYZ(i,pickVertex.x,pickVertex.y,pickVertex.z);
    }
  }
  const raycaster = new THREE.Raycaster(), near = new THREE.Vector3(), far = new THREE.Vector3();
  const discPoint = new THREE.Vector3();
  function disposePhoto(entry) {
    entry.faces.forEach(mesh => scene.remove(mesh));
    entry.material.map?.dispose();
    entry.material.dispose();
    entry.active = false;
  }
  function setPhoto(stop, src) {
    const old = photos.get(stop);
    if (!opts.floating || old?.src === src) return;
    if (old) { disposePhoto(old); photos.delete(stop); loop(); map?.triggerRepaint(); }
    if (!src || !map) return;
    const material = new THREE.MeshBasicMaterial({ toneMapped:false });
    const faces = [photoFront, photoBack].map(() => {
      const mesh = new THREE.Mesh(faceGeometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });
    const entry = {src,material,faces,active:true};
    photos.set(stop,entry);
    const image = new Image();
    image.onload = () => {
      if (!entry.active) return;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 128;
      const extent = Math.min(image.naturalWidth,image.naturalHeight);
      if (!extent) return;
      canvas.getContext('2d').drawImage(image,(image.naturalWidth-extent)/2,(image.naturalHeight-extent)/2,
        extent,extent,0,0,128,128);
      material.map = new THREE.CanvasTexture(canvas);
      material.map.colorSpace = THREE.SRGBColorSpace;
      material.needsUpdate = true;
      loop();
      map?.triggerRepaint();
    };
    // Keep the model's original colored face when an image cannot be decoded.
    image.src = src;
  }
  // The largest singular value of the screen-space Jacobian gives pixels per
  // local metre at this stop, including perspective and off-center positions.
  function pixelsPerMetre(matrix, width, height) {
    const m = matrix.elements, w = m[15];
    if (w <= 0) return 0;
    let xx = 0, yy = 0, xy = 0;
    for (let axis = 0; axis < 12; axis += 4) {
      const x = (m[axis] - m[12] * m[axis+3] / w) * width / (2*w);
      const y = (m[axis+1] - m[13] * m[axis+3] / w) * height / (2*w);
      xx += x*x; yy += y*y; xy += x*y;
    }
    return Math.sqrt((xx + yy + Math.hypot(xx-yy,2*xy))/2);
  }
  let glowTex = null, glowM = {}, poolM = {};
  let renderer, scene, camera, map = null, geos = null, mats = {}, whiteM = null, list = [], sel = null, loaded = false, timer = null, hemi, key;
  let built = null; // the instanced meshes: {body: {1,2,3}, tint: {1,2,3}, white, halo: {1,2,3}, pool: {1,2,3}}
  let terrainVersion=0;
  let paused = false, onScreen = true, gaveUp = false, lastRender = 0, slow = 0, fast = 0;
  let animationTime = 0, activeSince = null;
  const t0 = performance.now(), U = { uTime: { value: 0 }, hold: null }; // hold: a time in seconds that stops the clock (tests and screenshots)
  const patch = mt => {
    mt.onBeforeCompile = sh => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + HEAD)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ vec3 hwp = position; hwAnim(hwp, objectNormal); }')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec3 hwn = normal; hwAnim(transformed, hwn); }');
    };
    mt.customProgramCacheKey = () => 'hw-stop';
    return mt;
  };
  /** One mesh's geometry made ready for the shader: the disc's positions and normals (from the shape key) as attributes. */
  function prep(mesh) {
    const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, mp = g.morphAttributes.position && g.morphAttributes.position[0], mn = g.morphAttributes.normal && g.morphAttributes.normal[0];
    const dp = new Float32Array(pos.count * 3), dn = new Float32Array(pos.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i); if (mp) v.add(new THREE.Vector3().fromBufferAttribute(mp, i)); v.toArray(dp, i * 3);
      v.fromBufferAttribute(nor, i); if (mn) v.add(new THREE.Vector3().fromBufferAttribute(mn, i)); v.normalize().toArray(dn, i * 3);
    }
    g.setAttribute('aDisc', new THREE.BufferAttribute(dp, 3)); g.setAttribute('aDiscN', new THREE.BufferAttribute(dn, 3));
    g.setAttribute('aPart', g.getAttribute('_part')); g.deleteAttribute('_part');
    g.morphAttributes = {}; g.morphTargetsRelative = false; // the shader does the morph, not three.js
    return g;
  }
  /** A copy of a prepared geometry for one instanced mesh, with its per-instance start offset and "animates" flag. */
  function withInstances(geo, count) {
    const g = geo.clone();
    g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1));
    g.setAttribute('aAnim', new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count)), 1));
    return g;
  }
  function disposeInstances(mesh) {
    if (!mesh) return;
    scene.remove(mesh);
    if (mesh.geometry!==QUAD) mesh.geometry.dispose();
    mesh.dispose();
  }
  function ensureInstances(mesh, geometry, material, count, order=0) {
    if (!mesh || mesh.instanceMatrix.count<count) {
      disposeInstances(mesh);
      const size=2**Math.ceil(Math.log2(Math.max(1,count)));
      mesh=new THREE.InstancedMesh(geometry===QUAD ? QUAD : withInstances(geometry,size),material,size);
      mesh.frustumCulled=false;
      mesh.renderOrder=order;
      scene.add(mesh);
    }
    mesh.count=count;
    return mesh;
  }
  function animatedParts(stop) {
    return [[built.body[stop.cat],stop.i],[built.tint[stop.cat],stop.i],[built.white,stop.gi]];
  }
  function writeAnimation(stop,phase,state) {
    for (const [mesh,index] of animatedParts(stop)) {
      mesh.geometry.attributes.aPhase.array[index]=phase;
      mesh.geometry.attributes.aAnim.array[index]=state;
    }
  }
  function build() {
    const counts=Object.fromEntries(Object.keys(opts.colours).map(color=>[color,0]));
    list.forEach((stop,index)=>{
      if (counts[stop.cat]==null) stop.cat=2;
      stop.i=counts[stop.cat]++;
      stop.gi=index;
      stop.g ||= new THREE.Object3D();
      stop.phase=(stop.lng*9173+stop.lat*7919)%(2*Math.PI);
    });
    built ||= {body:{},tint:{},halo:{},pool:{}};
    built.white=ensureInstances(built.white,geos.white,whiteM,list.length);
    for (const color of Object.keys(counts)) {
      const count=counts[color];
      built.body[color]=ensureInstances(built.body[color],geos.body,mats[color],count);
      built.tint[color]=ensureInstances(built.tint[color],geos.tint,mats[color],count);
      built.halo[color]=ensureInstances(built.halo[color],QUAD,glowM[color],count,2);
      built.pool[color]=ensureInstances(built.pool[color],QUAD,poolM[color],count,1);
    }
    for (const stop of list) {
      writeAnimation(stop,opts.floating ? -(stop.activatedAt || 0)/10 : stop.phase/(2*Math.PI),stop.animState || 0);
    }
    updateAnimationAttributes();
    place(); animate();
  }
  function updateAnimationAttributes() {
    for (const mesh of [...Object.values(built.body),...Object.values(built.tint),built.white]) {
      mesh.geometry.attributes.aPhase.needsUpdate=true;
      mesh.geometry.attributes.aAnim.needsUpdate=true;
    }
  }
  /** Which stops play the loop now: the selected one, and the rest while the ambient animation is allowed and has not given up. */
  function animate() {
    if (!built || opts.floating) return;
    const ambient = loaded && opts.motion() && opts.ambient() && !gaveUp;
    for (const s of list) {
      const on = !opts.floating && loaded && opts.motion() && (ambient || s.key === sel) ? 1 : 0;
      built.body[s.cat].geometry.attributes.aAnim.array[s.i] = on; built.tint[s.cat].geometry.attributes.aAnim.array[s.i] = on; built.white.geometry.attributes.aAnim.array[s.gi] = on;
    }
    for (const g of [built.body, built.tint]) Object.values(g).forEach(m => { m.geometry.attributes.aAnim.needsUpdate = true; });
    built.white.geometry.attributes.aAnim.needsUpdate = true;
  }
  // the stops are placed in metres east, up and south of their middle (glTF axes), and one matrix takes that to the map's
  // mercator units: placing them in mercator units directly lost metres to 32-bit rounding on the GPU
  function place() { // on the terrain (0 when it is off)
    if (opts.floating) return;
    const on = opts.terrainOn(), n = list.length || 1, k = Math.PI / 180, R0 = 6371008.8;
    const lng0 = list.reduce((t, s) => t + s.lng, 0) / n, lat0 = list.reduce((t, s) => t + s.lat, 0) / n, kx = k * R0 * Math.cos(lat0 * k), ky = k * R0;
    const mc = opts.ML.MercatorCoordinate.fromLngLat([lng0, lat0], 0), u = mc.meterInMercatorCoordinateUnits();
    model.makeTranslation(mc.x, mc.y, mc.z).multiply(new THREE.Matrix4().makeScale(u, -u, u)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    for (const s of list) s.g.position.set((s.lng - lng0) * kx + (s.dx || 0), on ? opts.heightAt(s.lng, s.lat) : 0, -(s.lat - lat0) * ky);
  }
  // the ground the map draws, where the markers (the tap targets) stand: its terrain tiles can sit a few metres off the
  // terrain function (8 m in places), so each drawn frame asks the map, and the function only stands in until tiles load
  const ground = s => { const h = opts.terrainOn() && map.queryTerrainElevation ? map.queryTerrainElevation([s.lng, s.lat]) : null; return h == null ? (opts.terrainOn() ? opts.heightAt(s.lng, s.lat) : 0) : h; };
  // a soft round light: white in the middle, fading out; the materials tint it
  function glowTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  }
  const glowMat = (c, o) => new THREE.MeshBasicMaterial({ map: glowTex, color: opts.colours[c], transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  function tint(night) {
    for (const [c, m] of Object.entries(mats)) m.emissive.set(opts.colours[c]).multiplyScalar(night ? .6 : .38);
    if (whiteM) whiteM.emissive.set(0xffffff).multiplyScalar(night ? .3 : .12);
    for (const m of Object.values(glowM)) m.opacity = (night ? .6 : .7) * (opts.glowStrength ?? 1);
    for (const m of Object.values(poolM)) m.opacity = (night ? .6 : .55) * (opts.glowStrength ?? 1);
    if (hemi) hemi.intensity = night ? 1.6 : 2.2;
    if (key) key.intensity = night ? 1.6 : 2.6;
  }
  // The map redraws only when asked: while a stop animates, a timer asks 15 times a second, but only with the map on screen and
  // the page visible. If the frames come slower than SLOW for a couple of seconds the ambient animation stops (the selected one
  // keeps playing) rather than make the page lag.
  function loop() {
    const want = loaded && (!opts.floating || list.some(s => !photos.get(s.key)?.material.map)) && opts.motion() && onScreen && !document.hidden && !paused &&
      (opts.floating || !!sel || (opts.ambient() && !gaveUp));
    if (opts.floating) {
      if (want && activeSince===null) activeSince=performance.now();
      if (!want && activeSince!==null) {
        animationTime+=performance.now()-activeSince;
        activeSince=null;
      }
    }
    if (want && !timer) { slow = fast = 0; lastRender = 0; timer = setInterval(() => { if (map && (!opts.floating || !map.isMoving())) map.triggerRepaint(); }, opts.floating ? WORLD_TICK : TICK); }
    else if (!want && timer) { clearInterval(timer); timer = null; }
    animate();
  }
  const model = new THREE.Matrix4(), QUAD = new THREE.PlaneGeometry(1, 1), EYE = new THREE.Vector3(), O = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), L = new THREE.Matrix4(), Q = new THREE.Quaternion();
  const RIGHT = new THREE.Vector3(), TILT = new THREE.Quaternion();
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), QY = new THREE.Quaternion(), QF = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  let io = null; const vis = () => loop();
  return {
    id: 'stops3d', type: 'custom', renderingMode: '3d',
    onAdd(m, gl) {
      map = m;
      camera = new THREE.Camera(); scene = new THREE.Scene();
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false; renderer.setPixelRatio(1);
      hemi = new THREE.HemisphereLight(0xffffff, 0x50586e, 2.2); scene.add(hemi);
      key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(-.4, .8, .45); scene.add(key); // from the south-west, above (glTF: y up, z south)
      document.addEventListener('visibilitychange', vis);
      if (window.IntersectionObserver) { io = new IntersectionObserver(es => { onScreen = es[es.length - 1].isIntersecting; loop(); }); io.observe(m.getContainer()); }
      new GLTFLoader().load(opts.url, gltf => {
        if (map !== m) return;
        const get = n => gltf.scene.getObjectByName(n);
        const b = get('body'), t = get('tint'), w = get('white');
        if (![b, t, w].every(o => o && o.isMesh && o.geometry.getAttribute('_part'))) { opts.onError && opts.onError(new Error('heart-stop.glb has no body, tint and white meshes with parts')); return; }
        geos = { body: prep(b), tint: prep(t), white: prep(w) };
        if (opts.floating) {
          pickGeometry = geos.body.clone();
          // The same tight bounding sphere covers both the prism and the disc,
          // including their rotation around the model center.
          pickGeometry.boundingBox=null;
          pickGeometry.boundingSphere = new THREE.Sphere(pickCenter.clone(),.4);
          pickMesh = new THREE.Mesh(pickGeometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
        }
        glowTex = glowTexture();
        const std = col => patch(new THREE.MeshStandardMaterial({ color: col, vertexColors: true, roughness: .45, metalness: 0 }));
        whiteM = std(0xffffff);
        for (const c of Object.keys(opts.colours)) { mats[c] = std(opts.colours[c]); glowM[c] = glowMat(c, .7); poolM[c] = glowMat(c, .55); }
        tint(opts.night()); loaded = true; if (list.length) build(); loop();
        m.triggerRepaint();
        opts.onReady && opts.onReady();
      }, undefined, e => opts.onError && opts.onError(e));
    },
    render(gl, { defaultProjectionData }) {
      if (paused || !loaded || !list.length || !built || (!opts.floating && defaultProjectionData.projectionTransition > 0)) return;
      const now = performance.now();
      if (!opts.floating && timer && lastRender && U.hold == null) { // the campus animation pauses when frames stay slow
        const dt = now - lastRender;
        if (dt < 1000) { if (dt > SLOW) { slow++; fast = 0; } else if (++fast > 4) slow = Math.max(0, slow - 1); if (slow > 12 && !sel) { gaveUp = true; loop(); } }
      }
      lastRender = now;
      const elapsed = opts.floating ? animationTime+(activeSince===null ? 0 : now-activeSince) : now-t0;
      U.uTime.value = U.hold != null ? U.hold : elapsed / 1000;
      // The model uses normalized Mercator coordinates, not the map's world-pixel coordinates.
      camera.projectionMatrix.fromArray(defaultProjectionData.mainMatrix);
      const globe = map.transform.isGlobeRendering;
      const width = map.getCanvas().clientWidth, height = map.getCanvas().clientHeight;
      if (opts.floating) {
        // Keep translations and projection multiplies in double precision
        // before uploading per-instance matrices to the GPU.
        worldFrame.fromArray(map.transform.getMatrixForModel(map.getCenter(),0));
        worldInverse.copy(worldFrame).invert();
        camera.projectionMatrix.multiply(worldFrame);
      } else camera.projectionMatrix.multiply(model);
      const z = map.getZoom(), lat = map.getCenter().lat, mpp = 40075016.686 * Math.cos(lat * Math.PI / 180) / (512 * Math.pow(2, z));
      const t = U.uTime.value, mov = opts.motion(), face = -map.getBearing() * Math.PI / 180;
      // the halos face the camera: from the target, the camera is up by the pitch and back against the bearing
      const b = map.getBearing() * Math.PI / 180, p = map.getPitch() * Math.PI / 180;
      EYE.set(-Math.sin(b) * Math.sin(p), Math.cos(p), Math.cos(b) * Math.sin(p)); Q.setFromRotationMatrix(L.lookAt(EYE, O, UP));
      if (opts.floating) {
        // Lean toward the camera in a flat view so the heart still has a visible face.
        RIGHT.set(Math.cos(b), 0, Math.sin(b));
        TILT.setFromAxisAngle(RIGHT, -Math.max(0, Math.PI / 3 - p));
      }
      const sc = PX * mpp; // metres: one fixed size on screen
      let animationChanged = false;
      for (const s of list) {
        const shown = opts.shown(s.key) && (!globe || !opts.floating || !map.transform.isLocationOccluded(s.location)); s.g.visible = shown;
        if (shown && !opts.floating) { s.g.scale.setScalar(sc); s.g.position.y = ground(s); }
        // Use the still, viewer-facing pose only after a World photo has decoded.
        const entry = opts.floating ? photos.get(s.key) : null;
        const moving = mov && !entry?.material.map;
        const ang = moving ? s.phase + t * (s.key === sel ? 4.2 : .7) : face; // still: the stop faces the viewer
        QY.setFromAxisAngle(UP, ang);
        if (opts.floating) {
          QY.premultiply(TILT);
          if (shown && s.terrainVersion!==terrainVersion) {
            s.elevation=ground(s);
            s.terrainVersion=terrainVersion;
          }
          pose.fromArray(map.transform.getMatrixForModel(s.location,s.elevation || 0)).premultiply(worldInverse);
          clip.multiplyMatrices(camera.projectionMatrix,pose);
          const ppm = shown ? pixelsPerMetre(clip,width,height) : 0;
          const localMpp = 40075016.686 * Math.cos(s.lat * Math.PI / 180) / (512 * 2**z);
          const scale = ppm > 0 && Number.isFinite(ppm) ? PX*localMpp*Math.max(.2,Math.min(5,1/(ppm*localMpp))) : 0;
          const inRange = s.key===sel || opts.inRange?.(s);
          const state = moving ? (inRange ? 1 : 2) : 0;
          if (state!==s.animState) {
            s.animState=state;
            s.activatedAt=t;
            writeAnimation(s,-t/10,state);
            animationChanged=true;
          }
          s.frame=state===1 ? ((t-s.activatedAt)%10+10)%10*24+1 : state===2 ? 1 : 130;
          const float = moving ? (.11 + .07 * Math.sin(2.5*t+s.phase))*scale : .11*scale;
          P.set(0,float,0); S.setScalar(scale);
          M.compose(P,QY,S).premultiply(pose);
          built.body[s.cat].setMatrixAt(s.i,M); built.tint[s.cat].setMatrixAt(s.i,M); built.white.setMatrixAt(s.gi,M);
          s.clip = scale ? (s.clip || new THREE.Matrix4()).multiplyMatrices(camera.projectionMatrix,M) : null;
          entry?.faces.forEach((face,index) => {
            face.visible = !!(scale && entry.material.map && s.frame>=105 && s.frame<217);
            if (face.visible) {
              face.matrix.multiplyMatrices(M,index ? photoBack : photoFront);
              face.matrixWorldNeedsUpdate = true;
            }
          });
          P.set(0,float+DISC_Y*scale,0); S.setScalar(scale*1.25);
          M.compose(P,Q,S).premultiply(pose); built.halo[s.cat].setMatrixAt(s.i,M);
          P.set(0,.02*scale,0); S.setScalar(scale*1.1);
          M.compose(P,QF,S).premultiply(pose); built.pool[s.cat].setMatrixAt(s.i,M);
          continue;
        }
        const k = shown ? sc : 0, gp = s.g.position;
        const groundY = gp.y;
        S.setScalar(k); M.compose(gp, QY, S);
        built.body[s.cat].setMatrixAt(s.i, M); built.tint[s.cat].setMatrixAt(s.i, M); built.white.setMatrixAt(s.gi, M);
        P.set(gp.x, gp.y + DISC_Y * k, gp.z); S.setScalar(k * 1.25); M.compose(P, Q, S); built.halo[s.cat].setMatrixAt(s.i, M);
        P.set(gp.x, groundY + .02 * k, gp.z); S.setScalar(k * 1.1); M.compose(P, QF, S); built.pool[s.cat].setMatrixAt(s.i, M);
      }
      for (const g of [built.body, built.tint, built.halo, built.pool]) Object.values(g).forEach(m => { m.instanceMatrix.needsUpdate = true; });
      built.white.instanceMatrix.needsUpdate = true;
      if (animationChanged) updateAnimationAttributes();
      renderer.resetState();
      renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      if (opts.floating) {
        // The World hearts are the final overlay. Give their meshes a clean depth buffer
        // so buildings cannot cover the tap target and the meshes still occlude one another.
        renderer.state.buffers.depth.setMask(true);
        renderer.clearDepth();
      }
      renderer.render(scene, camera);
    },
    onRemove() {
      clearInterval(timer); timer = null; document.removeEventListener('visibilitychange', vis); if (io) { io.disconnect(); io = null; }
      if (built) {
        for (const group of [built.body,built.tint,built.halo,built.pool]) Object.values(group).forEach(disposeInstances);
        disposeInstances(built.white);
      }
      if (geos) Object.values(geos).forEach(g => g.dispose());
      [whiteM, ...Object.values(mats), ...Object.values(glowM), ...Object.values(poolM)].forEach(mt => mt && mt.dispose());
      photos.forEach(disposePhoto); photos.clear();
      faceGeometry?.dispose();
      pickGeometry?.dispose(); pickMesh?.material.dispose();
      QUAD.dispose(); if (glowTex) glowTex.dispose();
      renderer && renderer.dispose(); loaded = false; map = null; built = null;
    },
    /** The stops: [{key, lng, lat, cat: 1|2|3}]. */
    set(stops) {
      const nextKeys = new Set(stops.map(s => s.key));
      for (const [key,entry] of photos) if (!nextKeys.has(key)) { disposePhoto(entry); photos.delete(key); }
      const previous=new Map(list.map(stop=>[stop.key,stop]));
      list=stops.map(stop=>({
        ...previous.get(stop.key),...stop,location:opts.floating ? new opts.ML.LngLat(stop.lng,stop.lat) : null
      }));
      if (opts.floating) stops.forEach(s => setPhoto(s.key,s.photo));
      if (loaded) {
        build();
        if (opts.floating) loop();
      }
      map && map.triggerRepaint();
    },
    pause(on) { paused=on; loop(); },
    terrainChanged() { terrainVersion++; },
    setPhoto,
    hasPhoto(key) { return !!photos.get(key)?.material.map; },
    screenOf(key) {
      const matrix = list.find(s=>s.key===key)?.clip;
      if (!matrix || !map) return null;
      discPoint.set(0,DISC_Y,0).applyMatrix4(matrix);
      return {x:(1+discPoint.x)*map.getCanvas().clientWidth/2,
        y:(1-discPoint.y)*map.getCanvas().clientHeight/2};
    },
    hitTest(point) {
      if (!pickMesh || !map) return [];
      const x=2*point.x/map.getCanvas().clientWidth-1, y=1-2*point.y/map.getCanvas().clientHeight;
      return list.filter(stop=>{
        if (!stop.clip) return false;
        clip.copy(stop.clip).invert();
        near.set(x,y,-1).applyMatrix4(clip);
        far.set(x,y,1).applyMatrix4(clip);
        raycaster.ray.set(near,far.sub(near).normalize());
        if (!raycaster.ray.intersectsSphere(pickGeometry.boundingSphere)) return false;
        posePickGeometry(stop.frame);
        return raycaster.intersectObject(pickMesh,false).length>0;
      }).map(stop=>stop.key);
    },
    select(k) { sel = k || null; loop(); map && map.triggerRepaint(); },
    /** The terrain was switched, the motion setting, the Layers panel's effects or the look changed. */
    replace() { if (loaded && built) place(); if (opts.ambient() && opts.motion()) gaveUp = false; loop(); map && map.triggerRepaint(); },
    night(on) { if (loaded) tint(on); map && map.triggerRepaint(); },
    repaint() { map && map.triggerRepaint(); },
    get ready() { return loaded; },
    get spinning() { return !!timer; },
    get ambientOff() { return gaveUp; },
    get debug() { return { scene, list, mats, glow: glowM, pool: poolM, built, renderer, model, uniforms: U, THREE }; },
  };
}
