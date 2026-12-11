import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { EXTERIORS, INTERIORS, SOFAS } from './colours.js';

// Blender (x, y, z) -> three (x, z, -y). The pod front (door) faces +z.
const BG = 0xe8e7e3;
const DOOR_OPEN = 1.6;            // rad, outward swing about the right-hand hinge
const LED_MAX = 12;               // emissive intensity of the strips at 100 %
const AREA_MAX = 16;              // RectAreaLight intensity at 100 %
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// the pod only moves when the door swings, so the shadow map is redrawn only then
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 9, 22);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;

const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.02, 60);

// high, like office ceiling light: a low sun threw long diagonal frame shadows across
// the sofas and walls inside, which read as dark stripes
const sun = new THREE.DirectionalLight(0xffffff, 1.35);
sun.position.set(2.2, 8, 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.radius = 3;
Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 3, bottom: -1.5, near: 1, far: 16 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xffffff, 0xd9d6cf, 0.35);
scene.add(hemi);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(30, 64),
  new THREE.MeshStandardMaterial({ color: BG, roughness: 0.95 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// soft contact shadow under the pod (the sun shadow alone reads as floating)
let blobMesh;
{
  let blob;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grd.addColorStop(0, 'rgba(0,0,0,0.95)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.6)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  blob = new THREE.Mesh(
    new THREE.PlaneGeometry(3.3, 2.6),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.set(0, 0.002, -0.02);
  blob.renderOrder = 1;
  scene.add(blob);
  blobMesh = blob;
}

// ---------- day / night ----------
// Night is the same studio with the room lights down: a dim, cool overhead light, a dark
// floor, and the pod's own LEDs doing the work when the sensor says someone is inside.
// Everything here is a light or colour value, so the switch costs no extra GPU time.
const TIMES = {
  day:   { bg: new THREE.Color(BG),       floor: new THREE.Color(BG),       sun: 1.35, sunColor: new THREE.Color(0xffffff), hemi: 0.35, env: 0.85, blob: 1 },
  night: { bg: new THREE.Color(0x111318), floor: new THREE.Color(0x3b3e45), sun: 0.30, sunColor: new THREE.Color(0xa9bde6), hemi: 0.05, env: 0.10, blob: 0.75 },
};
// strength of the glass's painted-in sheen; dimmed at night, when the room around the pod
// is dark and there is little for the panes to reflect
const glassSheen = { value: 1 };
const _bg = new THREE.Color();
function applyTime(k) {
  const d = TIMES.day, n = TIMES.night;
  const mix = (a, b) => a + (b - a) * k;
  _bg.copy(d.bg).lerp(n.bg, k);
  scene.background.copy(_bg);
  scene.fog.color.copy(_bg);
  // the floor stays lighter than the sky at night so the pod's light can land on it;
  // fog still blends it into the background at the horizon
  ground.material.color.copy(d.floor).lerp(n.floor, k);
  sun.intensity = mix(d.sun, n.sun);
  sun.color.copy(d.sunColor).lerp(n.sunColor, k);
  hemi.intensity = mix(d.hemi, n.hemi);
  scene.environmentIntensity = mix(d.env, n.env);
  glassSheen.value = mix(1, 0.3);
  blobMesh.material.opacity = mix(d.blob, n.blob);
}

// ---------- interior lights (follow the two ceiling LED strips) ----------
RectAreaLightUniformsLib.init();
const areaLights = [-0.44, 0.44].map((x) => {
  const l = new THREE.RectAreaLight(0xfff3e2, 0, 0.06, 1.43);
  l.position.set(x, 2.2644, 0.0);   // pod lifted 38.4 mm onto the levelling castors
  l.lookAt(x, 0, 0.0);
  scene.add(l);
  return l;
});
const fill = new THREE.PointLight(0xfff1de, 0, 3.2, 1.6);
fill.position.set(0, 1.9, 0);
scene.add(fill);
// at night the lit pod should throw a warm pool onto the floor through the glass
const spill = new THREE.PointLight(0xffeedd, 0, 5, 2);
spill.position.set(0, 1.5, 0.35);
scene.add(spill);

// ---------- post ----------
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
// No screen-space AO: on an Intel Iris Xe laptop it cost ~35 ms a frame (15 fps with
// everything on), which made orbiting judder and read as flicker. The contact blob and
// the sun shadow carry the grounding instead.
// No bloom pass: the owner asked for the glow to go ("可以把反光那个拿掉吗"). It haloed the LED
// strips and, at night, smeared the lit table and felt into a haze. The strips still read
// as lights from their emissive colour alone.
composer.addPass(new OutputPass());
composer.setPixelRatio(Math.min(devicePixelRatio, 2));
composer.setSize(innerWidth, innerHeight);

// ---------- controls ----------
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.zoomToCursor = true;
controls.minDistance = 0.6;
controls.maxDistance = 9;
controls.maxPolarAngle = Math.PI * 0.51;

// two pods (2026-12-10, "整合一起可切换 pods 型号 L， XL"): same viewer, same parts and
// material names; XL is 500 mm deeper (6 people), so its inside views sit further apart.
const MODELS = {
  // S (2026-12-11): the single-person pod; its picker only offers the shell and the felt
  S:  { file: './spacenook-S.glb?v=s28',   name: 'Space S · 单人舱',  dims: '1080 × 990 × 2300 mm', groups: ['exterior', 'interior'] },
  // S+ (2026-12-11): the 学习舱 (study pod) DWG, 1250 wide, fitted out as S
  'S+': { file: './spacenook-SPlus.glb?v=sp5', name: 'Space S+ · 学习舱', dims: '1250 × 990 × 2300 mm', groups: ['exterior', 'interior'] },
  L:  { file: './spacenook-L.glb?v=c1',  name: 'Space L · 4 人舱',  dims: '2200 × 1532 × 2300 mm' },
  XL: { file: './spacenook-XL.glb?v=xl19', name: 'Space XL · 6 人舱', dims: '2200 × 2032 × 2300 mm' },
};
const VIEWS_XL = {
  hero:    { pos: [3.4, 2.0, 4.9],   target: [0, 1.05, 0],      inside: false },
  front:   { pos: [0, 1.25, 5.7],    target: [0, 1.15, 0],      inside: false },
  inside:  { pos: [0.0, 1.35, 0.86], target: [0, 1.0, -0.98],   inside: true },
  ceiling: { pos: [0.0, 1.15, 0.85], target: [0.0, 2.18, -0.15], inside: true },
  rear:    { pos: [1.6, 0.75, -3.6], target: [0.2, 0.45, -1.05], inside: false },
};
const VIEWS_S = {
  hero:    { pos: [2.6, 2.0, 4.2],   target: [0, 1.1, 0],       inside: false },
  front:   { pos: [0, 1.25, 4.9],    target: [0, 1.15, 0],      inside: false },
  inside:  { pos: [0.25, 1.45, 0.42], target: [-0.3, 1.05, -0.3], inside: true },
  ceiling: { pos: [0.0, 1.15, 0.3],  target: [0.0, 2.2, -0.05], inside: true },
  rear:    { pos: [1.2, 0.8, -2.6],  target: [0.1, 0.6, -0.5],  inside: false },
};
// S+ is 170 mm wider than S and its door handle sits further right: the inside view stands right of it
const VIEWS_SP = {
  hero:    { pos: [2.8, 2.0, 4.4],   target: [0, 1.1, 0],       inside: false },
  front:   { pos: [0, 1.25, 5.1],    target: [0, 1.15, 0],      inside: false },
  inside:  { pos: [0.40, 1.45, 0.36], target: [-0.35, 1.05, -0.25], inside: true },
  ceiling: { pos: [0.05, 1.15, 0.3], target: [0.0, 2.2, -0.05], inside: true },
  rear:    { pos: [1.3, 0.8, -2.7],  target: [0.1, 0.6, -0.5],  inside: false },
};
const VIEWS = {
  hero:    { pos: [3.1, 1.9, 4.3],   target: [0, 1.05, 0],      inside: false },
  front:   { pos: [0, 1.25, 5.2],    target: [0, 1.15, 0],      inside: false },
  inside:  { pos: [0.0, 1.35, 0.62], target: [0, 1.0, -0.73],   inside: true },
  ceiling: { pos: [0.0, 1.15, 0.6],  target: [0.0, 2.23, -0.12], inside: true },
  rear:    { pos: [1.5, 0.75, -3.1], target: [0.2, 0.45, -0.8], inside: false },
};

// ---------- state ----------
const state = {
  door: 0, doorTarget: 0,
  light: 0, lightTarget: 0,
  level: 0.8,
  night: 0,
  nightTarget: 0,
  occupied: false,
  pirPulse: 0,
};
let doorPivot = null;
// slide-arm door closer (web_finish.py): the arm hangs from the door, its far end runs in a
// rail fixed on the door head; each frame the arm is turned so it reaches the rail
let closer = null;
const _cv = { b: new THREE.Vector3(), a0: new THREE.Vector3(), s: new THREE.Vector3() };
function updateCloser() {
  const c = closer;
  if (!c || !doorPivot) return;
  doorPivot.updateMatrixWorld(true);
  const B = c.arm.getWorldPosition(_cv.b);
  const d = _cv.s.copy(c.a1).sub(c.a0); d.y = 0;
  const len = d.length(); d.divideScalar(len);
  const wx = B.x - c.a0.x, wz = B.z - c.a0.z;
  const dw = d.x * wx + d.z * wz;
  const disc = dw * dw - (wx * wx + wz * wz) + c.L * c.L;
  const t = Math.min(len, Math.max(0, dw + Math.sqrt(Math.max(0, disc))));
  const S = _cv.a0.set(c.a0.x + d.x * t, c.a0.y, c.a0.z + d.z * t);
  c.slider.position.copy(c.slider.parent.worldToLocal(S.clone()));
  const v = doorPivot.worldToLocal(S.clone()).sub(c.arm.position);
  c.arm.rotation.set(0, Math.atan2(v.z, -v.x), 0);
}
const HANDLES = [
  { name: '木纹门把', code: '橡木纹', hex: '#b9895a', img: './tex/oak_c.png', look: 'oak' },
  { name: '黑色塑料门把', code: '哑光 ABS', hex: '#1b1b1d', look: 'black' },
];
// roof indicator's lit window (owner's photos, 2026-12-11): through the translucent shell the
// light reads as a soft pill, near white in the middle with a green halo; drawn once on a canvas
// and laid over the bar's front face
let lampGlowMat = null;
function lampGlow() {
  if (lampGlowMat) return lampGlowMat;
  const W = 1024, H = 176, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const pill = (w, h, blur, fill) => {
    g.filter = `blur(${blur}px)`; g.fillStyle = fill; g.beginPath();
    g.roundRect(W / 2 - w / 2, H / 2 - h / 2, w, h, h / 2); g.fill();
  };
  pill(600, 140, 22, 'rgba(30, 220, 110, 0.75)');
  pill(500, 100, 10, 'rgba(90, 255, 160, 1)');
  pill(420, 70, 7, 'rgba(240, 255, 248, 1)');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  lampGlowMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2 });
  lampGlowMat.name = 'SN_Lamp_Glow';
  return lampGlowMat;
}
const groups = {
  exterior: { list: EXTERIORS, match: (n) => n.startsWith('SN_Exterior_White'), mats: [], pick: 1, target: null },
  interior: { list: INTERIORS, match: (n) => n.startsWith('SN_Felt_Harbour'), mats: [], pick: 0, target: null },
  sofa:     { list: SOFAS,     match: (n) => n.startsWith('SN_Sofa_Fabric') && n !== 'SN_Sofa_Fabric_LuxAccent', mats: [], pick: -1, target: null },
  // door handle (2026-12-07): oak bar from the DWG, or the black plastic pull from
  // spacenook-L-ref.blend (Handle_Plastic_* in the GLB); the picker shows one set, hides the other
  handle:   { list: HANDLES,   match: () => false, mats: [], pick: 0, target: null, kind: 'handle' },
  // luxury sofa: each of the four wall strips takes its own colour ("4个都能单独切换颜色"),
  // picked from the 沙发 tab. Strip 1 (behind the sofa top) starts coral, as in his photo;
  // strips 2-4 start in the sofa fabric. Each strip gets its own material (SN_LuxPanel_i) on load.
  p0:       { list: SOFAS,     match: (n) => n === 'SN_LuxPanel_0', mats: [], pick: 21, target: null },
  p1:       { list: SOFAS,     match: (n) => n === 'SN_LuxPanel_1', mats: [], pick: -1, target: null },
  p2:       { list: SOFAS,     match: (n) => n === 'SN_LuxPanel_2', mats: [], pick: -1, target: null },
  p3:       { list: SOFAS,     match: (n) => n === 'SN_LuxPanel_3', mats: [], pick: -1, target: null },
};
// sofa package (2026-12-07): basic = plain-weave sofa on the felt wall; luxury = boucle sofa
// plus the horizontal upholstered strips above it (Lux_Panel_* in the GLB). The strips are a
// sofa add-on ("它是加装的，它算是沙发，和沙发一体的"), so they take the sofa colour and the
// switch lives on the 沙发 tab. Felt walls and ceiling stay with the 内墙板 picker.
const TIERS = [
  { name: '基础款', sub: '平纹沙发' },
  { name: '豪华款', sub: '圈圈绒沙发 + 软包靠墙 + 木脚' },
];
const TIER_GROUPS = new Set(['sofa']);
const luxPanels = [];   // Lux_Panel_* wall strips and Lux_Sofa* cushions: luxury only
// luxury sofa (his sketch): puffier cushions with no gap to the wall, and oak legs
const sofaBasic = [];   // White_Sofa{L,R}_{Seat,Back}: hidden for luxury
const sofaLegs = [];    // White_Sofa*_{Leg,Apron}*: the basic splayed metal legs + frame; luxury has its own oak legs (Lux_Sofa*_Leg_*)
let tier = 0;
// metres per boucle repeat; the UVs are already in units of each look's own tile
const BOUCLE = {
  sofa:     { tile: 0.12, normal: 1.9, roughness: 1, sheen: 0.9, sheenRoughness: 0.7 },
};
const boucleTex = {};
function boucleFor(key, uvTile) {
  if (boucleTex[key]) return boucleTex[key];
  const rep = uvTile / BOUCLE[key].tile;
  const t = {};
  for (const k of ['map', 'normalMap']) {
    t[k] = T.boucle[k].clone();
    t[k].repeat.set(rep, rep);
    t[k].needsUpdate = true;
  }
  return (boucleTex[key] = t);
}
function applyTier(t) {
  wake();
  tier = t;
  luxPanels.forEach((o) => { o.visible = t === 1; });
  sofaBasic.forEach((o) => { o.visible = t !== 1; });
  sofaLegs.forEach((o) => { o.visible = t !== 1; });
  renderer.shadowMap.needsUpdate = true;
  for (const key of Object.keys(BOUCLE)) {
    for (const m of groups[key].mats) {
      if (m.name.startsWith('SN_Sofa_Fabric_Lux')) continue;   // the strips are always boucle
      if (!m.userData.basic) m.userData.basic = {
        map: m.map, normalMap: m.normalMap, normalScale: m.normalScale.clone(),
        roughness: m.roughness, sheen: m.sheen, sheenRoughness: m.sheenRoughness,
      };
      const b = m.userData.basic;
      if (t === 1) {
        const L = BOUCLE[key], tx = boucleFor(key, m.userData.tile || 0.3);
        Object.assign(m, { map: tx.map, normalMap: tx.normalMap, roughness: L.roughness, sheen: L.sheen, sheenRoughness: L.sheenRoughness });
        m.normalScale.set(L.normal, L.normal);
      } else {
        Object.assign(m, { map: b.map, normalMap: b.normalMap, roughness: b.roughness, sheen: b.sheen, sheenRoughness: b.sheenRoughness });
        m.normalScale.copy(b.normalScale);
      }
      m.needsUpdate = true;
    }
  }
}
const handleMeshes = [];
const handleLooks = { oak: null, black: null };
const plasticHandle = [];   // the ref plastic pull + its gaskets, set screws and bolts
let ledMats = [];   // per pod, set by showPod
let pirMat = null;
let camTween = null;

// ---------- load ----------
const loaderEl = document.getElementById('loader');
const barEl = loaderEl.querySelector('.bar i');
const manager = new THREE.LoadingManager();
manager.onProgress = (_, done, total) => { barEl.style.width = `${(done / total) * 100}%`; };
const draco = new DRACOLoader(manager).setDecoderPath('./draco/');
const gltfLoader = new GLTFLoader(manager).setDRACOLoader(draco);

// ---------- surface textures ----------
// The DWG meshes carry no usable UVs, so textured parts get box-projected UVs in metres
// (see boxUV). All maps are tileable, made by gen_textures.py. The grey detail maps
// (felt, weave, carpet) load as linear so they modulate the picked colour without darkening it.
const texLoader = new THREE.TextureLoader(manager);
const maxAniso = renderer.capabilities.getMaxAnisotropy();
function tex(name, srgb = false) {
  const t = texLoader.load(`./tex/${name.includes('.') ? name : name + '.png'}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const T = {
  felt:   { map: tex('felt_c'), normalMap: tex('felt_n') },
  // sofa: fine plain weave with heathered (melange) yarn, modelled on his photo of the real
  // sofa (sofa_weave.py); grey, so the sofa picker still sets the colour
  weave:  { map: tex('sofa_c'), normalMap: tex('sofa_n') },
  // from his photo of the real pod carpet (photo_tex.py): keeps the photo's own colour
  carpet: { map: tex('carpet_photo_c.jpg', true), normalMap: tex('carpet_photo_n') },
  oak:    { map: tex('oak_c', true), normalMap: tex('oak_n') },
  peel:   { normalMap: tex('peel_n') },
  // luxury package fabric: boucle loop yarn, from his photo of the luxury pod (boucle_tex.py);
  // one tile is 12 cm, grey, so the picked colour still sets the hue
  boucle: { map: tex('boucle_c.png?v=2'), normalMap: tex('boucle_n.png?v=2') },
};
const WHITE = new THREE.Color(1, 1, 1);

// name prefix -> physical look. tile = metres per texture repeat.
const LOOKS = [
  // luxury sofa wall strips: boucle upholstery, coloured by the 沙发 picker with the sofa
  { test: (n) => n.startsWith('SN_Sofa_Fabric_Lux'), tile: 0.10, make: (c) => ({
      color: c, ...T.boucle, normalScale: new THREE.Vector2(1.15, 1.15), roughness: 1, metalness: 0,
      sheen: 0.85, sheenRoughness: 0.8, sheenColor: new THREE.Color(), envMapIntensity: 0.55 }) },
  { test: (n) => n.startsWith('SN_Felt_Harbour'), tile: 0.30, make: (c) => ({
      color: c, ...T.felt, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 1, metalness: 0,
      sheen: 0.7, sheenRoughness: 0.9, sheenColor: new THREE.Color(), envMapIntensity: 0.55 }) },
  // smooth light-grey upholstery (his choice), not boucle
  { test: (n) => n.startsWith('SN_Sofa_Fabric'), tile: 0.12, make: (c) => ({
      color: c, ...T.weave, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.88, metalness: 0,
      sheen: 0.6, sheenRoughness: 0.55, sheenColor: new THREE.Color(), envMapIntensity: 0.55 }) },
  // loop-pile carpet; one photo tile is ~22 cm across. Colour comes from the photo, darkened
  // to match it under the pod lights, with half of the phone's warm cast taken out.
  { test: (n) => n === 'SN_Carpet', tile: 0.22, make: () => ({
      color: new THREE.Color(0.68, 0.69, 0.73), ...T.carpet, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 1, metalness: 0,
      sheen: 0.3, sheenRoughness: 0.9, sheenColor: new THREE.Color(0x8a8a84), envMapIntensity: 0.4 }) },
  { test: (n) => n === 'SN_Handle_Oak', tile: 0.30, make: () => ({
      color: WHITE.clone(), ...T.oak, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.58, metalness: 0,
      specularIntensity: 0.6, envMapIntensity: 0.8 }) },
  // shell: smooth satin paint, no orange-peel grain (owner: the new pod's shell has no texture,
  // "是纹理，改光滑", 2026-12-07)
  { test: (n) => n.startsWith('SN_Exterior_White'), make: (c) => ({
      color: c, normalMap: null, roughness: 0.46, metalness: 0,
      specularIntensity: 0.55, envMapIntensity: 0.85 }) },
  { test: (n) => n === 'SN_Trim_Black', tile: 0.20, make: (c) => ({
      color: c, ...T.peel, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.5, metalness: 0,
      specularIntensity: 0.5, envMapIntensity: 0.8 }) },
  // wall cavity build-up, from his photo of a cut wall panel (2026-12-07): white acoustic
  // wool against the felt, brown egg-crate foam against the shell. Neither is colour-picked.
  { test: (n) => n === 'SN_Acoustic_Wool', tile: 0.10, make: () => ({
      color: new THREE.Color(0xe9e8e3), ...T.felt, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 1, metalness: 0,
      sheen: 0.8, sheenRoughness: 0.8, sheenColor: new THREE.Color(0xffffff), envMapIntensity: 0.5 }) },
  { test: (n) => n === 'SN_Acoustic_Foam', tile: 0.04, make: () => ({
      color: new THREE.Color(0x7a6a45), map: T.felt.map, normalMap: T.felt.normalMap, normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.95, metalness: 0, sheen: 0.4, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xb8a878), envMapIntensity: 0.4 }) },
  // 75x32 levelling castor from his photo (2026-12-07): gloss black powder coat, black PU tread
  // on a grey nylon core, translucent swivel dust ring, zinc-plated stud and foot cap
  { test: (n) => n === 'SN_Castor_Black', make: () => ({ color: new THREE.Color(0x0b0b0c), roughness: 0.28, metalness: 0.1,
      clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 1.0 }) },
  { test: (n) => n === 'SN_Castor_PU', make: () => ({ color: new THREE.Color(0x101011), roughness: 0.42, metalness: 0,
      specularIntensity: 0.6, envMapIntensity: 0.9 }) },
  { test: (n) => n === 'SN_Castor_Core', make: () => ({ color: new THREE.Color(0x9da3ab), roughness: 0.45, metalness: 0, envMapIntensity: 0.9 }) },
  { test: (n) => n === 'SN_Castor_Ring', make: () => ({ color: new THREE.Color(0xeef2f4), roughness: 0.2, metalness: 0,
      transparent: true, opacity: 0.82, envMapIntensity: 1.0 }) },
  { test: (n) => n === 'SN_Chrome_Zinc', make: () => ({ color: new THREE.Color(0xc9ced4), roughness: 0.26, metalness: 1, envMapIntensity: 1.2 }) },
  { test: (n) => n.startsWith('SN_Chrome'), make: (c) => ({ color: c, roughness: 0.12, metalness: 1, envMapIntensity: 1.2 }) },
  // roof indicator (owner's photos, 2026-12-11): white translucent plastic bar, the faintest green
  // from its own light; sensor hole and cable dark (the lit window: lampGlow below)
  { test: (n) => n === 'SN_Lamp_Housing', make: () => ({ color: new THREE.Color(0xf1efe8), roughness: 0.5, metalness: 0,
      emissive: new THREE.Color(0x3ccf7a), emissiveIntensity: 0.04, envMapIntensity: 0.6 }) },
  { test: (n) => n === 'SN_Lamp_Hole' || n === 'SN_Lamp_Cable', make: () => ({ color: new THREE.Color(0x111111), roughness: 0.55, metalness: 0 }) },
  // bar stool (owner, 2026-12-11): tube frame, seat pan and a ring at the column foot in white
  // topcoat; column and base in silver mirror-finish steel
  { test: (n) => n === 'SN_Stool_Paint', make: () => ({ color: new THREE.Color(0xeeeeeb), roughness: 0.3, metalness: 0,
      clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.9 }) },
  { test: (n) => n === 'SN_Stool_Steel', make: () => ({ color: new THREE.Color(0xe2e5e8), roughness: 0.06, metalness: 1,
      envMapIntensity: 1.4 }) },
  { test: (n) => n === 'SN_Table_White', make: (c) => ({ color: c, roughness: 0.32, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.4 }) },
  { test: (n) => n === 'SN_Table_Metal_White', make: (c) => ({ color: c, roughness: 0.4, metalness: 0.0, specularIntensity: 0.6 }) },
  { test: (n) => n === 'SN_Rubber' || n.startsWith('SN_Plug_Rubber'), make: (c) => ({ color: c, roughness: 0.85, metalness: 0, specularIntensity: 0.35 }) },
];

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
function boxUV(mesh, tile) {
  // projection axis is chosen per triangle from its own face normal. Choosing it per vertex
  // (from smoothed normals) made shared corner vertices pick a side axis, which stretched
  // the texture into long streaks across flat panels such as the ceiling.
  const src = mesh.geometry;
  const g = src.index ? src.toNonIndexed() : src.clone();   // gltf can share one geometry between meshes
  const pos = g.attributes.position;
  mesh.updateWorldMatrix(true, false);
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(pos, i + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(pos, i + 2).applyMatrix4(mesh.matrixWorld);
    _n.subVectors(c, b).cross(_p.subVectors(a, b));
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    const axis = ax >= ay && ax >= az ? 0 : az >= ay ? 2 : 1;
    for (const [k, v] of [[i, a], [i + 1, b], [i + 2, c]]) {
      const u = axis === 0 ? v.z : v.x;
      const w = axis === 1 ? v.z : v.y;
      uv[k * 2] = u / tile;
      uv[k * 2 + 1] = w / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  mesh.geometry = g;
}

// The DWG floor is one slab, so the carpet also covered its underside and showed when the
// camera went below the pod. Downward faces become the black base panel instead.
const baseBlack = new THREE.MeshStandardMaterial({ name: 'SN_Base_Underside', color: 0x161616, roughness: 0.7, metalness: 0 });
function splitUnderside(mesh, under) {
  const g = mesh.geometry;                       // non-indexed after boxUV
  const n = g.attributes.position.count / 3;
  const down = [], up = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < n; t++) {
    a.fromBufferAttribute(g.attributes.position, t * 3).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(g.attributes.position, t * 3 + 1).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(g.attributes.position, t * 3 + 2).applyMatrix4(mesh.matrixWorld);
    _n.subVectors(c, b).cross(_p.subVectors(a, b)).normalize();
    (_n.y < -0.7 ? down : up).push(t);
  }
  if (!down.length) return;
  const order = up.concat(down);
  for (const key of Object.keys(g.attributes)) {
    const src = g.attributes[key], k = src.itemSize;
    const out = new src.array.constructor(src.array.length);
    order.forEach((t, i) => out.set(src.array.subarray(t * 3 * k, t * 3 * k + 3 * k), i * 3 * k));
    g.setAttribute(key, new THREE.BufferAttribute(out, k, src.normalized));
  }
  g.clearGroups();
  g.addGroup(0, up.length * 3, 0);
  g.addGroup(up.length * 3, down.length * 3, 1);
  mesh.material = [mesh.material, under];
}

const upgraded = new Map();   // gltf material -> physical replacement
function upgrade(m) {
  if (upgraded.has(m)) return upgraded.get(m);
  const look = LOOKS.find((l) => l.test(m.name));
  let out = m;
  if (look) {
    out = new THREE.MeshPhysicalMaterial(look.make(m.color.clone()));
    out.name = m.name;
    out.userData.tile = look.tile;
  }
  upgraded.set(m, out);
  return out;
}

const LISTS = { luxPanels, sofaBasic, sofaLegs, handleMeshes, plasticHandle };
const pods = {};
let podKey = null;
let podObj = null;
let firstPod = true;
function buildPod(gltf) {
  const pod = gltf.scene;
  Object.values(LISTS).forEach((a) => { a.length = 0; });
  Object.values(groups).forEach((g) => { g.mats = []; });
  ledMats = []; pirMat = null; doorPivot = null;
  const panelMats = [];
  // glass: reflections are added at full strength (not faded by opacity, which is what
  // made plain alpha glass look like thin plastic); the body only tints what is behind
  // it a little. Transmission was tried and blurs the interior, so it is not used.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0c1412, metalness: 0, roughness: 0.02, ior: 1.52,
    specularIntensity: 1, envMapIntensity: 1.6,
    transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  // the glass reflects only the environment. Lit directly, its near-mirror surface threw
  // sharp copies of the ceiling LED strips and the interior lamps; and at grazing angles it
  // mirrored the studio environment's light panels at full HDR strength, which read as
  // bright blobs behind the panes. Direct light is dropped and the added reflection is
  // capped, so a reflection stays a soft sheen.
  // The capped environment alone left the panes almost invisible ("加一点反光"), because the
  // studio environment is nearly uniform. So a soft sheen is painted on top: stronger at
  // glancing angles (Fresnel), a little brighter where the pane reflects upward, and one
  // broad diagonal streak that slides across the glass as the view turns. The total is
  // capped so the interior always stays readable through the glass.
  glass.onBeforeCompile = (s) => {
    s.uniforms.uSheen = glassSheen;
    s.vertexShader = 'varying vec3 vSnW;\nvarying vec3 vSnN;\n' + s.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvSnW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSnN = normalize(mat3(modelMatrix) * objectNormal);');
    s.fragmentShader = 'uniform float uSheen;\nvarying vec3 vSnW;\nvarying vec3 vSnN;\n' + s.fragmentShader
      .replace('#include <lights_physical_pars_fragment>',
        '#include <lights_physical_pars_fragment>\n#undef RE_Direct\n#undef RE_Direct_RectArea')
      .replace('#include <opaque_fragment>', `outgoingLight = min(outgoingLight, vec3(0.26));
vec3 snV = normalize(vSnW - cameraPosition);
vec3 snN = normalize(vSnN); if (dot(snN, snV) > 0.0) snN = -snN;
float snF = pow(1.0 - abs(dot(snN, snV)), 3.0);
vec3 snR = reflect(snV, snN);
float snSky = smoothstep(-0.1, 0.7, snR.y);
float snBand = smoothstep(0.75, 1.0, sin(atan(snR.x, snR.z) * 2.0 + snR.y * 1.5 + 0.6));
outgoingLight += vec3(uSheen * min(0.03 + 0.15 * snF + 0.05 * snSky + 0.08 * snBand, 0.2));
#include <opaque_fragment>`);
  };
  glass.customProgramCacheKey = () => 'sn-glass-env-sheen';
  const seen = new Set();
  const meshes = [];
  pod.traverse((o) => { if (o.isMesh) meshes.push(o); });
  pod.traverse((o) => { if (o.name === 'Door_Pivot') doorPivot = o; });
  pod.updateMatrixWorld(true);
  const cn = {};
  pod.traverse((o) => { if (/^Closer_(Arm|Slider|RailA|RailB)$/.test(o.name)) cn[o.name] = o; });
  let podCloser = null;
  if (cn.Closer_Arm && cn.Closer_Slider && cn.Closer_RailA && cn.Closer_RailB) {
    const a0 = cn.Closer_RailA.getWorldPosition(new THREE.Vector3());
    const a1 = cn.Closer_RailB.getWorldPosition(new THREE.Vector3());
    const b = cn.Closer_Arm.getWorldPosition(new THREE.Vector3());
    const s = cn.Closer_Slider.getWorldPosition(new THREE.Vector3());
    podCloser = { arm: cn.Closer_Arm, slider: cn.Closer_Slider, a0, a1, L: Math.hypot(s.x - b.x, s.z - b.z) };
  }
  for (const o of meshes) {
    const mats0 = Array.isArray(o.material) ? o.material : [o.material];
    const isGlass = mats0.some((m) => m.name.startsWith('SN_Glass') && !m.name.includes('Print'));
    if (isGlass) {
      o.material = glass;
      o.renderOrder = 2;
      o.castShadow = false;
      o.receiveShadow = false;
      continue;
    }
    // the ceiling (White_Ceiling) keeps the wall felt from the DWG: in the real pod the wall
    // panels and the ceiling are one felt, and the interior colour picker changes both
    let mats = mats0.map(upgrade);
    const pm = /^Lux_Panel_[LR]_(\d)/.exec(o.name) || /^Lux_Panel_[LR]_(\d)/.exec(o.parent?.name || '');
    if (pm) {
      const i = +pm[1];
      if (!panelMats[i]) { panelMats[i] = mats[0].clone(); panelMats[i].name = 'SN_LuxPanel_' + i; }
      mats = [panelMats[i]];
    }
    o.material = Array.isArray(o.material) ? mats : mats[0];
    const tile = mats.find((m) => m.userData.tile)?.userData.tile;
    if (tile) boxUV(o, tile);
    if (!Array.isArray(o.material) && o.material.name === 'SN_Carpet') splitUnderside(o, baseBlack);
    // the oak handle set is 木门把手2/*X140..X155: the two oak bars plus their chrome
    // standoffs and bolts; all of it hides when the plastic pull is picked
    if (o.name.startsWith('木门把手')) handleMeshes.push(o);
    if (/^Lux_(Panel|Sofa)/.test(o.name) || /^Lux_(Panel|Sofa)/.test(o.parent?.name || '')) { luxPanels.push(o); o.visible = tier === 1; }
    if (/^White_Sofa[LR]_(Seat|Back)$/.test(o.name)) sofaBasic.push(o);
    if (/^White_Sofa[LR]_(Leg|Apron)/.test(o.name)) sofaLegs.push(o);
    if (!Array.isArray(o.material) && o.material.name === 'SN_Handle_Oak') handleLooks.oak = o.material;
    if (!Array.isArray(o.material) && o.material.name === 'SN_Handle_Plastic_Black') {
      handleLooks.black ||= makeHandleBlack();
      o.material = handleLooks.black;
    }
    if (/^Handle_Plastic/.test(o.name) || /^Handle_Plastic/.test(o.parent?.name || '')) {
      plasticHandle.push(o);
      o.visible = false;
    }
    if (!Array.isArray(o.material) && o.material.name === 'SN_Lamp_Glow') { o.material = lampGlow(); o.castShadow = false; continue; }
    o.castShadow = true;
    o.receiveShadow = true;
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      if (m.name === 'SN_LED') ledMats.push(m);
      for (const g of Object.values(groups)) if (g.match(m.name)) g.mats.push(m);
      if (m.name.startsWith('SN_Indicator')) m.emissiveIntensity = 5;
      if (m.name.startsWith('SN_Screen')) m.emissiveIntensity = Math.min(m.emissiveIntensity, 1.5);
      if (m.name === 'SN_Plug_LED_Red') m.emissiveIntensity = 3;
    }
  }
  // the ceiling sensor dome gets its own material so it can glow on its own
  const dome = pod.getObjectByName('White_Ceiling_PIR_Dome');
  if (dome) {
    dome.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        o.material.emissive = new THREE.Color(0xff5a3c);
        o.material.emissiveIntensity = 0;
        pirMat = o.material;
      }
    });
  }
  ledMats.forEach((m) => { m.emissive = new THREE.Color(0xfff4e4); m.emissiveIntensity = 0; m.toneMapped = true; });
  if (!doorPivot) console.warn('Door_Pivot not found');
  // the interior area lights follow this pod's two ceiling LED strips
  pod.updateMatrixWorld(true);
  const leds = [];
  pod.traverse((o) => {
    if (!/^White_LEDStrip/.test(o.name)) return;
    const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3());
    leds.push({ x: c.x, y: b.min.y - 0.003, z: c.z, len: b.max.z - b.min.z });
  });
  leds.sort((a, b) => a.x - b.x);
  const size = new THREE.Box3().setFromObject(pod).getSize(new THREE.Vector3());
  return {
    pod, leds, depth: size.z, ledMats, pirMat, doorPivot, closer: podCloser,
    lists: Object.fromEntries(Object.entries(LISTS).map(([k, a]) => [k, [...a]])),
    mats: Object.fromEntries(Object.entries(groups).map(([k, g]) => [k, g.mats])),
  };
}

function showPod(key) {
  const r = pods[key];
  if (podObj) scene.remove(podObj);
  for (const [k, a] of Object.entries(LISTS)) { a.length = 0; a.push(...r.lists[k]); }
  for (const [k, g] of Object.entries(groups)) g.mats = r.mats[k];
  ({ ledMats, pirMat, doorPivot, closer } = r);
  if (doorPivot) doorPivot.rotation.y = state.door * DOOR_OPEN;
  updateCloser();
  podObj = r.pod; podKey = key;
  scene.add(podObj);
  r.leds.forEach((s, i) => {
    const l = areaLights[i];
    if (!l) return;
    l.position.set(s.x, s.y, s.z);
    l.height = s.len;
    l.lookAt(s.x, 0, s.z);
  });
  blobMesh.scale.y = r.depth / 1.6;
  for (const [k, g] of Object.entries(groups)) if (g.pick >= 0) applyColour(k, g.pick, true);
  applyTier(tier);
  renderSwatches();
  setView(firstPod ? 'hero' : currentView, firstPod);
  if (firstPod) pickPixelRatio();
  firstPod = false;
  renderer.shadowMap.needsUpdate = true;
  wake();
  loaderEl.classList.add('done');
}

const modelBtns = [...document.querySelectorAll('.models button')];
const modelNameEl = document.querySelector('.brand .model');
const dimsEl = document.querySelector('.brand .dims');
function setModel(key) {
  const M = MODELS[key];
  modelBtns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.model === key));
  modelNameEl.textContent = M.name;
  dimsEl.textContent = M.dims;
  document.title = `spacenook · ${M.name}`;
  history.replaceState(null, '', key === 'L' ? location.pathname : '#' + key);
  // tabs this pod offers (S: shell and felt only); the active one falls back to the shell
  const allowed = M.groups || ['exterior', 'interior', 'sofa', 'handle'];
  tabs.forEach((t, i) => { t.hidden = !allowed.includes(t.dataset.group); if (chipEls[i]) chipEls[i].hidden = t.hidden; });
  if (!allowed.includes(activeGroup)) tabs.find((t) => t.dataset.group === 'exterior').click();
  if (pods[key]) { showPod(key); return; }
  loaderEl.classList.remove('done');
  barEl.style.width = '0%';
  gltfLoader.load(M.file, (gltf) => {
    pods[key] = buildPod(gltf);
    if (modelBtns.find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.model === key) showPod(key);
  }, undefined, (err) => {
    loaderEl.querySelector('span').textContent = '模型载入失败：' + (err?.message || err);
  });
}
modelBtns.forEach((b) => b.addEventListener('click', () => setModel(b.dataset.model)));

// ---------- UI ----------
const doorBtn = document.getElementById('door');
const sensorBtn = document.getElementById('sensor');
const timeBtn = document.getElementById('time');
const levelIn = document.getElementById('level');
const levelOut = document.getElementById('levelOut');
const viewBtns = [...document.querySelectorAll('.views button')];

function toggleDoor() {
  wake();
  state.doorTarget = state.doorTarget ? 0 : 1;
  const open = !!state.doorTarget;
  doorBtn.setAttribute('aria-pressed', open);
  doorBtn.querySelector('.lbl').textContent = open ? '关门' : '开门';
}

function setOccupied(on) {
  wake();
  state.occupied = on;
  if (on) state.pirPulse = 1;
  state.lightTarget = on ? state.level : 0;
  sensorBtn.setAttribute('aria-pressed', on);
  sensorBtn.querySelector('.lbl').textContent = on ? '感应 · 有人' : '感应 · 无人';
}

doorBtn.addEventListener('click', toggleDoor);
sensorBtn.addEventListener('click', () => setOccupied(!state.occupied));
function setNight(on) {
  wake();
  state.nightTarget = on ? 1 : 0;
  document.body.dataset.time = on ? 'night' : 'day';
  timeBtn.setAttribute('aria-pressed', on);
  timeBtn.querySelector('.lbl').textContent = on ? '夜晚' : '白天';
}
timeBtn.addEventListener('click', () => setNight(state.nightTarget === 0));
levelIn.addEventListener('input', () => {
  state.level = levelIn.value / 100;
  levelOut.textContent = `${levelIn.value}%`;
  if (!state.occupied && state.level > 0) setOccupied(true);
  state.lightTarget = state.occupied ? state.level : 0;
});
viewBtns.forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'd' || e.key === 'D') toggleDoor();
  if (e.key === 'l' || e.key === 'L') setOccupied(!state.occupied);
  if (e.key === 'n' || e.key === 'N') setNight(state.nightTarget === 0);
});

// click the door in the scene to open / close it
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downAt = null;
canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || !doorPivot) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 5) return;                       // that was a drag, not a click
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(scene, true).find((h) => h.object.visible && h.object !== ground);
  if (!hit) return;
  for (let o = hit.object; o; o = o.parent) if (o === doorPivot) { toggleDoor(); return; }
});
canvas.addEventListener('pointermove', (e) => {
  if (!doorPivot || e.buttons) return;
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObject(doorPivot, true)[0];
  canvas.style.cursor = hit ? 'pointer' : '';
});

// ---------- colours ----------
const swatchesEl = document.getElementById('swatches');
const moreBtn = document.getElementById('more');
const srcEl = document.querySelector('.palette .src');
const pickName = document.getElementById('pickName');
const pickCode = document.getElementById('pickCode');
const tabs = [...document.querySelectorAll('.tabs button')];
const narrow = matchMedia('(max-width: 760px)');
let activeGroup = 'exterior';
let showAll = false;

function makeHandleBlack() {
  // moulded matte black plastic with a faint grain, like an ABS pull handle
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x161618), ...T.peel, normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.5, metalness: 0, specularIntensity: 0.4, clearcoat: 0.12, clearcoatRoughness: 0.6, envMapIntensity: 0.45,
  });
  m.name = 'SN_Handle_Black';
  return m;
}

function applyColour(key, index, instant = false) {
  wake();
  const g = groups[key];
  if (g.kind === 'handle') {
    g.pick = index;
    const black = g.list[index].look === 'black';
    handleMeshes.forEach((o) => { o.visible = !black; });
    plasticHandle.forEach((o) => { o.visible = black; });
    renderer.shadowMap.needsUpdate = true;
    return;
  }
  g.pick = index;
  g.target = new THREE.Color(g.list[index].hex);
  if (instant || reduceMotion) g.mats.forEach((m) => {
    m.color.copy(g.target);
    if (m.sheenColor) m.sheenColor.copy(m.color).lerp(WHITE, 0.35).multiplyScalar(0.55);
  });
}

const tierEl = document.getElementById('tier');
// which part of the luxury sofa the swatches colour: the sofa, or one of the four wall strips
// (墙板 1 is the lowest, behind the sofa top)
const PARTS = [{ key: 'sofa', name: '沙发' }, { key: 'p0', name: '墙板 1' }, { key: 'p1', name: '墙板 2' },
  { key: 'p2', name: '墙板 3' }, { key: 'p3', name: '墙板 4' }];
let sofaPart = 'sofa';
const partEl = document.getElementById('part');
partEl.replaceChildren(...PARTS.map((pt) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.textContent = pt.name;
  b.addEventListener('click', () => { sofaPart = pt.key; showAll = false; renderSwatches(); });
  return b;
}));
const swatchKey = () => (activeGroup === 'sofa' && tier === 1 ? sofaPart : activeGroup);
tierEl.replaceChildren(...TIERS.map((t, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.innerHTML = `<b>${t.name}</b><span>${t.sub}</span>`;
  b.addEventListener('click', () => { applyTier(i); renderSwatches(); });
  return b;
}));
tierEl.addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  applyTier(1 - tier); renderSwatches();
  tierEl.querySelectorAll('button')[tier].focus();
});

function renderSwatches() {
  const key = swatchKey();
  const g = groups[key];
  const limit = showAll || narrow.matches ? g.list.length : 12;
  swatchesEl.replaceChildren(...g.list.slice(0, limit).map((c, i) => {
    const b = document.createElement('button');
    b.className = 'sw';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', i === g.pick);
    b.setAttribute('aria-label', [c.code, c.name].filter(Boolean).join(' '));
    b.title = b.getAttribute('aria-label');
    b.style.setProperty('--c', c.img ? `center / 180% url(${c.img}) ${c.hex}` : c.hex);
    b.addEventListener('click', () => { applyColour(key, i); renderSwatches(); });
    return b;
  }));
  moreBtn.hidden = g.list.length <= 12 || narrow.matches;
  srcEl.hidden = g.kind === 'handle';   // the colour-code source line is about paint, not handles
  tierEl.hidden = !TIER_GROUPS.has(activeGroup);
  tierEl.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', i === tier));
  partEl.hidden = !(activeGroup === 'sofa' && tier === 1);
  partEl.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-checked', PARTS[i].key === sofaPart));
  moreBtn.textContent = showAll ? '收起' : `显示全部 ${g.list.length} 色`;
  const c = g.list[g.pick];
  pickName.textContent = c ? (c.name || c.code) : '模型默认';
  pickCode.textContent = c && c.name ? c.code : '';
  // the collapsed header shows shell, felt, sofa and handle (no chip for the accent strip)
  Object.values(groups).forEach((gr, i) => {
    const hex = gr.list[gr.pick]?.hex ?? (gr.mats[0] ? '#' + gr.mats[0].color.getHexString() : '');
    chipEls[i]?.style.setProperty('--c', hex || 'transparent');
  });
}

// ---------- colour panel: drag to move, collapse ----------
const paletteEl = document.getElementById('palette');
const paletteHead = paletteEl.querySelector('.palette-head');
const paletteGrip = document.getElementById('paletteGrip');
const paletteToggle = document.getElementById('paletteToggle');
const paletteBody = document.getElementById('paletteBody');
const chipEls = [...document.querySelectorAll('#paletteChips i')];
const PANEL_KEY = 'sn-palette';
const panelState = (() => { try { return JSON.parse(localStorage.getItem(PANEL_KEY)) || {}; } catch { return {}; } })();
const savePanel = () => { try { localStorage.setItem(PANEL_KEY, JSON.stringify(panelState)); } catch { /* private mode */ } };
const EDGE = 8;

// keeps the whole panel on screen, whatever its current height
function placePanel(x, y) {
  const r = paletteEl.getBoundingClientRect();
  x = Math.min(Math.max(EDGE, x), innerWidth - r.width - EDGE);
  y = Math.min(Math.max(EDGE, y), innerHeight - r.height - EDGE);
  paletteEl.style.setProperty('--px', `${Math.round(x)}px`);
  paletteEl.style.setProperty('--py', `${Math.round(y)}px`);
  paletteEl.classList.add('placed');
  panelState.x = Math.round(x); panelState.y = Math.round(y);
}
function resetPanel() {
  paletteEl.classList.remove('placed');
  delete panelState.x; delete panelState.y;
  savePanel();
}

let panelDrag = null;
paletteHead.addEventListener('pointerdown', (e) => {
  if (narrow.matches || e.button !== 0 || e.target.closest('#paletteToggle')) return;
  const r = paletteEl.getBoundingClientRect();
  panelDrag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, sx: e.clientX, sy: e.clientY, moved: false };
  paletteHead.setPointerCapture(e.pointerId);
});
paletteHead.addEventListener('pointermove', (e) => {
  if (!panelDrag || e.pointerId !== panelDrag.id) return;
  if (!panelDrag.moved && Math.hypot(e.clientX - panelDrag.sx, e.clientY - panelDrag.sy) < 4) return;
  panelDrag.moved = true;
  paletteEl.classList.add('dragging');
  placePanel(e.clientX - panelDrag.dx, e.clientY - panelDrag.dy);
});
const endPanelDrag = (e) => {
  if (!panelDrag || e.pointerId !== panelDrag.id) return;
  const moved = panelDrag.moved;
  panelDrag = null;
  paletteEl.classList.remove('dragging');
  if (moved) savePanel();
};
paletteHead.addEventListener('pointerup', endPanelDrag);
paletteHead.addEventListener('pointercancel', endPanelDrag);
// keyboard: arrows move the panel (Shift = bigger steps), Home puts it back
paletteGrip.addEventListener('keydown', (e) => {
  if (narrow.matches) return;
  if (e.key === 'Home') { e.preventDefault(); resetPanel(); return; }
  const s = e.shiftKey ? 48 : 16;
  const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
  if (!d) return;
  e.preventDefault();
  const r = paletteEl.getBoundingClientRect();
  placePanel(r.left + d[0], r.top + d[1]);
  savePanel();
});

function setPanelCollapsed(c, save = true) {
  // pin the panel where it is first, so collapsing a centred panel doesn't slide its header
  if (c && !paletteEl.classList.contains('placed') && !narrow.matches) {
    const r = paletteEl.getBoundingClientRect();
    placePanel(r.left, r.top);
  }
  paletteEl.classList.toggle('collapsed', c);
  paletteToggle.setAttribute('aria-expanded', String(!c));
  paletteToggle.setAttribute('aria-label', c ? '展开配色' : '收起配色');
  paletteToggle.title = c ? '展开' : '收起';
  panelState.collapsed = c;
  if (save) savePanel();
}
paletteToggle.addEventListener('click', () => setPanelCollapsed(!paletteEl.classList.contains('collapsed')));
// expanding near the bottom edge would push the panel off screen: nudge it back up
paletteBody.addEventListener('transitionend', (e) => {
  if (e.target !== paletteBody || e.propertyName !== 'grid-template-rows') return;
  if (!paletteEl.classList.contains('placed') || narrow.matches) return;
  const r = paletteEl.getBoundingClientRect();
  placePanel(r.left, r.top);
  savePanel();
});
addEventListener('resize', () => {
  if (!paletteEl.classList.contains('placed') || narrow.matches) return;
  const r = paletteEl.getBoundingClientRect();
  placePanel(r.left, r.top);
});
setPanelCollapsed(!!panelState.collapsed, false);
if (panelState.x != null && !narrow.matches) placePanel(panelState.x, panelState.y);

tabs.forEach((t) => t.addEventListener('click', () => {
  activeGroup = t.dataset.group;
  showAll = false;
  tabs.forEach((x) => x.setAttribute('aria-selected', x === t));
  renderSwatches();
}));
moreBtn.addEventListener('click', () => { showAll = !showAll; renderSwatches(); });
narrow.addEventListener('change', renderSwatches);
renderSwatches();

// ---------- camera views ----------
let currentView = 'hero';
function setView(name, instant = false) {
  wake();
  const v = (podKey === 'XL' ? VIEWS_XL : podKey === 'S' ? VIEWS_S : podKey === 'S+' ? VIEWS_SP : VIEWS)[name];
  currentView = name;
  viewBtns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === name));
  controls.minDistance = v.inside ? 0.05 : 0.6;
  controls.maxPolarAngle = v.inside ? Math.PI : Math.PI * 0.51;
  controls.zoomToCursor = !v.inside;
  const to = { pos: new THREE.Vector3(...v.pos), target: new THREE.Vector3(...v.target) };
  if (v.inside && state.doorTarget === 0 && name === 'inside') { /* the glass is see-through, no need to open */ }
  if (instant || reduceMotion) {
    camera.position.copy(to.pos);
    controls.target.copy(to.target);
    camera.fov = v.inside ? 62 : 35;
    camera.updateProjectionMatrix();
    camTween = null;
    controls.update();
    return;
  }
  camTween = {
    t: 0, dur: 1.1,
    fromPos: camera.position.clone(), fromTarget: controls.target.clone(),
    fromFov: camera.fov, fov: v.inside ? 62 : 35,
    ...to,
  };
}
controls.addEventListener('start', () => {
  if (camTween) { camera.fov = camTween.fov; camera.updateProjectionMatrix(); }
  camTween = null;
});

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const approach = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// ---------- resolution ----------
// Highest pixel ratio this GPU still draws in about 25 ms (40 fps), timed once while the
// loader is up. A fixed choice, so the picture never changes sharpness mid-use.
function setPixelRatio(pr) {
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
}
function pickPixelRatio() {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const top = Math.min(devicePixelRatio, 2);
  const steps = [...new Set([top, 1.5, 1.25, 1].filter((v) => v <= top))];
  for (const pr of steps) {
    setPixelRatio(pr);
    composer.render(); sync();              // warm-up: shader compile, target allocation
    const t = performance.now();
    for (let i = 0; i < 3; i++) composer.render();
    sync();
    if ((performance.now() - t) / 3 <= 25) return pr;
  }
  return steps[steps.length - 1];
}

// ---------- loop ----------
// Frames are drawn only while something changes (camera, door, lights, colours); a still
// pod costs nothing, so the laptop keeps its GPU time for the moments that move.
let wakeFrames = 0;
function wake(n = 3) { wakeFrames = Math.max(wakeFrames, n); }
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (camTween) {
    camTween.t = Math.min(1, camTween.t + dt / camTween.dur);
    const k = ease(camTween.t);
    camera.position.lerpVectors(camTween.fromPos, camTween.pos, k);
    controls.target.lerpVectors(camTween.fromTarget, camTween.target, k);
    camera.fov = camTween.fromFov + (camTween.fov - camTween.fromFov) * k;
    camera.updateProjectionMatrix();
    if (camTween.t >= 1) camTween = null;
  }
  let active = !!camTween;
  if (controls.update()) active = true;

  // colours: short cross-fade toward the picked swatch
  for (const g of Object.values(groups)) {
    if (!g.target) continue;
    const k = 1 - Math.exp(-14 * dt);
    g.mats.forEach((m) => {
      if (Math.abs(m.color.r - g.target.r) + Math.abs(m.color.g - g.target.g) + Math.abs(m.color.b - g.target.b) > 1e-3) active = true;
      m.color.lerp(g.target, k);
      if (m.sheenColor) m.sheenColor.copy(m.color).lerp(WHITE, 0.35).multiplyScalar(0.55);
    });
  }

  // door: eased swing
  const doorRate = reduceMotion ? 60 : 3.2;
  state.door = approach(state.door, state.doorTarget, doorRate, dt);
  if (doorPivot) doorPivot.rotation.y = state.door * DOOR_OPEN;
  updateCloser();
  if (Math.abs(state.door - state.doorTarget) > 1e-4) { active = true; renderer.shadowMap.needsUpdate = true; }
  if (Math.abs(state.light - state.lightTarget) > 1e-4) active = true;

  // day / night: about a second of cross-fade
  if (Math.abs(state.night - state.nightTarget) > 1e-4) {
    state.night = approach(state.night, state.nightTarget, reduceMotion ? 60 : 4, dt);
    applyTime(state.night);
    active = true;
  }

  // lights: quick fade in, slower fade out
  const lightRate = reduceMotion ? 60 : state.lightTarget > state.light ? 5 : 2.2;
  state.light = approach(state.light, state.lightTarget, lightRate, dt);
  ledMats.forEach((m) => { m.emissiveIntensity = 0.04 + state.light * LED_MAX; });
  areaLights.forEach((l) => { l.intensity = state.light * AREA_MAX; });
  fill.intensity = state.light * 1.4;
  spill.intensity = state.light * state.night * 6;

  // ceiling sensor: a short red blink when it detects someone
  if (pirMat) {
    state.pirPulse = Math.max(0, state.pirPulse - dt / 1.2);
    const blink = state.pirPulse > 0 ? (Math.sin((1 - state.pirPulse) * Math.PI * 6) > 0 ? 1 : 0.15) : 0;
    pirMat.emissiveIntensity = blink * 2.5 * Math.min(1, state.pirPulse * 3);
    if (state.pirPulse > 0) active = true;
  }

  if (active) wake(2);
  if (wakeFrames > 0) { wakeFrames--; composer.render(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setSize(innerWidth, innerHeight);
  wake();
});
canvas.addEventListener('pointerdown', () => wake());
canvas.addEventListener('wheel', () => wake(), { passive: true });

// for checks from the console
window.__pod = {
  state, setView, toggleDoor, setOccupied, groups, applyColour, camera, controls, scene, THREE, wake, setNight, renderer, composer, sun,
  capture: () => { renderer.shadowMap.needsUpdate = true; composer.render(); return canvas.toDataURL('image/jpeg', 0.9); },
};

// start on L, or S / S+ / XL when the link ends in #S / #S+ / #XL
setModel(MODELS[location.hash.slice(1)] ? location.hash.slice(1) : 'L');
