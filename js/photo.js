// Mode « Photo » : image photoréaliste de la vue courante par lancer de rayons (three-gpu-pathtracer), comme un rendu Blender / Cycles :
// lumière qui rebondit d'une pièce à l'autre, ombres douces, reflets, éclairage du ciel. L'image s'affine image après image (échantillons)
// tant que la vue ne bouge pas ; elle remplace le rendu temps réel le temps du calcul. Un clic sur la vue (ou sur le bouton) revient au temps réel.
// La photo est calculée sur une COPIE à plat de la scène (maillages visibles, positions monde figées) : géométries partagées entre meubles,
// aides d'édition et lumières non gérées (hémisphérique) n'y entrent pas. Le ciel du temps réel (lumière hémisphérique + environnement « pièce »)
// est remplacé par un ciel en dégradé de mêmes couleurs ; le soleil et les luminaires sont repris tels quels.
import * as THREE from 'three';
import { WebGLPathTracer, GradientEquirectTexture } from 'three-gpu-pathtracer';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PHOTO_SAMPLES = 400;   // échantillons par pixel : au-delà le bruit ne se voit plus
const PHOTO_EXPOSURE = 0.85;        // la lumière renvoyée (rebonds) s'ajoute à l'éclairage direct : on baisse un peu l'exposition du temps réel
const SKY_GAIN = 1.5;               // maison sans plafond : sans ce surplus de ciel, les faces à l'ombre seraient bien plus sombres qu'en temps réel
let pt = null, st = null;

export const photoActive = () => !!st;
export const photoProgress = () => (st ? Math.min(1, pt.samples / PHOTO_SAMPLES) : 0);

function tracer(renderer) {
  if (pt) return pt;
  pt = new WebGLPathTracer(renderer);
  pt.tiles.set(2, 2);           // une image en 4 morceaux : l'interface reste fluide pendant le calcul
  pt.bounces = 5; pt.transmissiveBounces = 6; pt.filterGlossyFactor = 0.5;
  pt.minSamples = 1; pt.renderDelay = 0; pt.fadeDuration = 0; pt.dynamicLowRes = false;
  pt.textureSize.set(512, 512);   // toutes les textures sont recopiées dans un tableau de calques de cette taille : 1024² × 40 textures dépasserait 150 Mo
  // vue maison = projection orthographique OBLIQUE (cisaillement, voir core.setupCam) : la bibliothèque tire les rayons d'une caméra orthographique
  // droit devant (-z caméra), l'image serait décalée. On prend la direction réelle entre les plans proche et lointain de la projection.
  const m = pt._pathTracer.material, ORTHO = 'ray.direction = ( cameraWorldMatrix * vec4( 0.0, 0.0, - 1.0, 0.0 ) ).xyz;';
  if (m.fragmentShader.includes(ORTHO)) {
    m.fragmentShader = m.fragmentShader.replace(ORTHO, 'vec4 farP4 = cameraWorldMatrix * invProjectionMatrix * vec4( ndc, 1.0, 1.0 ); ray.direction = farP4.xyz / farP4.w - ray.origin;');
    m.needsUpdate = true;
  }
  return pt;
}

// géométrie à plusieurs matières (groupes) → une géométrie par groupe ; [[géométrie, matière]…]
function split(geo, mat) {
  if (!Array.isArray(mat)) { const g = geo.clone(); g.clearGroups(); return [[g, mat]]; }   // groupes résiduels (fusion des pièces d'un meuble) : décaleraient les matières
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.index ? geo.index.count : geo.attributes.position.count, materialIndex: 0 }];
  const out = [];
  for (const gr of groups) {
    const m = mat[gr.materialIndex]; if (!m || !gr.count) continue;
    const g = new THREE.BufferGeometry();
    if (geo.index) {
      const n = Math.min(gr.count, geo.index.count - gr.start); if (n <= 0) continue;
      for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k].clone());
      g.setIndex(Array.from(geo.index.array.subarray(gr.start, gr.start + n)));
    } else {
      const n = Math.min(gr.count, geo.attributes.position.count - gr.start); if (n <= 0) continue;
      for (const k in geo.attributes) { const a = geo.attributes[k]; g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + n) * a.itemSize), a.itemSize, a.normalized)); }
    }
    out.push([g, m]);
  }
  return out;
}
// géométrie prête à fusionner : sans index, en coordonnées monde, avec exactement position / normal / uv (+ color RGBA si la matière l'utilise)
function norm(g0, mw, col) {
  let g = g0.index ? g0.toNonIndexed() : g0; if (g !== g0) g0.dispose();
  g.applyMatrix4(mw);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (col && !g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4));
  const keep = new Set(['position', 'normal', 'uv'].concat(col ? ['color'] : []));
  for (const k of Object.keys(g.attributes)) if (!keep.has(k)) g.deleteAttribute(k);
  for (const k of keep) { const a = g.attributes[k]; if (a.isInterleavedBufferAttribute || a.normalized || !(a.array instanceof Float32Array)) g.setAttribute(k, new THREE.BufferAttribute(Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent ? a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize) : a.array[i]), a.itemSize)); }
  // couleurs de sommets en RGBA : en RGB, le lancer de rayons noircit les matières texturées (alpha lu à 0)
  if (col && g.attributes.color.itemSize === 3) { const a = g.attributes.color, c = new Float32Array(a.count * 4).fill(1); for (let i = 0; i < a.count; i++) { c[i * 4] = a.getX(i); c[i * 4 + 1] = a.getY(i); c[i * 4 + 2] = a.getZ(i); } g.setAttribute('color', new THREE.BufferAttribute(c, 4)); }
  g.clearGroups(); g.morphAttributes = {};
  return g;
}
// matières identiques mais distinctes (une par meuble) → une seule : moins de 256 matières en tout (au-delà, index sur 16 bits mal relus par le lancer de rayons)
const SIG = ['type', 'roughness', 'metalness', 'opacity', 'transparent', 'side', 'transmission', 'ior', 'thickness', 'clearcoat', 'clearcoatRoughness', 'sheen', 'emissiveIntensity', 'vertexColors', 'flatShading', 'visible'];
const TEXK = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'transmissionMap', 'bumpMap'];
function canon(cache, m) {
  if (!m) return m;
  const k = SIG.map((f) => m[f]).join('|') + '|' + ['color', 'emissive', 'sheenColor', 'attenuationColor'].map((f) => (m[f] && m[f].isColor ? m[f].getHexString() : '')).join('|')
    + '|' + TEXK.map((f) => (m[f] ? m[f].uuid : '')).join('|');
  let c = cache.get(k); if (!c) { c = m; cache.set(k, m); }
  return c;
}
// copie à plat de la scène : un maillage par objet visible, géométrie copiée (jamais partagée), matrice monde figée
function flatScene(scene, skip) {
  const out = new THREE.Scene(), geos = [], mcache = new Map(), byMat = new Map();
  scene.updateMatrixWorld(true);
  const walk = (o) => {
    if (!o.visible || skip(o)) return;
    if (o.isMesh && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position) {
      for (const [g, mat] of split(o.geometry, o.material)) {   // un maillage par matière (les groupes de géométrie ne sont pas fiables dans le lancer de rayons)
        if (!mat || !mat.visible || (mat.transparent && mat.opacity < 0.05)) { g.dispose(); continue; }   // fantôme, zone invisible
        const cm = canon(mcache, mat), list = byMat.get(cm) || []; byMat.set(cm, list);
        list.push(norm(g, o.matrixWorld, !!cm.vertexColors));
      }
    } else if (o.isDirectionalLight || o.isSpotLight) {
      const l = o.clone(false), t = new THREE.Object3D();
      l.matrixAutoUpdate = false; l.matrix.copy(o.matrixWorld); l.matrixWorld.copy(o.matrixWorld);
      t.position.setFromMatrixPosition(o.target.matrixWorld); t.updateMatrixWorld(); l.target = t;
      out.add(l, t);
    } else if (o.isPointLight || o.isRectAreaLight) {
      const l = o.clone(false); l.matrixAutoUpdate = false; l.matrix.copy(o.matrixWorld); l.matrixWorld.copy(o.matrixWorld); out.add(l);
    }
    for (const c of o.children) walk(c);
  };
  walk(scene);
  // un seul maillage par matière : quelques dizaines de maillages au lieu de plusieurs centaines (au-delà de 255, l'index de matière du lancer de rayons
  // passe sur 16 bits et les matières se mélangent)
  for (const [mat, list] of byMat) {
    const g = list.length === 1 ? list[0] : mergeGeometries(list, false); if (list.length > 1) list.forEach((x) => x.dispose());
    if (!g) continue;
    geos.push(g); out.add(new THREE.Mesh(g, mat));
  }
  return { scene: out, geos };
}

// R : { renderer, scene, cam, hemi } (voir core.js) ; skip(o) : objets à exclure (aides d'édition…)
export function startPhoto(R, skip = () => false) {
  if (st) return;
  const { renderer, scene, cam, hemi } = R;
  const f = flatScene(scene, skip), ps = f.scene;
  // ciel : en haut la couleur du ciel, en bas celle du sol, avec l'intensité de la lumière hémisphérique (+ une part de l'environnement « pièce »)
  const sky = new GradientEquirectTexture(128);
  sky.topColor.copy(hemi.color); sky.bottomColor.copy(hemi.groundColor); sky.exponent = 1.4; sky.update();
  ps.environment = sky; ps.environmentIntensity = SKY_GAIN * (hemi.intensity + 0.6 * scene.environmentIntensity); ps.background = scene.background;
  st = { exp: renderer.toneMappingExposure, sky, geos: f.geos, cam };
  renderer.toneMappingExposure = st.exp * PHOTO_EXPOSURE;
  const p = tracer(renderer);
  p.renderScale = Math.min(1, 1.5 / (renderer.getPixelRatio() || 1));   // écran haute densité : pas plus de 1,5 pixel calculé par pixel CSS
  p.setScene(ps, cam);
}

// à appeler à chaque image tant que la photo est active ; renvoie true quand l'image est terminée
export function photoFrame(cam) {
  if (!st) return true;
  if (cam !== st.cam) { st.cam = cam; pt.setCamera(cam); }
  if (pt.samples < PHOTO_SAMPLES) pt.renderSample();
  return pt.samples >= PHOTO_SAMPLES;
}
// le canevas n'est lisible que juste après un rendu (pas de preserveDrawingBuffer) : on redessine l'échantillon courant puis on lit l'image
export function photoPNG(canvas) {
  if (!st) return null;
  const p = pt.pausePathTracing; pt.pausePathTracing = true; pt.renderSample(); pt.pausePathTracing = p;
  return canvas.toDataURL('image/png');
}

export function stopPhoto(R) {
  if (!st) return;
  R.renderer.toneMappingExposure = st.exp;
  st.sky.dispose(); st.geos.forEach((g) => g.dispose()); st = null;
  pt.setScene(new THREE.Scene(), R.cam);   // libère la copie de la scène (BVH, textures)
}
