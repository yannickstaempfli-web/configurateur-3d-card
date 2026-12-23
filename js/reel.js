// Vue réelle augmentée : une vraie photo de la maison sert de fond, calée sur le plan (position et objectif de l'appareil). Par-dessus :
// volets roulants dessinés à leur position réelle, lumière du soir calculée sur la 3D (projecteurs, fenêtres allumées), pluie, neige,
// brouillard, ciel couvert, et les pastilles, à leur place sur la photo.
// Option YAML de la carte (jamais dans le plan) :
//   reel:
//     src: /local/maison.jpg            # ou une image en data:… ; absente : bouton « Réel » → choix de la photo, envoyée dans Home Assistant
//     w: 1438                            # taille de la photo en pixels
//     h: 672
//     cam: [x, y, z, lacet, tangage, roulis, f]   # appareil : position (m, repère du plan), angles en degrés (ordre YXZ), focale en pixels
//     windows:                           # volets visibles sur la photo : ouverture sous le coffre, coins en pixels (haut-gauche, haut-droit, bas-droit, bas-gauche)
//       - { ent: cover.volet_cuisine, quad: [[393,296],[470,296],[470,387],[393,386]] }
//   start: reel                          # facultatif : ouvrir directement sur la vue réelle
// Rendu : (1) photo + volets composés dans un canevas 2D ; (2) le soir, la 3D en blanc, éclairée par les seules lampes, multiplie la photo ;
// (3) halos des lampes, pluie et neige ajoutés par-dessus, cachés par la maison là où il le faut.
import * as THREE from 'three';
import { R, S, settings, invalidate, on, emit, setRoof, hasRoof, setupCam, updateCutaway, wallPoint } from './core.js';
import { stateOf, onHass, levelOf, hass, currentDashboard } from './ha.js';

let C = null, img = null, ready = false, comp = null, ctx = null, tex = null, quad = null, qscene = null, qcam = null, gcan = null, gctx = null, gtex = null, gscene = null;
let mulMat = null, depthMat = null, bgSphere = null, bgScene = null, prevRoof = null, sig = '';
export const reelAvailable = () => !!C;
export const reelOn = () => !!settings.reel;

export function initReel(cfg) {
  if (!cfg || !Array.isArray(cfg.cam)) return;
  // w, h : taille de référence de la photo (les coins des fenêtres et la focale y sont exprimés) ; l'image peut être plus grande ou plus petite
  C = { w: +cfg.w || 1438, h: +cfg.h || 672, cam: cfg.cam.map(Number), windows: Array.isArray(cfg.windows) ? cfg.windows : [], src: cfg.src || '' };
  R.reelAspect = C.h / C.w;
  if (C.src) loadImg(C.src);
  onHass(() => { if (settings.reel) { if (compose()) invalidate(false); } });
}
function loadImg(src) {
  img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => { ready = true; if (!comp) build(); else compose(true); if (settings.reel) { setupCam(); invalidate(); } emit('reel'); };
  img.src = src;
}
export const reelNeedsPhoto = () => !!C && !C.src;
// photo absente de la configuration : l'administrateur la choisit une fois, elle est envoyée dans Home Assistant (images importées)
// et son adresse est enregistrée dans la carte du tableau de bord (jamais dans le plan)
export function pickPhoto() {
  const h = hass(); if (!h || !h.fetchWithAuth) { alert('Home Assistant non connecté'); return; }
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try {
      const bmp = await createImageBitmap(f), sc = Math.min(1, 2000 / bmp.width), cv = document.createElement('canvas');
      cv.width = Math.round(bmp.width * sc); cv.height = Math.round(bmp.height * sc); cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.88)), fd = new FormData(); fd.append('file', blob, 'maison-reelle.jpg');
      const res = await h.fetchWithAuth('/api/image/upload', { method: 'POST', body: fd }); if (!res.ok) throw new Error('envoi refusé (' + res.status + ')');
      const j = await res.json(), url = '/api/image/serve/' + j.id + '/original';
      await saveSrc(url); C.src = url; loadImg(url); setReel(true);
    } catch (e) { alert('Photo non enregistrée : ' + ((e && e.message) || e)); }
  };
  inp.click();
}
async function saveSrc(url) {
  const h = hass(), dash = currentDashboard(), q = { type: 'lovelace/config', ...(dash ? { url_path: dash } : {}), force: true };
  const cfg = await h.callWS(q); let n = 0;
  const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (o.type === 'custom:configurateur-3d-card' && o.reel && Array.isArray(o.reel.cam)) { o.reel.src = url; n++; } Object.values(o).forEach(walk); } };
  walk(cfg.views || []);
  if (!n) throw new Error('carte avec « reel » introuvable dans ce tableau de bord');
  await h.callWS({ type: 'lovelace/config/save', ...(dash ? { url_path: dash } : {}), config: cfg });
}
export function setReel(on) {
  if (!C) return;
  if (on && !C.src) { pickPhoto(); return; }
  settings.reel = !!on;
  // la 3D sert de maquette invisible : toit en place et murs entiers (pas de coupe côté caméra)
  if (on) { prevRoof = { roof: settings.roof, walls: settings.wallMode }; if (hasRoof() && !settings.roof) setRoof(true); settings.wallMode = 'haut'; updateCutaway(); }
  else if (prevRoof) { if (settings.roof !== prevRoof.roof) setRoof(prevRoof.roof); settings.wallMode = prevRoof.walls; updateCutaway(); prevRoof = null; }
  R.reelAspect = on ? C.h / C.w : null;
  setupCam(); invalidate(); emit('reel'); window.dispatchEvent(new Event('resize'));
}

function build() {
  comp = document.createElement('canvas'); comp.width = C.w; comp.height = C.h; ctx = comp.getContext('2d');
  tex = new THREE.CanvasTexture(comp); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  gcan = document.createElement('canvas'); gcan.width = C.w; gcan.height = C.h; gctx = gcan.getContext('2d');
  gtex = new THREE.CanvasTexture(gcan); gtex.colorSpace = THREE.SRGBColorSpace; gtex.minFilter = THREE.LinearFilter; gtex.generateMipmaps = false;
  const gq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { map: { value: gtex } }, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); gl_FragColor = vec4(c.rgb * c.a, c.a); }' }));
  gq.frustumCulled = false; gscene = new THREE.Scene(); gscene.add(gq);
  // fond : photo retouchée selon la météo (couvert : désaturée, assombrie ; brouillard : voile clair)
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, sat: { value: 1 }, gain: { value: 1 }, veil: { value: 0 }, veilCol: { value: new THREE.Color('#d3d7da') } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float sat, gain, veil; uniform vec3 veilCol; varying vec2 vUv;
      void main(){ vec4 c = texture2D(map, vUv); vec3 l = vec3(dot(c.rgb, vec3(0.299, 0.587, 0.114)));
        vec3 col = mix(l, c.rgb, sat) * gain; col = mix(col, veilCol, veil * (0.55 + 0.45 * vUv.y)); gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false,
  });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); quad.frustumCulled = false;
  qscene = new THREE.Scene(); qscene.add(quad); qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // lumière du soir : surfaces blanches éclairées par les lampes (et un peu de ciel nocturne) qui multiplient la photo
  mulMat = new THREE.MeshLambertMaterial({ color: '#b3b3b3', blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth, toneMapped: false });   // après une passe de profondeur : seule la surface de devant compte
  depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  bgSphere = new THREE.Mesh(new THREE.SphereGeometry(300, 16, 8), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.BackSide, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, toneMapped: false }));
  bgSphere.renderOrder = -10; bgSphere.frustumCulled = false; bgScene = new THREE.Scene();
  R.reelCam = applyCam; R.reelDraw = draw; R.reelPin = pinAt;
  compose(true);
}

// caméra calée : focale → champ vertical, angles → orientation (même convention que la caméra de three.js)
function applyCam() {
  const [x, y, z, yaw, pitch, roll, f] = C.cam, c = R.persp, d = Math.PI / 180;
  c.fov = (2 * Math.atan(C.h / 2 / f)) / d; c.aspect = C.w / C.h; c.near = 0.1; c.far = 400;
  c.position.set(x, y, z); c.quaternion.setFromEuler(new THREE.Euler(pitch * d, yaw * d, roll * d, 'YXZ'));
  c.updateProjectionMatrix(); c.updateMatrixWorld(); R.cam = c;
}

// position d'une pastille de volet : centre de sa fenêtre sur la photo (en fraction de l'image)
const qc = (q) => ({ x: (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4 / C.w, y: (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4 / C.h });
// lumière de la pièce derrière chaque fenêtre de la photo : la pastille de lumière la plus proche de l'ouverture, parmi celles de l'intérieur
function roomLights() {
  if (C.rooms) return C.rooms;
  const ext = new Set(S.items.filter((i) => i.model === 'projecteur' && i.grp).map((i) => i.grp));
  C.rooms = C.windows.map((w) => {
    if (w.light) return S.lights.find((l) => l.ent === w.light) || null;
    const o = S.openings.find((x) => x.shutEnt === w.ent), wl = o && S.walls.find((x) => x.id === o.wall); if (!wl) return null;
    const p = wallPoint(wl, o.s); let best = null, bd = 4;
    for (const l of S.lights) { if (ext.has(l.id)) continue; const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < bd) { bd = d; best = l; } }
    return best;
  });
  C.ext = ext; return C.rooms;
}
// lumières intérieures à moins de 3 m d'une fenêtre : si l'une est allumée, la fenêtre s'éclaire le soir
function near(i) {
  if (!C.near) C.near = [];
  if (C.near[i]) return C.near[i];
  const w = C.windows[i], o = S.openings.find((x) => x.shutEnt === w.ent), wl = o && S.walls.find((x) => x.id === o.wall);
  if (!wl) return (C.near[i] = []);
  const p = wallPoint(wl, o.s); roomLights();
  return (C.near[i] = S.lights.filter((l) => !C.ext.has(l.id) && Math.hypot(l.x - p.x, l.z - p.z) < 3));
}
// position d'une pastille sur la photo (fraction de l'image), { hide } si elle n'a pas de place, null : position calculée sur la 3D
function pinAt(en) {
  if (!C) return null;
  if (en.kind === 'cover') { const w = C.windows.find((o) => o.ent === en.ent); return w && w.quad ? qc(w.quad) : { hide: true }; }
  if (en.kind === 'light') {
    const rooms = roomLights(); if (C.ext.has(en.ref && en.ref.id)) return null;   // projecteurs extérieurs : à leur place sur la façade
    const i = rooms.findIndex((l) => l && en.ref && l.id === en.ref.id); if (i < 0) return { hide: true };
    const q = C.windows[i].quad, c = qc(q); return { x: c.x, y: Math.min(q[0][1], q[1][1]) / C.h - 0.045 };   // au-dessus de sa fenêtre
  }
  return null;
}

// ---- photo + volets (recomposée seulement quand une position change) ----
function closedOf(ent) {
  const st = stateOf(ent); if (!st) return null;
  const p = st.attributes && st.attributes.current_position;
  return typeof p === 'number' ? 1 - p / 100 : st.state === 'closed' ? 1 : st.state === 'open' ? 0 : null;
}
// barreaux : pixels sombres de la photo dans la fenêtre (le reste transparent), découpés une fois
function barsOf(q) {
  const x = Math.floor(Math.min(...q.map((p) => p[0]))), y = Math.floor(Math.min(...q.map((p) => p[1]))), w = Math.ceil(Math.max(...q.map((p) => p[0]))) - x, h = Math.ceil(Math.max(...q.map((p) => p[1]))) - y;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), sx = img.naturalWidth / C.w, sy = img.naturalHeight / C.h;
  g.drawImage(img, x * sx, y * sy, w * sx, h * sy, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), a = d.data;
  for (let i = 0; i < a.length; i += 4) { const L = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; a[i + 3] = L < 55 ? 255 : L < 75 ? Math.round((75 - L) * 12.75) : 0; }
  g.putImageData(d, 0, 0); return { c, x, y };
}
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function poly(pts) { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); }
function compose(force) {
  if (!ready) return false;
  const rooms = roomLights(), night = R.sunInfo ? R.sunInfo.t < 0.5 : false;
  const st = C.windows.map((w) => closedOf(w.ent)), lit = C.windows.map((w, i) => near(i).some((l) => l.ent && levelOf(l.ent) > 0)), s = JSON.stringify([st, lit, night]);
  if (!force && s === sig) return false; sig = s;
  ctx.drawImage(img, 0, 0, C.w, C.h); gctx.clearRect(0, 0, C.w, C.h);
  C.windows.forEach((w, i) => {
    const f = st[i]; if (f == null || !w.quad) return;   // état inconnu : la photo telle quelle
    const [tl, tr, br, bl] = w.quad;
    // fenêtre ouverte : vitrage sombre qui reflète un peu le ciel, dormant anthracite
    const g = ctx.createLinearGradient(tl[0], tl[1], bl[0], bl[1]);
    g.addColorStop(0, '#5b6a76'); g.addColorStop(0.45, '#2c343b'); g.addColorStop(1, '#1d2328');
    poly([tl, tr, br, bl]); ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = '#3b3e42'; ctx.lineWidth = Math.max(2, (tr[0] - tl[0]) * 0.07); ctx.stroke();
    const mt = lerp(tl, tr, 0.5), mb = lerp(bl, br, 0.5); ctx.beginPath(); ctx.moveTo(mt[0], mt[1]); ctx.lineTo(mb[0], mb[1]); ctx.lineWidth = Math.max(1.5, (tr[0] - tl[0]) * 0.045); ctx.stroke();
    // tablier du volet roulant descendu de la part fermée, lames horizontales
    if (f > 0.01) {
      const l = lerp(tl, bl, Math.min(1, f)), r = lerp(tr, br, Math.min(1, f));
      poly([tl, tr, r, l]); ctx.fillStyle = '#3d4146'; ctx.fill();
      const h = Math.hypot(l[0] - tl[0], l[1] - tl[1]), n = Math.max(3, Math.round(h / 3.2));
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1;
      for (let k = 1; k < n; k++) { const t = (k / n) * f, a = lerp(tl, bl, t), b = lerp(tr, br, t); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
      ctx.strokeStyle = 'rgba(255,255,255,.12)';
      for (let k = 1; k < n; k++) { const t = (k / n) * f, a = lerp(tl, bl, t), b = lerp(tr, br, t); ctx.beginPath(); ctx.moveTo(a[0], a[1] + 1); ctx.lineTo(b[0], b[1] + 1); ctx.stroke(); }
      ctx.fillStyle = '#2a2d31'; poly([lerp(l, tl, 0.04 / Math.max(f, 0.04)), lerp(r, tr, 0.04 / Math.max(f, 0.04)), r, l]); ctx.fill();   // lame finale
    }
    // pièce allumée le soir : la partie ouverte de la fenêtre s'éclaire (calque ajouté après l'assombrissement de la nuit)
    if (lit[i] && night && f < 0.97) {
      const l = lerp(tl, bl, Math.max(0, f)), r = lerp(tr, br, Math.max(0, f)), gl = gctx.createLinearGradient(l[0], l[1], bl[0], bl[1]);
      gl.addColorStop(0, 'rgba(255,236,205,0.55)'); gl.addColorStop(1, 'rgba(255,226,185,0.8)');
      gctx.beginPath(); gctx.moveTo(l[0], l[1]); gctx.lineTo(r[0], r[1]); gctx.lineTo(br[0], br[1]); gctx.lineTo(bl[0], bl[1]); gctx.closePath(); gctx.fillStyle = gl; gctx.fill();
    }
    if (w.bars) {   // barreaudage devant la fenêtre : on remet les pixels sombres de la photo par-dessus
      if (!w._bars) w._bars = barsOf(w.quad);
      ctx.drawImage(w._bars.c, w._bars.x, w._bars.y);
    }
  });
  // barreaux aussi devant la lumière des fenêtres
  for (const w of C.windows) if (w.bars && w._bars) { gctx.globalCompositeOperation = 'destination-out'; gctx.drawImage(w._bars.c, w._bars.x, w._bars.y); gctx.globalCompositeOperation = 'source-over'; }
  tex.needsUpdate = true; gtex.needsUpdate = true; return true;
}

// ---- rendu ----
function draw() {
  if (!ready) { R.renderer.setClearColor('#d8dde1', 1); R.renderer.clear(); return; }
  compose();
  const rd = R.renderer, sc = R.scene, w = R.weather || {}, info = R.sunInfo || { t: 1 }, t = Math.max(0, Math.min(1, info.t ?? 1));
  const c = Math.max(w.c || 0, w.fog || 0), night = 1 - t;
  const u = quad.material.uniforms;
  u.sat.value = 1 - 0.5 * c; u.gain.value = (1 - 0.22 * c) * (w.rain ? 0.9 : 1); u.veil.value = 0.6 * (w.fog || 0) * (0.4 + 0.6 * t);
  const keepAuto = rd.autoClear, keepFog = sc.fog, keepEnv = sc.environment, keepBg = sc.background;
  rd.autoClear = false; rd.setClearColor('#000000', 1); rd.clear(true, true, true);
  rd.render(qscene, qcam);
  sc.fog = null; sc.background = null;
  // objets à cacher pendant les passes (aides, ciel, verre, halos, précipitations)
  const hidden = [], glow = [];
  sc.traverse((o) => {
    if (!o.visible) return;
    if (o === R.grid || o === R.grid5 || o === R.ui || o === R.sky || o === R.psky) { hidden.push(o); o.visible = false; return; }
    if (o.isSprite || o.isPoints || o.isLineSegments) { glow.push(o); o.visible = false; return; }
  });
  if (night > 0.03) {
    // éclairage du soir : photo × (ambiance nocturne uniforme + lumière des lampes calculée sur la 3D en blanc). L'ambiance est la même
    // partout (pas d'ombrage de la 3D) : seules les zones éclairées par une lampe ressortent
    const amb = 1 - 0.8 * night, sun = R.sun.intensity, hemiI = R.hemi.intensity;
    const ac = new THREE.Color().setRGB(amb * 0.8, amb * 0.87, amb * 1.0, THREE.SRGBColorSpace);   // multiplication sur l'image affichée (sRGB)
    R.sun.intensity = 0; R.hemi.intensity = 0; sc.environment = null; mulMat.emissive.copy(ac);
    sc.overrideMaterial = depthMat; rd.render(sc, R.cam); sc.overrideMaterial = mulMat; rd.render(sc, R.cam); sc.overrideMaterial = null;
    // ciel et fond sans géométrie : même ambiance (la sphère est derrière tout, elle ne remplit que les vides)
    bgSphere.material.color.copy(ac); bgSphere.position.copy(R.cam.position); bgScene.add(bgSphere); rd.render(bgScene, R.cam);
    R.sun.intensity = sun; R.hemi.intensity = hemiI;
  } else { sc.overrideMaterial = depthMat; rd.render(sc, R.cam); sc.overrideMaterial = null; }
  // halos des lampes, pluie, neige : seuls, par-dessus, cachés par la maison
  const vis = []; sc.traverse((o) => { if (o.visible && o !== sc && !glow.includes(o) && (o.isMesh || o.isLine || o.isLineSegments)) { vis.push(o); o.visible = false; } });
  for (const o of glow) o.visible = true;
  rd.render(sc, R.cam);
  for (const o of vis) o.visible = true;
  if (night > 0.03) rd.render(gscene, qcam);   // fenêtres allumées
  for (const o of hidden) o.visible = true;
  sc.fog = keepFog; sc.environment = keepEnv; sc.background = keepBg; rd.autoClear = keepAuto;
}
on('present', () => { if (!settings.present && settings.reel) setReel(false); });
