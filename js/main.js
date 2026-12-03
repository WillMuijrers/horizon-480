import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioEngine } from './audio.js';
import { drawTach } from './tach.js';

// =====================================================================
// CONFIG
// =====================================================================
const RACE_TIME = 20;
const LANES = [-2.5, 2.5];
const WS = 1.5;                // wereld-eenheden per echte meter (overdreven snelheidsgevoel)
const SPAN = 1200;             // lengte van de recycle-zone voor decor
const SPAWN_Z = -900;
const REDLINE = 8000;
const GEAR_TOP = [0, 62, 108, 155, 200, 248, 300];   // km/h op de rode lijn per versnelling
const GEAR_ACC = [0, 42, 32, 25.5, 20.5, 16.5, 13.5]; // km/h per seconde bij max koppel
const BOOST_ADD = 90, BOOST_MAX = 180, BOOST_DECAY = 0.38;
const MAX_DISPLAY = 480;

const PINK = '#ff2fd0', CYAN = '#21f6ff', PURPLE = '#7b2cff', YELLOW = '#ffe45e', ORANGE = '#ff5a1f';
const FOGC = '#2a0845';
const C = (hex, mul = 1) => new THREE.Color(hex).multiplyScalar(mul);
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rand = (a, b) => a + Math.random() * (b - a);

// =====================================================================
// RENDERER / SCENE
// =====================================================================
const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (IS_TOUCH) document.body.classList.add('touch');
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, IS_TOUCH ? 1 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(FOGC, 140, 1000);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);
camera.position.set(0, 2.3, 7);

// Vaporwave omgevingsreflectie voor de auto
function makeEnvTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#0a0024'); gr.addColorStop(0.3, '#3b0f7a'); gr.addColorStop(0.46, '#ff4fb8');
  gr.addColorStop(0.5, '#ffd36e'); gr.addColorStop(0.505, '#1b0640'); gr.addColorStop(1, '#050010');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  g.fillStyle = '#21f6ff'; g.fillRect(0, 150, 1024, 5); g.fillRect(0, 90, 1024, 3);
  g.fillStyle = '#ff2fd0'; g.fillRect(0, 200, 1024, 6);
  const sg = g.createRadialGradient(256, 215, 0, 256, 215, 110);
  sg.addColorStop(0, '#fff6a0'); sg.addColorStop(0.5, '#ff7ac8'); sg.addColorStop(1, 'rgba(255,60,160,0)');
  g.fillStyle = sg; g.fillRect(100, 80, 320, 260);
  g.strokeStyle = 'rgba(255,47,208,.7)'; g.lineWidth = 2;
  for (let x = 0; x < 1024; x += 32) { g.beginPath(); g.moveTo(x, 258); g.lineTo(x, 512); g.stroke(); }
  for (const y of [270, 290, 320, 360, 410, 470]) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromEquirectangular(makeEnvTexture()).texture;

scene.add(new THREE.HemisphereLight('#ff7ad9', '#1a0a3a', 0.7));
const keyLight = new THREE.DirectionalLight('#ffb3e6', 1.6); keyLight.position.set(-6, 9, -12); scene.add(keyLight);
const rimLight = new THREE.DirectionalLight('#5ce1ff', 1.4); rimLight.position.set(7, 5, 12); scene.add(rimLight);

// =====================================================================
// SKY / SUN / MOUNTAINS
// =====================================================================
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(4500, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      cTop: { value: C('#07001c') }, cMid: { value: C('#3a0f78') },
      cHor: { value: C('#e83a9a') }, cBelow: { value: C('#12002a') }, uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 cTop, cMid, cHor, cBelow; uniform float uTime;
      varying vec3 vDir;
      float hash(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      void main(){
        float y = vDir.y;
        vec3 col = y > 0.0 ? mix(cHor, cMid, smoothstep(0.0, 0.14, y)) : cBelow;
        col = mix(col, cTop, smoothstep(0.14, 0.6, y));
        col += cHor * 0.45 * exp(-abs(y) * 60.0);
        vec3 sp = floor(vDir * 420.0);
        float h = hash(sp);
        float star = step(0.9965, h) * smoothstep(0.08, 0.45, y);
        star *= 0.55 + 0.45 * sin(uTime * 3.0 + h * 200.0);
        col += vec3(star) * vec3(1.0, 0.85, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
sky.renderOrder = -10;
scene.add(sky);

const SUN_Z = -2800, SUN_Y = 250;
const sunGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(2800, 2800),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { cGlow: { value: C('#ff3d8b') }, uPulse: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 cGlow; uniform float uPulse; varying vec2 vUv;
      void main(){ float d = length(vUv-0.5)*2.0; float a = pow(max(0.0,1.0-d),3.0)*(0.32+0.1*uPulse); gl_FragColor = vec4(cGlow*a, a); }`,
  })
);
sunGlow.position.set(0, SUN_Y, SUN_Z - 50); sunGlow.renderOrder = -6;
scene.add(sunGlow);

const sun = new THREE.Mesh(
  new THREE.PlaneGeometry(940, 940),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { cTop: { value: C(YELLOW, 1.05) }, cBot: { value: C('#ff1f7a', 1.0) }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 cTop, cBot; uniform float uTime; varying vec2 vUv;
      void main(){
        vec2 p = vUv - 0.5;
        float d = length(p);
        float a = smoothstep(0.5, 0.492, d);
        float y = vUv.y;
        vec3 col = mix(cBot, cTop, smoothstep(0.15, 0.85, y));
        if (y < 0.58) {
          float t = (0.58 - y) / 0.58;
          float band = fract(y * 13.0 + uTime * 0.35);
          a *= smoothstep(t * 0.8 - 0.02, t * 0.8 + 0.02, band);
        }
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }`,
  })
);
sun.position.set(0, SUN_Y, SUN_Z); sun.renderOrder = -5;
scene.add(sun);

// Wireframe bergen met vallei in het midden
(function makeMountains() {
  const geo = new THREE.PlaneGeometry(5200, 700, 104, 14);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const ph = Array.from({ length: 6 }, () => Math.random() * 10);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const v = ss(230, 820, Math.abs(x));
    const depth = Math.pow(1 - Math.abs(z) / 350, 0.7);
    const n = 0.5 + 0.25 * Math.sin(x * 0.006 + ph[0]) + 0.15 * Math.sin(x * 0.017 + z * 0.01 + ph[1])
      + 0.1 * Math.sin(x * 0.041 - z * 0.03 + ph[2]);
    pos.setY(i, v * depth * (50 + 230 * n) + (v > 0.05 ? rand(-6, 6) : 0));
  }
  geo.computeVertexNormals();
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    color: '#0d0024', fog: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }));
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({
    color: C(PINK, 1.0), fog: false, transparent: true, opacity: 0.8, toneMapped: false,
  }));
  const g = new THREE.Group(); g.add(fill, wire);
  g.position.z = -1900;
  scene.add(g);
})();

// =====================================================================
// GROUND GRID + ROAD
// =====================================================================
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(6000, 3300).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: {
      uOffset: { value: 0 }, cLine: { value: C(PINK, 1.1) }, cLine2: { value: C(CYAN, 1.2) },
      cBase: { value: C('#0b0020') }, cFog: { value: C(FOGC) }, uPulse: { value: 0 },
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      uniform float uOffset, uPulse; uniform vec3 cLine, cLine2, cBase, cFog; varying vec3 vW;
      void main(){
        float dist = length(vW.xz - cameraPosition.xz);
        vec2 g = vec2(vW.x, vW.z - uOffset) / 8.0;
        vec2 fw = max(fwidth(g), vec2(1e-4));
        vec2 gl = abs(fract(g - 0.5) - 0.5) / fw;
        float line = 1.0 - min(min(gl.x, gl.y), 1.0);
        vec2 gg = abs(fract(g - 0.5) - 0.5);
        float glow = exp(-min(gg.x, gg.y) * 16.0) * 0.3;
        float fade = 1.0 - smoothstep(120.0, 1400.0, dist);
        vec3 lc = mix(cLine, cLine2, (1.0 - smoothstep(60.0, 600.0, dist)) * 0.25);
        vec3 col = cBase + lc * (line * (1.4 + uPulse * 0.6) + glow) * fade;
        col = mix(col, cFog, smoothstep(250.0, 2600.0, dist));
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
ground.position.set(0, -0.03, -1500);
scene.add(ground);

const road = new THREE.Mesh(
  new THREE.PlaneGeometry(12.6, 3000).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: {
      uOffset: { value: 0 }, cBase: { value: C('#140632') }, cEdge: { value: C(PINK) },
      cCenter: { value: C(CYAN) }, cStripe: { value: C(PURPLE) }, cFog: { value: C(FOGC) },
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      uniform float uOffset; uniform vec3 cBase, cEdge, cCenter, cStripe, cFog; varying vec3 vW;
      void main(){
        float x = vW.x, z = vW.z - uOffset;
        float dist = length(vW.xz - cameraPosition.xz);
        vec3 col = cBase;
        // glanzende "chrome" sheen naar het midden van elke baan
        col += cStripe * 0.18 * (1.0 - smoothstep(0.0, 2.6, abs(abs(x) - 2.5)));
        float hs = abs(fract(z / 7.0) - 0.5);
        col += cStripe * 0.35 * smoothstep(0.46, 0.5, hs);
        float ax = abs(x);
        float e = abs(ax - 5.9);
        col += cEdge * (smoothstep(0.2, 0.0, e) * 3.0 + exp(-e * 2.5) * 0.35);
        float dash = step(0.45, fract(z / 9.0));
        col += cCenter * smoothstep(0.16, 0.0, abs(x)) * dash * 2.6;
        col = mix(col, cFog, smoothstep(120.0, 1100.0, dist));
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
);
road.position.set(0, 0, -1400);
scene.add(road);

// =====================================================================
// SCROLLING DECOR (instanced)
// =====================================================================
class Scroller {
  constructor(geo, mat, list, colors) {
    this.mesh = new THREE.InstancedMesh(geo, mat, list.length);
    this.mesh.frustumCulled = false;
    this.list = list;
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.p = new THREE.Vector3(); this.s = new THREE.Vector3();
    if (colors) list.forEach((it, i) => this.mesh.setColorAt(i, colors(it, i)));
    scene.add(this.mesh);
    this.update(0);
  }
  update(dz) {
    const { list, m, q, e, p, s } = this;
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      it.z += dz;
      if (it.z > 40) it.z -= SPAN;
      e.set(0, it.ry || 0, 0); q.setFromEuler(e);
      p.set(it.x, it.y || 0, it.z); s.setScalar(it.s || 1);
      m.compose(p, q, s);
      this.mesh.setMatrixAt(i, m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function makePalmGeo() {
  const parts = [];
  let px = 0, py = 0;
  for (let i = 0; i < 8; i++) {
    const h = 1.35, r = 0.3 - i * 0.022, a = i * 0.065;
    const g = new THREE.CylinderGeometry(r - 0.025, r, h, 6, 1);
    g.rotateZ(-a);
    g.translate(px + Math.sin(a) * h / 2, py + Math.cos(a) * h / 2, 0);
    parts.push(g);
    px += Math.sin(a) * h; py += Math.cos(a) * h;
  }
  for (let k = 0; k < 9; k++) {
    const L = 4.6;
    const g = new THREE.PlaneGeometry(L, 1.0, 10, 1);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v) + L / 2, y = pos.getY(v);
      const taper = Math.sin(Math.PI * Math.min(1, x / L * 0.95 + 0.05));
      pos.setXYZ(v, x, 0.35 * x - 0.17 * x * x, y * taper);
    }
    g.computeVertexNormals();
    g.rotateY((k / 9) * Math.PI * 2 + rand(-0.2, 0.2));
    g.translate(px, py, 0);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const palmList = [];
for (let i = 0; i < 40; i++) {
  const side = i % 2 ? 1 : -1;
  palmList.push({ x: side * rand(10, 24), z: -i * 30, ry: rand(0, 6.28), s: rand(0.95, 1.5) });
}
const palms = new Scroller(makePalmGeo(), new THREE.MeshStandardMaterial({
  color: '#22093d', emissive: '#ff2fa8', emissiveIntensity: 0.12, roughness: 0.6, side: THREE.DoubleSide,
}), palmList);

const postList = [];
for (let i = 0; i < 60; i++) for (const side of [-1, 1]) postList.push({ x: side * 6.8, y: 1.6, z: -i * 20 - (side > 0 ? 10 : 0), side });
const postMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
const posts = new Scroller(new THREE.BoxGeometry(0.14, 3.2, 0.14), postMat, postList,
  (it) => (it.side < 0 ? C(PINK, 1.7) : C(CYAN, 1.5)));

const archList = [];
for (let i = 0; i < 8; i++) archList.push({ x: 0, z: -60 - i * 150, i });
const archMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
const arches = new Scroller(new THREE.TorusGeometry(7.6, 0.2, 8, 64, Math.PI), archMat, archList,
  (it) => (it.i % 2 ? C(CYAN, 1.6) : C(PINK, 1.7)));

// zwevende wireframe-vormen in de verte
const floaters = [];
const fGeos = [new THREE.OctahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 0), new THREE.TetrahedronGeometry(1, 0), new THREE.TorusKnotGeometry(0.7, 0.22, 48, 6)];
for (let i = 0; i < 14; i++) {
  const side = i % 2 ? 1 : -1;
  const mesh = new THREE.Mesh(fGeos[i % fGeos.length], new THREE.MeshBasicMaterial({
    color: i % 3 === 0 ? C(CYAN, 1.8) : C(PINK, 1.8), wireframe: true, toneMapped: false,
  }));
  const s = rand(6, 16);
  mesh.scale.setScalar(s);
  mesh.position.set(side * rand(60, 160), rand(18, 70), -i * (SPAN / 14));
  mesh.userData.spin = new THREE.Vector3(rand(-0.4, 0.4), rand(-0.6, 0.6), rand(-0.3, 0.3));
  scene.add(mesh);
  floaters.push(mesh);
}

// =====================================================================
// PICKUPS & POTHOLES
// =====================================================================
const chevShape = new THREE.Shape();
chevShape.moveTo(-1.3, 0); chevShape.lineTo(0, 0.8); chevShape.lineTo(1.3, 0);
chevShape.lineTo(1.3, 0.5); chevShape.lineTo(0, 1.3); chevShape.lineTo(-1.3, 0.5); chevShape.closePath();
const chevGeo = new THREE.ShapeGeometry(chevShape).rotateX(-Math.PI / 2);
const gemGeo = new THREE.OctahedronGeometry(0.75, 0);
const gemWireGeo = new THREE.OctahedronGeometry(1.1, 0);
const beamGeo = new THREE.CylinderGeometry(0.45, 0.9, 40, 16, 1, true);
const holeGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
const rimGeo = new THREE.RingGeometry(0.98, 1.2, 28).rotateX(-Math.PI / 2);
const innerGeo = new THREE.RingGeometry(0.45, 0.62, 20).rotateX(-Math.PI / 2);

const matGem = new THREE.MeshBasicMaterial({ color: C(CYAN, 2.4), toneMapped: false });
const matGemWire = new THREE.MeshBasicMaterial({ color: C('#ffffff', 1.6), wireframe: true, toneMapped: false });
const matChev = new THREE.MeshBasicMaterial({ color: C(CYAN, 2.2), toneMapped: false, side: THREE.DoubleSide });
const matChev2 = new THREE.MeshBasicMaterial({ color: C(YELLOW, 2.0), toneMapped: false, side: THREE.DoubleSide });
const matBeam = new THREE.MeshBasicMaterial({ color: C(CYAN), transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const matHole = new THREE.MeshBasicMaterial({ color: '#000000' });
const matRim = new THREE.MeshBasicMaterial({ color: C(ORANGE, 2.6), toneMapped: false });
const matInner = new THREE.MeshBasicMaterial({ color: C('#ff1040', 0.9), toneMapped: false });

function makeBoostObj() {
  const g = new THREE.Group();
  const gem = new THREE.Mesh(gemGeo, matGem); gem.position.y = 1.3; gem.scale.y = 1.4;
  const wire = new THREE.Mesh(gemWireGeo, matGemWire); wire.position.y = 1.3; wire.scale.y = 1.4;
  g.add(gem, wire);
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(chevGeo, i === 1 ? matChev2 : matChev);
    c.position.set(0, 0.03, 3.2 - i * 1.5);
    g.add(c);
  }
  const beam = new THREE.Mesh(beamGeo, matBeam); beam.position.y = 20; g.add(beam);
  g.userData = { gem, wire };
  return g;
}
function makeHoleObj() {
  const g = new THREE.Group();
  const h = new THREE.Mesh(holeGeo, matHole); h.position.y = 0.02;
  const r = new THREE.Mesh(rimGeo, matRim); r.position.y = 0.025;
  const n = new THREE.Mesh(innerGeo, matInner); n.position.y = 0.03;
  g.add(h, r, n);
  g.scale.set(1.75, 1, 1.15);
  return g;
}

const pools = { boost: [], hole: [] };
const items = [];
function getObj(type) {
  let o = pools[type].find((x) => !x.visible);
  if (!o) { o = type === 'boost' ? makeBoostObj() : makeHoleObj(); scene.add(o); pools[type].push(o); }
  o.visible = true;
  return o;
}
function addItem(type, lane, z) {
  const obj = getObj(type);
  const x = LANES[lane];
  obj.position.set(x, 0, z);
  items.push({ type, lane, x, z, obj, done: false });
}
function spawnRow(z) {
  const r = Math.random(), lane = Math.random() < 0.5 ? 0 : 1;
  if (r < 0.4) addItem('hole', lane, z);
  else if (r < 0.68) addItem('boost', lane, z);
  else { addItem('hole', lane, z); addItem('boost', 1 - lane, z); }
}
function clearItems() {
  for (const it of items) it.obj.visible = false;
  items.length = 0;
}
let spawnDist = 0, nextGap = 80;
function populate() {
  clearItems();
  for (let z = -110; z > SPAWN_Z; z -= rand(70, 120)) spawnRow(z);
  spawnDist = 0; nextGap = 80;
}

// =====================================================================
// CAR
// =====================================================================
const car = new THREE.Group();
const carBody = new THREE.Group();
car.add(carBody);
scene.add(car);

function radialTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.85)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
shadow.position.y = 0.035;
const underglowMat = new THREE.MeshBasicMaterial({
  map: radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), color: C(PINK, 1.6),
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
});
const underglow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 7.4).rotateX(-Math.PI / 2), underglowMat);
underglow.position.y = 0.045;
car.add(shadow, underglow);

// Boost-strepen achter de auto (F-Zero stijl)
const trailMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uColor: { value: C(CYAN, 2) }, uOpacity: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
    void main(){ float a = pow(1.0 - vUv.y, 1.6) * (1.0 - pow(abs(vUv.x - 0.5) * 2.0, 2.0)) * uOpacity; gl_FragColor = vec4(uColor * a, a); }`,
});
function trailGeo() {
  const a = new THREE.PlaneGeometry(0.42, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2);
  const b = a.clone().rotateZ(Math.PI / 2);
  return mergeGeometries([a, b]);
}
const trails = [-0.52, 0.52].map((x) => {
  const m = new THREE.Mesh(trailGeo(), trailMat);
  m.position.set(x, 0.75, 2.1);
  m.scale.z = 0.01;
  carBody.add(m);
  return m;
});

function styleCar(model) {
  model.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.material.name || '').toLowerCase();
    let m;
    if (name.startsWith('carpaint')) {
      m = new THREE.MeshPhysicalMaterial({
        color: '#ff4fc4', metalness: 0.55, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06,
        iridescence: 0.9, iridescenceIOR: 1.6, iridescenceThicknessRange: [180, 650], envMapIntensity: 1.3,
      });
    } else if (/^(chrome|rim|mirror)/.test(name)) {
      m = new THREE.MeshStandardMaterial({ color: '#f0e8ff', metalness: 1, roughness: 0.07, envMapIntensity: 1.6 });
    } else if (/^(mattemetal|brakedisk)/.test(name)) {
      m = new THREE.MeshStandardMaterial({ color: '#b8a8d8', metalness: 1, roughness: 0.35 });
    } else if (name.startsWith('windowglass')) {
      m = new THREE.MeshPhysicalMaterial({ color: '#16c8ff', metalness: 0.9, roughness: 0.04, transparent: true, opacity: 0.6, envMapIntensity: 2 });
    } else if (name.startsWith('clearglass')) {
      m = new THREE.MeshStandardMaterial({ color: '#d8f6ff', metalness: 0.9, roughness: 0.05, transparent: true, opacity: 0.4 });
    } else if (name.startsWith('redglass')) {
      m = new THREE.MeshStandardMaterial({ color: '#ff1060', emissive: '#ff1a5e', emissiveIntensity: 5 });
    } else if (name.startsWith('orangeglass')) {
      m = new THREE.MeshStandardMaterial({ color: '#ff8a20', emissive: '#ff6a00', emissiveIntensity: 1.5, transparent: true, opacity: 0.85 });
    } else if (name.startsWith('tire')) {
      m = new THREE.MeshStandardMaterial({ color: '#141018', roughness: 0.9 });
    } else if (name.startsWith('black')) {
      m = new THREE.MeshStandardMaterial({ color: '#100a18', metalness: 0.4, roughness: 0.45 });
    } else if (name.startsWith('interior')) {
      m = new THREE.MeshStandardMaterial({ color: '#3a1460', roughness: 0.8 });
    } else {
      const src = o.material;
      m = new THREE.MeshStandardMaterial({ color: src.color, metalness: src.metalness, roughness: src.roughness });
    }
    o.material = m;
  });
}

function fallbackCar() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 4.2), new THREE.MeshPhysicalMaterial({ color: '#ff4fc4', metalness: 0.6, roughness: 0.25, clearcoat: 1 }));
  body.position.y = 0.6;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2), new THREE.MeshPhysicalMaterial({ color: '#16c8ff', metalness: 0.9, roughness: 0.05 }));
  top.position.set(0, 1.1, 0.3);
  g.add(body, top);
  return g;
}

// =====================================================================
// SPEED LINES
// =====================================================================
const LINES = 150;
const lineMat = new THREE.MeshBasicMaterial({
  color: C('#c8f8ff', 1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
});
const lineMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.035, 1), lineMat, LINES);
lineMesh.frustumCulled = false;
scene.add(lineMesh);
const lineData = [];
function resetLine(l, z) {
  const a = rand(0, Math.PI * 2), r = rand(3, 11);
  l.x = Math.cos(a) * r; l.y = Math.max(0.3, 1.8 + Math.sin(a) * r * 0.7); l.z = z;
}
for (let i = 0; i < LINES; i++) { const l = {}; resetLine(l, rand(-160, 10)); lineData.push(l); }
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

// =====================================================================
// POST-PROCESSING
// =====================================================================
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.45, 0.82);
composer.addPass(bloom);
const speedPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null }, uStrength: { value: 0 }, uCA: { value: 0.0015 }, uTime: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.56) }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uStrength, uCA, uTime; uniform vec2 uCenter, uRes; varying vec2 vUv;
    float rnd(vec2 c){ return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 dir = vUv - uCenter;
      float d = length(dir);
      float k = uStrength * smoothstep(0.08, 0.7, d);
      float j = rnd(vUv * uRes + uTime);
      vec2 ca = dir * uCA * (1.0 + d * 2.0);
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 10; i++) {
        float t = (float(i) + j) / 10.0;
        vec2 uv = uCenter + dir * (1.0 - k * t);
        acc += vec3(texture2D(tDiffuse, uv + ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - ca).b);
      }
      vec3 col = acc / 10.0;
      col *= 0.93 + 0.07 * sin(vUv.y * uRes.y * 1.4);
      col *= 1.0 - 0.6 * pow(clamp(d * 1.25, 0.0, 1.0), 2.4);
      col += (rnd(vUv * 731.0 + uTime) - 0.5) * 0.025;
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(speedPass);
composer.addPass(new OutputPass());

function onResize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  speedPass.uniforms.uRes.value.set(w * pr, h * pr);
}
addEventListener('resize', onResize);
onResize();

// =====================================================================
// HUD
// =====================================================================
const $ = (id) => document.getElementById(id);
const el = {
  hud: $('hud'), dist: $('dist'), best: $('best'), time: $('time'), boosts: $('boosts'), holes: $('holes'),
  speed: $('speed'), speedFill: $('speedfill'), boostFill: $('boostfill'), tach: $('tach'), msg: $('msg'),
  flash: $('flash'), loading: $('loading'), loadFill: $('loadfill'), loadTxt: $('loadtxt'),
  title: $('titlescreen'), titleBest: $('titlebest'), results: $('results'),
  rank: $('rank'), rdist: $('rdist'), newrec: $('newrec'), rtop: $('rtop'), ravg: $('ravg'),
  rboost: $('rboost'), rholes: $('rholes'), rbest: $('rbest'),
};
let best = Number(localStorage.getItem('horizon480_best') || 0);
let msgTimer = 0;
function showMsg(text, cls = '', dur = 0.9) {
  el.msg.textContent = text;
  el.msg.className = '';
  void el.msg.offsetWidth;
  el.msg.className = 'show ' + cls;
  msgTimer = dur;
}
function flash(color, strength = 0.55) {
  el.flash.style.transition = 'none';
  el.flash.style.background = color;
  el.flash.style.opacity = strength;
  void el.flash.offsetWidth;
  el.flash.style.transition = 'opacity .45s ease-out';
  el.flash.style.opacity = 0;
}
function updateBestLabels() {
  el.best.textContent = `RECORD ${Math.floor(best)} m`;
  el.titleBest.textContent = best > 0 ? `ＲＥＣＯＲＤ　${Math.floor(best)} m` : '';
}
updateBestLabels();

// =====================================================================
// GAME STATE
// =====================================================================
const audio = new AudioEngine();
const S = { mode: 'loading', t: 0, raceT: RACE_TIME, cd: 0, cdShown: 0, finishT: 0, offset: 0, resultsShown: false, speedSum: 0, speedN: 0 };
const P = {};
function resetPlayer() {
  Object.assign(P, {
    lane: 1, x: LANES[1], vx: 0, gear: 1, speed: 0, boost: 0, rpm: 950, shiftT: 0, throttle: 0,
    limiter: false, dist: 0, top: 0, boosts: 0, holes: 0, bump: 0, shake: 0, fovKick: 0,
  });
}
resetPlayer();

function torque(rpm) {
  const t = rpm / REDLINE;
  return 0.18 + 0.82 * ss(0.12, 0.72, t) - 0.15 * ss(0.85, 1.0, t);
}

function physics(dt) {
  const top = GEAR_TOP[P.gear];
  const rpmRaw = (P.speed / top) * REDLINE;
  const eff = P.gear === 1 ? Math.max(rpmRaw, 4300) : rpmRaw;
  P.shiftT = Math.max(0, P.shiftT - dt);
  const on = P.shiftT <= 0;
  let acc = on ? torque(eff) * GEAR_ACC[P.gear] * (P.boost > 15 ? 1.35 : 1) : 0;
  acc -= 0.6 + 0.000045 * P.speed * P.speed;
  P.speed = clamp(P.speed + acc * dt, 0, top);
  P.limiter = on && rpmRaw >= REDLINE - 5;
  P.throttle = on ? 1 : 0;
  let target = Math.max(rpmRaw, 950);
  if (P.gear === 1) target = Math.max(target, 4300);
  if (P.limiter) target = REDLINE - Math.random() * 600;
  P.rpm += (target - P.rpm) * Math.min(1, dt * (P.shiftT > 0 ? 20 : 12));
}

function steer(dir) {
  if (S.mode !== 'race' && S.mode !== 'countdown') return;
  P.lane = dir < 0 ? 0 : 1;
}
function shiftUp() {
  if (S.mode !== 'race') return;
  if (P.gear >= 6) { audio.denied(); return; }
  const before = (P.speed / GEAR_TOP[P.gear]) * REDLINE;
  P.gear++; P.shiftT = 0.16;
  audio.shift(false);
  if (P.speed > 8) {
    if (before >= 7300) showMsg('ＰＥＲＦＥＣＴ　ＳＨＩＦＴ', 'good small', 0.6);
    else if (before < 5300) showMsg('ＴＥ　ＶＲＯＥＧ！', 'bad small', 0.6);
  }
}
function shiftDown() {
  if (S.mode !== 'race') return;
  if (P.gear <= 1) { audio.denied(); return; }
  const newRpm = (P.speed / GEAR_TOP[P.gear - 1]) * REDLINE;
  if (newRpm > 8400) { audio.denied(); showMsg('ＯＶＥＲ－ＲＥＶ！', 'bad small', 0.5); return; }
  P.gear--; P.shiftT = 0.1;
  audio.shift(true);
}

function hitHole() {
  P.speed *= 0.5; P.boost = 0; P.holes++;
  P.shake = 1; P.bump = 1;
  audio.pothole();
  flash('radial-gradient(circle, rgba(255,90,31,.0) 30%, rgba(255,20,60,.9))', 0.8);
  const rpmNow = (P.speed / GEAR_TOP[P.gear]) * REDLINE;
  if (P.gear >= 2 && rpmNow < 4300) showMsg('ＰＵＴＪＥ！　↓ ＳＣＨＡＫＥＬ　ＴＥＲＵＧ', 'bad', 1.4);
  else showMsg('ＰＵＴＪＥ！', 'bad', 1.0);
}
function hitBoost() {
  P.boost = Math.min(BOOST_MAX, P.boost + BOOST_ADD); P.boosts++;
  P.fovKick = 1;
  audio.boost();
  flash('radial-gradient(circle, rgba(33,246,255,0) 35%, rgba(33,246,255,.85))', 0.6);
  showMsg('ＢＯＯＳＴ！', 'good', 0.7);
}

function startRace() {
  audio.init();
  audio.startMusic();
  resetPlayer();
  populate();
  S.raceT = RACE_TIME; S.cd = 3.0; S.cdShown = 4; S.finishT = 0; S.resultsShown = false;
  S.speedSum = 0; S.speedN = 0;
  S.mode = 'countdown';
  el.title.classList.add('hidden');
  el.results.classList.add('hidden');
  el.hud.classList.remove('hidden');
  el.time.classList.remove('warn');
}

function finishRace() {
  S.mode = 'finish'; S.finishT = 0;
  showMsg('ＴＩＭＥ　ＵＰ', '', 1.6);
  audio.finish();
}

function showResults() {
  S.resultsShown = true;
  const d = Math.floor(P.dist);
  const isRec = d > best;
  if (isRec) { best = d; localStorage.setItem('horizon480_best', String(best)); }
  updateBestLabels();
  const rank = d >= 1650 ? 'S' : d >= 1400 ? 'A' : d >= 1150 ? 'B' : d >= 900 ? 'C' : 'D';
  el.rank.textContent = rank;
  el.rdist.textContent = `${d} m`;
  el.newrec.classList.toggle('hidden', !isRec);
  el.rtop.textContent = `${Math.round(P.top)} km/h`;
  el.ravg.textContent = `${Math.round(S.speedN ? S.speedSum / S.speedN : 0)} km/h`;
  el.rboost.textContent = P.boosts;
  el.rholes.textContent = P.holes;
  el.rbest.textContent = `${best} m`;
  el.results.classList.remove('hidden');
}

function primary() {
  if (S.mode === 'title' || (S.mode === 'finish' && S.resultsShown)) startRace();
}

// =====================================================================
// INPUT
// =====================================================================
addEventListener('keydown', (e) => {
  const k = e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') steer(-1);
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') steer(1);
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === 'e' || k === 'E') shiftUp();
  else if (k === 'ArrowDown' || k === 's' || k === 'S' || k === 'q' || k === 'Q') shiftDown();
  else if (k === ' ' || k === 'Enter') primary();
  else if (k === 'm' || k === 'M') audio.toggleMute();
  else if ((k === 'r' || k === 'R') && (S.mode === 'race' || S.mode === 'finish' || S.mode === 'countdown')) startRace();
});
let touch0 = null;
addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; touch0 = { x: t.clientX, y: t.clientY }; }, { passive: true });
addEventListener('touchend', (e) => {
  if (!touch0) return;
  if (e.target.closest && e.target.closest('#touchctl')) { touch0 = null; return; }
  const t = e.changedTouches[0];
  const dx = t.clientX - touch0.x, dy = t.clientY - touch0.y;
  touch0 = null;
  if (S.mode === 'title' || (S.mode === 'finish' && S.resultsShown)) { primary(); return; }
  if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(dx)) { if (dy < 0) shiftUp(); else shiftDown(); return; }
  if (Math.abs(dx) > 40) { steer(dx); return; }
  steer(t.clientX < innerWidth / 2 ? -1 : 1);
});
addEventListener('mousedown', (e) => { if (e.button === 0 && !(e.target.closest && e.target.closest('#touchctl'))) primary(); });
const shiftBtn = document.querySelector('#touchctl .up');
document.querySelectorAll('#touchctl button').forEach((b) => {
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    b.classList.add('on');
    const a = b.dataset.act;
    if (a === 'left') steer(-1); else if (a === 'right') steer(1);
    else if (a === 'up') shiftUp(); else if (a === 'down') shiftDown();
  });
  const off = () => b.classList.remove('on');
  b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off);
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});

// =====================================================================
// LOAD THE VOLVO
// =====================================================================
const loader = new GLTFLoader();
loader.load(encodeURI('Volvo 480.glb'), (gltf) => {
  const model = gltf.scene;
  styleCar(model);
  model.scale.setScalar(0.01);
  model.rotation.y = Math.PI; // neus naar -Z (richting horizon)
  carBody.add(model);
  enterTitle();
}, (ev) => {
  if (ev.total) {
    const p = Math.round((ev.loaded / ev.total) * 100);
    el.loadFill.style.width = p + '%';
    el.loadTxt.textContent = `VOLVO 480 LADEN… ${p}%`;
  }
}, (err) => {
  console.error(err);
  carBody.add(fallbackCar());
  el.loadTxt.textContent = 'GLB NIET GEVONDEN — NOODAUTO GEBRUIKT';
  setTimeout(enterTitle, 1200);
});

function enterTitle() {
  S.mode = 'title';
  resetPlayer();
  P.speed = 150; P.gear = 4;
  populate();
  el.loading.classList.add('hidden');
  el.title.classList.remove('hidden');
}

// =====================================================================
// UPDATE
// =====================================================================
function updateItems(dz, collide) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    const prev = it.z;
    it.z += dz;
    it.obj.position.z = it.z;
    if (it.type === 'boost') {
      it.obj.userData.gem.rotation.y += 0.05;
      it.obj.userData.wire.rotation.y -= 0.03;
      it.obj.userData.gem.position.y = 1.3 + Math.sin(S.t * 4 + it.z * 0.1) * 0.2;
    }
    if (collide && !it.done && prev < -0.8 && it.z >= -0.8) {
      const dx = Math.abs(P.x - it.x);
      if (it.type === 'hole' && dx < 2.0) { it.done = true; hitHole(); }
      if (it.type === 'boost' && dx < 2.4) { it.done = true; it.obj.visible = false; hitBoost(); }
    }
    if (it.z > 20) { it.obj.visible = false; items.splice(i, 1); }
  }
}

function attractPilot() {
  let threat = null;
  for (const it of items) if (it.type === 'hole' && it.lane === P.lane && it.z < -8 && it.z > -70) threat = it;
  if (threat) P.lane = 1 - P.lane;
}

function update(dt) {
  S.t += dt;
  const mode = S.mode;

  if (mode === 'title') {
    attractPilot();
    P.rpm = 6000;
  } else if (mode === 'countdown') {
    S.cd -= dt;
    const n = Math.ceil(S.cd);
    if (n !== S.cdShown && n > 0) { S.cdShown = n; showMsg(String(n), 'count', 0.8); audio.beep(false); }
    P.rpm += ((3500 + Math.sin(S.t * 9) * 1200) - P.rpm) * Math.min(1, dt * 6);
    P.throttle = 0.4;
    if (S.cd <= 0) {
      S.mode = 'race';
      showMsg('ＧＯ！', 'count good', 0.8);
      audio.beep(true);
    }
  } else if (mode === 'race') {
    physics(dt);
    S.raceT -= dt;
    if (S.raceT <= 5) el.time.classList.add('warn');
    if (S.raceT <= 0) { S.raceT = 0; finishRace(); }
  } else if (mode === 'finish') {
    S.finishT += dt;
    P.speed = Math.max(0, P.speed - 70 * dt);
    P.rpm += (1200 - P.rpm) * Math.min(1, dt * 3);
    P.throttle = 0; P.limiter = false;
    if (S.finishT > 1.6 && !S.resultsShown) showResults();
  }

  if (mode !== 'race') P.boost *= Math.exp(-BOOST_DECAY * dt);
  else { P.boost *= Math.exp(-BOOST_DECAY * dt); if (P.boost < 0.5) P.boost = 0; }

  const total = P.speed + P.boost;
  if (mode === 'race') {
    P.dist += (total / 3.6) * dt;
    P.top = Math.max(P.top, total);
    S.speedSum += total; S.speedN++;
  }
  const dz = (total / 3.6) * WS * dt;
  S.offset += dz;

  // decor
  palms.update(dz); posts.update(dz); arches.update(dz);
  for (const f of floaters) {
    f.position.z += dz * 0.6;
    if (f.position.z > 100) f.position.z -= SPAN + 200;
    f.rotation.x += f.userData.spin.x * dt; f.rotation.y += f.userData.spin.y * dt; f.rotation.z += f.userData.spin.z * dt;
  }

  // obstakels
  updateItems(dz, mode === 'race');
  if (mode === 'race' || mode === 'title') {
    spawnDist += dz;
    if (spawnDist >= nextGap) {
      spawnDist = 0;
      spawnRow(SPAWN_Z);
      nextGap = 55 + total * 0.3 + rand(0, 40);
    }
  }

  // baan wisselen
  const prevX = P.x;
  P.x += (LANES[P.lane] - P.x) * Math.min(1, dt * 13);
  P.vx = (P.x - prevX) / Math.max(dt, 1e-4);
  P.shake = Math.max(0, P.shake - dt * 2.2);
  P.bump = Math.max(0, P.bump - dt * 2.5);
  P.fovKick = Math.max(0, P.fovKick - dt * 1.6);
}

// =====================================================================
// RENDER
// =====================================================================
function render(dt) {
  const total = P.speed + P.boost;
  const sn = Math.min(1, total / 420);
  const bn = Math.min(1, P.boost / 100);
  const beat = audio.beat();
  const pulse = Math.pow(1 - (beat % 1), 3);

  // auto
  car.position.x = P.x;
  car.rotation.y = -P.vx * 0.012;
  car.rotation.z = -P.vx * 0.006;
  const jitter = total > 5 ? Math.sin(S.t * 37) * 0.008 * sn : 0;
  carBody.position.y = jitter + 0.22 * P.bump * Math.abs(Math.sin(P.bump * 11));
  carBody.rotation.x = 0.07 * P.bump * Math.sin(P.bump * 13);
  underglowMat.color.copy(C(PINK, 1.4)).lerp(C(CYAN, 2), bn);
  underglowMat.opacity = 0.75 + 0.25 * pulse;
  trailMat.uniforms.uOpacity.value = bn;
  for (const t of trails) t.scale.z = 0.01 + bn * (4 + sn * 9) * (0.9 + Math.random() * 0.2);

  // camera
  const shake = 0.025 * sn * sn + P.shake * 0.3;
  const baseX = S.mode === 'title' ? Math.sin(S.t * 0.35) * 3.5 : P.x * 0.55;
  camera.position.set(
    baseX + (Math.random() - 0.5) * shake,
    2.15 - 0.35 * sn + (Math.random() - 0.5) * shake + (S.mode === 'title' ? 0.4 : 0),
    (6.6 - 0.9 * sn) * (camera.aspect < 1 ? 0.8 : 1)
  );
  camera.lookAt(P.x * 0.75, 0.95, -14);
  const vfov = 60 + 36 * sn * sn + 10 * P.fovKick + 6 * bn;
  // smal/portret scherm: houd de horizontale kijkhoek gelijk zodat beide banen in beeld blijven
  const widen = Math.max(1, 1.35 / camera.aspect);
  camera.fov = Math.min(125, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(vfov) / 2) * widen)));
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);

  // speed lines
  const lineOpacity = ss(0.3, 0.85, sn) * 0.55 + bn * 0.35;
  lineMat.opacity = lineOpacity;
  const len = 2 + 38 * sn * sn + 20 * bn;
  const ldz = (total / 3.6) * WS * dt * 1.4;
  for (let i = 0; i < LINES; i++) {
    const l = lineData[i];
    l.z += ldz;
    if (l.z > 12) resetLine(l, rand(-170, -130));
    _p.set(l.x + P.x * 0.5, l.y, l.z); _s.set(1, 1, len);
    _m.compose(_p, _q, _s);
    lineMesh.setMatrixAt(i, _m);
  }
  lineMesh.instanceMatrix.needsUpdate = true;

  // wereld uniforms
  road.material.uniforms.uOffset.value = S.offset;
  ground.material.uniforms.uOffset.value = S.offset;
  ground.material.uniforms.uPulse.value = pulse;
  sky.material.uniforms.uTime.value = S.t;
  sun.material.uniforms.uTime.value = S.t;
  sunGlow.material.uniforms.uPulse.value = pulse;
  const approach = 1 + Math.min(P.dist, 2000) / 2000 * 0.7; // de horizon komt dichterbij
  sun.scale.setScalar(approach); sunGlow.scale.setScalar(approach);
  sun.position.y = SUN_Y + (approach - 1) * 120;
  sunGlow.position.y = sun.position.y;
  postMat.color.setScalar(0.8 + 0.5 * pulse);
  archMat.color.setScalar(0.85 + 0.45 * pulse);

  // post
  speedPass.uniforms.uStrength.value = 0.11 * sn * sn + 0.08 * bn + 0.06 * P.fovKick;
  speedPass.uniforms.uCA.value = 0.0012 + 0.004 * sn * sn + 0.004 * bn + P.shake * 0.01;
  speedPass.uniforms.uTime.value = S.t;
  bloom.strength = 0.55 + 0.25 * bn + 0.1 * pulse;

  composer.render();

  // audio
  const active = S.mode === 'race' || S.mode === 'countdown' || S.mode === 'finish';
  audio.updateEngine(P.rpm, P.throttle, sn, P.limiter, active);

  // HUD
  if (S.mode !== 'title' && S.mode !== 'loading') {
    el.speed.textContent = Math.round(total);
    el.speedFill.style.width = Math.min(100, (total / MAX_DISPLAY) * 100) + '%';
    el.boostFill.style.width = Math.min(100, (P.boost / BOOST_MAX) * 100) + '%';
    el.dist.innerHTML = `${Math.floor(P.dist)}<span>m</span>`;
    el.time.textContent = S.raceT.toFixed(2);
    el.boosts.textContent = P.boosts;
    el.holes.textContent = P.holes;
    drawTach(el.tach, P.rpm, P.gear, S.t, REDLINE);
    if (IS_TOUCH) shiftBtn.classList.toggle('hot', S.mode === 'race' && P.gear < 6 && P.rpm >= REDLINE - 350);
  }
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) el.msg.classList.remove('show'); }
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (S.mode !== 'loading') update(dt);
  render(dt);
}
requestAnimationFrame(frame);

// debug-haakje voor testen
window.__game = { S, P, startRace, shiftUp, shiftDown, steer };
