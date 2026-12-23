// Éléments d'architecture et de jardin ajoutés pour reproduire fidèlement une maison réelle : barbecue maçonné avec cheminée, banquette de jardin en teck. Même repère que catalog.js : origine au sol au centre, +x largeur, +z face avant.
import * as THREE from 'three';

export function registerMaison(reg) {
  // ---------- barbecue maçonné : corps enduit, hotte à cheminée en briques, plans de travail en pierre ----------
  // construit à partir des cotes (en plan : x vers l'est, y vers le nord) de la maison d'origine ; face avant (+z) = ouest du plan d'origine.
  reg('bbq_maconne', 'Extérieur', 'Barbecue maçonné avec cheminée', 2.16, 2.58, 3.4, 2490, [['Enduit', '#f1ece2'], ['Pierre', '#8e5a42']], (g, p, K) => {
    const cx = 7.59, cy = 9.2, sx = p.w / 2.16, sz = p.d / 2.58;   // x local = nord du plan d'origine (2,16 m), z local = ouest (2,58 m)
    const B = (x0, y0, x1, y1, z0, z1, mt, par) => K.box((y1 - y0) * sx, (z1 - z0) * (p.h / 3.4), (x1 - x0) * sz, mt, -((y0 + y1) / 2 - cy) * sx, ((z0 + z1) / 2) * (p.h / 3.4), (cx - (x0 + x1) / 2) * sz, par);
    const body = K.m(p.c1, { r: 1, map: 'crepi' }), stone = K.m(p.c2, { r: 0.9, map: 'stonewall' }), brick = K.m('#b86a48', { r: 1, map: 'brique' }),
      chim = K.m('#8a7a62', { r: 1, map: 'stonewall' }), dark = K.m('#1e1b19', { r: 1 }), blk = K.m('#151516', { r: 0.5, m: 0.3 }), steel = K.m('#c5c9cc', { r: 0.25, m: 0.8 });
    B(6.45, 8.2, 7.3, 10.2, 0, 1.9, body);
    const hood = B(6.3, 8.12, 7.45, 10.28, 1.95, 2.02, brick); hood.rotation.x = -0.2; hood.position.y = 2.02 * (p.h / 3.4);
    B(6.67, 8.25, 7.08, 8.63, 1.6, 3.3, chim); B(6.63, 8.21, 7.12, 8.67, 3.3, 3.37, stone);
    B(6.435, 8.92, 6.45, 9.68, 0.92, 1.48, dark); B(6.3, 8.88, 6.45, 9.72, 0.87, 0.92, stone);
    for (let y = 8.98; y < 9.64; y += 0.08) B(6.43, y - 0.006, 6.445, y + 0.006, 1, 1.02, steel);
    B(6.43, 8.32, 6.45, 8.78, 0.22, 0.92, blk); B(6.415, 8.7, 6.43, 8.74, 0.52, 0.64, steel);
    B(7.3, 9.05, 7.315, 9.85, 0.35, 0.95, dark);
    B(7.3, 9.95, 8.85, 10.2, 0, 1.02, body); B(7.28, 9.92, 8.88, 10.23, 1.02, 1.1, stone);
    B(8.6, 8.95, 8.85, 9.95, 0, 1.02, body); B(8.57, 8.92, 8.88, 9.95, 1.02, 1.1, stone);
  }, { fin: null, lock: false });

  // ---------- barbecue adossé à un pignon : foyer voûté en briques sur un socle enduit (niche à bois en arc dessous), conduit de cheminée
  // dans l'axe du foyer (arrêté à la hauteur du mur par défaut, 2,50 m), abri à bois couvert de tuiles canal. Dos (-z) contre le mur ; de gauche à droite : barbecue surmonté du conduit, abri.
  reg('bbq_brique', 'Extérieur', 'Barbecue maçonné adossé (foyer voûté, conduit, abri à bois)', 2.7, 0.75, 2.5, 1890, [['Enduit', '#e6d9bf'], ['Brique', '#c98d5a']], (g, p, K) => {
    const sx = p.w / 2.7, sy = 1, sz = p.d / 0.75, Bk = -0.375, F = 0.375, H = Math.max(2.2, p.h);   // la hauteur (p.h) règle seulement le haut du conduit
    const crepi = K.m(p.c1, { r: 1, map: 'crepi' }), brick = K.m(p.c2, { r: 0.95, map: 'brique' }), dark = K.m('#2b2420', { r: 1 }),
      soot = K.m('#3a302a', { r: 1, map: 'brique' }), tile = K.m('#b8653e', { r: 0.75 }), tile2 = K.m('#a9573a', { r: 0.8 });
    // pavé (x0..x1, y0..y1, z0..z1) en cotes nominales, mis à l'échelle de l'objet
    const B = (x0, x1, y0, y1, z0, z1, mt) => K.box((x1 - x0) * sx, (y1 - y0) * sy, (z1 - z0) * sz, mt, (x0 + x1) / 2 * sx, (y0 + y1) / 2 * sy, (z0 + z1) / 2 * sz);
    // forme dessinée dans le plan x-y, extrudée de z0 à z1
    const E = (shape, z0, z1, mt) => { const ge = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 20 }); ge.translate(0, 0, z0); ge.scale(sx, sy, sz); const o = new THREE.Mesh(ge, mt); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    // remplissage au-dessus d'un arc : rectangle (cx ± r, ys → yt) moins le demi-cercle de rayon r
    const archFill = (cx, r, ys, yt) => { const s = new THREE.Shape(); s.moveTo(cx - r, ys); s.lineTo(cx - r, yt); s.lineTo(cx + r, yt); s.lineTo(cx + r, ys); s.absarc(cx, ys, r, 0, Math.PI, false); return s; };
    const L = -1.35, R = -0.30, cx = (L + R) / 2, zb = F - 0.5;   // barbecue : 1,05 m de large, niches profondes de 50 cm
    B(L, R, 0, 1.95, Bk, zb, crepi);                                    // fond plein
    B(L, R, 0, 0.12, zb, F, crepi);                                     // soubassement
    const rn = 0.31, yn = 0.38;                                         // niche à bois en arc
    B(L, cx - rn, 0.12, 0.78, zb, F, crepi); B(cx + rn, R, 0.12, 0.78, zb, F, crepi); E(archFill(cx, rn, yn, 0.78), zb, F, crepi);
    B(L - 0.06, R + 0.06, 0.78, 0.86, Bk, F + 0.08, brick);             // tablette en briques
    const rf = 0.28, yf = 1.12;                                         // foyer voûté
    B(L, cx - rf, 0.86, 1.55, zb, F, crepi); B(cx + rf, R, 0.86, 1.55, zb, F, crepi); E(archFill(cx, rf, yf, 1.55), zb, F, crepi);
    B(cx - rf, cx + rf, 0.86, 1.40, zb, zb + 0.01, soot);               // fond du foyer noirci
    B(cx - rf, cx + rf, 0.86, 0.87, zb, F, dark);                       // sole
    const ring = new THREE.Shape(); ring.moveTo(cx + rf + 0.12, yf); ring.absarc(cx, yf, rf + 0.12, 0, Math.PI, false); ring.lineTo(cx - rf, yf); ring.absarc(cx, yf, rf, Math.PI, 0, true); ring.closePath();
    E(ring, F, F + 0.05, brick);                                        // arc de briques en saillie
    B(cx - rf - 0.12, cx - rf, 0.86, yf, F, F + 0.05, brick); B(cx + rf, cx + rf + 0.12, 0.86, yf, F, F + 0.05, brick);   // jambages
    B(L, R, 1.55, 1.95, zb, F, crepi);                                  // corps au-dessus du foyer
    // hotte qui se resserre en conduit, dans l'axe du foyer, puis conduit jusqu'au-dessus du toit et son chapeau
    const hw = 0.35, yh = Math.min(2.9, H - 0.35), hood = new THREE.Shape(); hood.moveTo(L, 1.95); hood.lineTo(R, 1.95); hood.lineTo(cx + hw, yh); hood.lineTo(cx - hw, yh); hood.closePath();
    E(hood, Bk, F - 0.06, crepi);
    B(cx - hw, cx + hw, yh, H - 0.1, Bk, 0.225, crepi);
    B(cx - hw - 0.06, cx + hw + 0.06, H - 0.1, H - 0.02, Bk - 0.02, 0.285, crepi);
    for (const x of [cx - 0.17, cx + 0.17]) B(x - 0.08, x + 0.08, H - 0.02, H, Bk + 0.12, 0.13, dark);
    // abri à bois, plus large que le barbecue : fond enduit, pilier maçonné, toit de tuiles canal légèrement incliné vers l'avant
    const A0 = R, A1 = 1.35;
    B(A0, A1 - 0.30, 0, 1.30, Bk, Bk + 0.03, crepi);
    B(A1 - 0.30, A1, 0, 1.30, Bk, F, crepi);
    const rw = A1 - A0 + 0.06, roof = K.piv((A0 + A1) / 2 * sx, 1.33 * sy, 0.01 * sz); roof.rotation.x = 0.12;
    K.box(rw * sx, 0.04 * sy, (F - Bk + 0.14) * sz, tile2, 0, 0, 0, roof);
    for (let x = -rw / 2 + 0.06, i = 0; x <= rw / 2 - 0.05; x += 0.115, i++) { const c = K.cyl(0.05 * sx, 0.05 * sx, (F - Bk + 0.16) * sz, i % 2 ? tile2 : tile, x * sx, 0.04 * sy, 0, roof, 10); c.rotation.x = Math.PI / 2; c.scale.z = 0.55; }
  }, { fin: null, lock: false });

  // ---------- banquette de jardin : cadre teck, assise et dossier en coussins. Dossier côté -z ----------
  reg('banquette_jardin', 'Extérieur', 'Banquette de jardin en teck', 2.0, 0.75, 0.78, 590, [['Teck', '#9c6a3a'], ['Coussins', '#b3b6b9']], (g, p, K) => {
    const { w, d } = p, teak = K.m(p.c1, { r: 0.7, map: 'bois' }), cu = K.m(p.c2, { r: 0.95 });
    K.box(w, 0.18, d, teak, 0, 0.21, 0);
    K.box(w - 0.06, 0.14, d - 0.06, cu, 0, 0.37, 0.0);
    K.box(w - 0.06, 0.34, 0.2, cu, 0, 0.61, -d / 2 + 0.13);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) K.box(0.05, 0.12, 0.05, teak, sx * (w / 2 - 0.03), 0.06, sz * (d / 2 - 0.03));
  }, { fin: null });

  // ---------- portail coulissant : vantail à lames verticales dans un cadre alu, sur rail au sol ; il glisse vers +x (à droite vu de l'avant)
  // sur toute sa largeur. Animation : 0 = fermé, 1 = ouvert (entité cover, binary_sensor ou interrupteur liée au meuble).
  reg('portail_coulissant', 'Extérieur', 'Portail coulissant', 3.8, 0.08, 1.5, 1490, [['Portail', '#f4f4f2']], (g, p, K) => {
    const { w, h } = p, alu = K.m(p.c1, { r: 0.45, m: 0.3 }), rail = K.m('#6d7075', { r: 0.5, m: 0.6 }), dark = K.m('#2a2c2f', { r: 0.6 });
    K.box(w * 2, 0.03, 0.06, rail, w / 2, 0.015, 0);                       // rail au sol sur toute la course
    const pv = K.piv(0, 0, 0);
    const F = 0.06, Y0 = 0.06;                                              // cadre, garde au sol (galets)
    K.box(w, F, F, alu, 0, Y0 + F / 2, 0, pv); K.box(w, F, F, alu, 0, h - F / 2, 0, pv);
    for (const sx of [-1, 1]) K.box(F, h - Y0, F, alu, sx * (w / 2 - F / 2), Y0 + (h - Y0) / 2, 0, pv);
    const n = Math.max(6, Math.round((w - 2 * F) / 0.12)), lw = (w - 2 * F) / n;
    for (let i = 0; i < n; i++) K.box(lw - 0.012, h - Y0 - 2 * F, 0.025, alu, -w / 2 + F + (i + 0.5) * lw, Y0 + h / 2 - Y0 / 2, 0, pv);
    for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) K.box(0.1, 0.06, 0.05, dark, x, 0.04, 0, pv);   // galets
    K.add(pv, { slide: [w - 0.1, 0, 0] });
  }, { fin: null, anim: 'Ouvrir / fermer' });

  // ---------- claustra composite : lames horizontales serrées entre deux poteaux alu (panneau de clôture moderne)
  reg('claustra', 'Extérieur', 'Claustra (panneau à lames horizontales)', 1.8, 0.05, 1.8, 189, [['Lames', '#55595e'], ['Poteaux', '#3d4045']], (g, p, K) => {
    const { w, h } = p, lm = K.m(p.c1, { r: 0.72, map: 'bois' }), pm = K.m(p.c2 || '#3d4045', { r: 0.45, m: 0.35 });
    const P = 0.07, n = Math.max(4, Math.round((h - 0.05) / 0.145)), lh = (h - 0.05) / n;
    for (let i = 0; i < n; i++) K.box(w - P, lh - 0.012, 0.022, lm, 0, 0.03 + (i + 0.5) * lh, 0);
    for (const sx of [-1, 1]) K.box(P, h + 0.02, P, pm, sx * (w / 2 - P / 2), (h + 0.02) / 2, 0);
    K.box(w - P, 0.03, 0.03, pm, 0, h - 0.005, 0);   // couvertine
  }, { fin: null });
}
