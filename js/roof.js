// Toitures (meta.roofs) : toit à deux pans en tuiles canal, pignons maçonnés, génoise sous les égouts, faîtage, souches de cheminée.
// Une toiture = { x0, z0, x1, z1 : rectangle des axes des murs porteurs ; ridge : 'x' | 'z' (sens du faîtage) ; y : hauteur des murs (égout) ;
//   t : épaisseur des murs ; pitch : pente en degrés ; ov : débord aux égouts ; ovg : débord aux pignons ; gables : [début, fin] pignons à dessiner ;
//   genoise : génoise sous les égouts (défaut true) ; wall : couleur de l'enduit ; tile : couleur des tuiles ;
//   chimneys : [{ x0, z0, x1, z1, top }] souches (enduit, chapeau) }
// Construit dans un repère local où le faîtage suit l'axe « a » (x du plan si ridge = 'x' ; -z si ridge = 'z', puis tourné d'un quart de tour).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boxG } from './util.js';
import { getTexM, withBump } from './textures.js';

const mats = new Map();
function tileMat(color) {
  const k = 'tuile|' + color; if (mats.has(k)) return mats.get(k);
  const m = withBump(new THREE.MeshStandardMaterial({ color, roughness: 0.8, map: getTexM('tuile') }), 'tuile', 4);
  aged(m); m.userData.shared = true; mats.set(k, m); return m;
}
// tuiles vieillies : nuances d'une tuile à l'autre et grandes zones plus sombres (mousses, salissures), calculées dans l'espace du monde
// pour ne pas voir le motif se répéter
function aged(m) {
  m.customProgramCacheKey = () => 'tuile-vieillie';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWPos;
float th21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th21(i), th21(i + vec2(1, 0)), f.x), mix(th21(i + vec2(0, 1)), th21(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{ vec2 q = vWPos.xz; float big = tvn(q * 0.35) * 0.6 + tvn(q * 1.3) * 0.4;
  float tile = th21(floor(vec2(q.x / 0.2, q.y / 0.35)) + floor(vWPos.y * 3.0));
  diffuseColor.rgb *= mix(0.8, 1.07, big) * mix(0.88, 1.08, tile);
  float moss = smoothstep(0.58, 0.82, tvn(q * 0.22 + 7.0) * 0.7 + tvn(q * 1.9) * 0.3);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.52, 0.42), moss * 0.7); }`);
  };
}
function plainMat(color, rough = 0.85) {
  const k = 'plain|' + color + rough; if (mats.has(k)) return mats.get(k);
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough }); m.userData.shared = true; mats.set(k, m); return m;
}
const mesh = (geo, mat) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = true; return o; };
const flat = (g) => { if (!g.index) return g; const n = g.toNonIndexed(); g.dispose(); return n; };
const merged = (list, mat) => (list.length ? mesh(mergeGeometries(list.map(flat), false), mat) : null);   // formes indexées et extrudées mélangées : tout à plat

// wallMat(couleur) : matière d'enduit des murs (fournie par core.js, la même que celle des façades)
export function buildRoof(r, wallMat) {
  const g = new THREE.Group(), alongX = (r.ridge || 'x') === 'x';
  // repère local : a = le long du faîtage, b = en travers ; (a0..a1, b0..b1) = axes des murs
  const a0 = alongX ? r.x0 : -r.z1, a1 = alongX ? r.x1 : -r.z0, b0 = alongX ? r.z0 : r.x0, b1 = alongX ? r.z1 : r.x1;
  const t = r.t ?? 0.2, y = r.y ?? 2.5, p = ((r.pitch ?? 17) * Math.PI) / 180, ov = r.ov ?? 0.35, ovg = r.ovg ?? 0.12, th = 0.09;
  const B0 = b0 - t / 2, B1 = b1 + t / 2, bc = (B0 + B1) / 2, s = (B1 - B0) / 2, rise = s * Math.tan(p);
  const A0 = a0 - t / 2 - ovg, A1 = a1 + t / 2 + ovg, L = A1 - A0, ac = (A0 + A1) / 2;
  const tiles = [], ridge = [], gen = [], mortar = [], plaster = [];
  // deux pans (dalle épaisse th posée sur le plan intérieur du toit)
  for (const side of [-1, 1]) {
    const l = (s + ov) / Math.cos(p), geo = boxG(L, th, l, true);
    geo.rotateX(side < 0 ? -p : p);
    const zMid = bc + side * (s + ov) / 2, yMid = y + (rise - ov * Math.tan(p)) / 2;   // milieu de la ligne d'appui (du faîtage au bord de l'égout)
    geo.translate(ac, yMid + (th / 2) * Math.cos(p), zMid + side * (th / 2) * Math.sin(p));
    tiles.push(geo);
    // about des tuiles le long de l'égout : bourrelets arrondis (tuiles de couvert)
    const zE = bc + side * (s + ov), yE = y - ov * Math.tan(p) + th;
    for (let a = A0 + 0.1; a < A1 - 0.05; a += 0.2) {
      const c = new THREE.CylinderGeometry(0.055, 0.065, 0.32, 10, 1, false); c.rotateX(Math.PI / 2 + (side < 0 ? -p : p)); c.translate(a, yE + 0.01, zE - side * 0.14);
      tiles.push(c);
    }
    // génoise : deux rangs de tuiles retournées noyées dans le mortier, sous le débord
    if (r.genoise !== false) {
      const band = boxG(L - 2 * ovg + t, 0.24, 0.26); band.translate(ac, y - 0.17, bc + side * (s + 0.13)); mortar.push(band);
      for (const [k, dy, dz] of [[0, -0.27, 0.06], [1, -0.12, 0.2]]) {
        for (let a = A0 + ovg + 0.08 + k * 0.08; a < A1 - ovg - 0.05; a += 0.16) {
          const c = new THREE.CylinderGeometry(0.06, 0.06, 0.14, 12, 1, true, 0, Math.PI); c.rotateX(Math.PI / 2); c.rotateZ(Math.PI); c.translate(a, y + dy, bc + side * (s + dz));
          gen.push(c);
        }
      }
    }
  }
  // faîtage : tuiles canal posées à cheval
  const rc = new THREE.CylinderGeometry(0.13, 0.13, L + 0.02, 14, 1, false, 0, Math.PI); rc.rotateZ(Math.PI / 2); rc.rotateX(-Math.PI / 2); rc.translate(ac, y + rise + th / Math.cos(p) - 0.02, bc); ridge.push(rc);
  // pignons maçonnés (triangle au-dessus des murs d'about)
  const gab = r.gables || [true, true];
  [[a0, gab[0]], [a1, gab[1]]].forEach(([a, on]) => {
    if (!on) return;
    const sh = new THREE.Shape(); sh.moveTo(B0, y); sh.lineTo(B1, y); sh.lineTo(bc, y + rise); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false }); geo.rotateY(-Math.PI / 2); geo.translate(a + t / 2, 0, 0);
    plaster.push(geo);
  });
  // souches de cheminée (coordonnées du plan, converties dans le repère local)
  for (const c of r.chimneys || []) {
    const ca0 = alongX ? c.x0 : -c.z1, ca1 = alongX ? c.x1 : -c.z0, cb0 = alongX ? c.z0 : c.x0, cb1 = alongX ? c.z1 : c.x1;
    const yb = y, top = c.top ?? y + rise + 0.8;
    const st = boxG(ca1 - ca0, top - yb, cb1 - cb0); st.translate((ca0 + ca1) / 2, (top + yb) / 2, (cb0 + cb1) / 2); plaster.push(st);
    const cap = boxG(ca1 - ca0 + 0.1, 0.06, cb1 - cb0 + 0.1); cap.translate((ca0 + ca1) / 2, top + 0.03, (cb0 + cb1) / 2); mortar.push(cap);
  }
  const wm = wallMat(r.wall || '#ece0c8');
  for (const o of [merged(tiles, tileMat(r.tile || '#b8653e')), merged(ridge, tileMat(r.tile || '#b8653e')), merged(gen, plainMat(r.tile || '#b8653e', 0.75)),
    merged(mortar, plainMat(r.wall || '#ece0c8', 0.95)), merged(plaster, wm)]) if (o) g.add(o);
  // gouttières (zinc) le long des égouts
  if (r.gutter !== false) for (const side of [-1, 1]) {
    const gt = new THREE.CylinderGeometry(0.06, 0.06, L - 2 * ovg + t, 12, 1, false, 0, Math.PI); gt.rotateZ(Math.PI / 2); gt.rotateX(Math.PI / 2);
    gt.translate(ac, y - ov * Math.tan(p) + 0.02, bc + side * (s + ov + 0.04)); g.add(mesh(gt, plainMat('#c9ccc8', 0.4)));
    // descentes d'eau aux angles (côtés à pignon) : coude depuis la gouttière, puis tuyau le long du mur jusqu'au sol
    const gy = y - ov * Math.tan(p) - 0.02, bg = side * (s + ov + 0.04), bw = side * (s + 0.06), half = (L - 2 * ovg + t) / 2;
    for (const end of [0, 1]) {
      if (!(r.gables || [true, true])[end]) continue;
      const a = ac + (end ? 1 : -1) * (half - 0.12), dm = plainMat('#c9ccc8', 0.4), pieces = [];
      const v = new THREE.CylinderGeometry(0.04, 0.04, gy - 0.35, 10); v.translate(a, (gy - 0.35) / 2 + 0.05, bc + bw); pieces.push(v);
      const dx = bg - bw, len = Math.hypot(dx, 0.3), e = new THREE.CylinderGeometry(0.04, 0.04, len, 10);
      e.rotateX(Math.atan2(dx, 0.3)); e.translate(a, gy - 0.15, bc + (bg + bw) / 2); pieces.push(e);
      const o = merged(pieces, dm); if (o) g.add(o);
    }
  }
  if (!alongX) g.rotation.y = Math.PI / 2;   // faîtage selon z : construit avec a = -z, b = x ; la rotation ramène (a, b) en (x = b, z = -a)
  return g;
}
