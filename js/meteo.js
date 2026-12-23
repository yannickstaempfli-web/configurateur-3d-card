// Météo en direct dans la vue maison : l'entité weather.* de Home Assistant règle le ciel (soleil voilé, gris), le brouillard
// et fait tomber la pluie ou la neige autour de la maison. Seulement en mode « Auto » (les boutons Jour / Soir montrent un temps idéal).
// Option YAML de la carte : weather: weather.xxx (par défaut la première entité weather trouvée), weather: false pour désactiver.
import * as THREE from 'three';
import { R, V, settings, invalidate, on, setWeather, isPhoto } from './core.js';
import { hass, stateOf, onHass } from './ha.js';

// c : couverture nuageuse, fog : brouillard, rain / snow : intensité des précipitations, flash : orage
const KIND = {
  sunny: {}, 'clear-night': {}, windy: { c: 0.25 }, 'windy-variant': { c: 0.55 }, partlycloudy: { c: 0.4 }, cloudy: { c: 0.85 }, exceptional: { c: 0.6 },
  fog: { c: 0.9, fog: 1 }, rainy: { c: 0.95, rain: 0.5 }, pouring: { c: 1, rain: 1 }, hail: { c: 0.95, rain: 0.8 },
  'lightning-rainy': { c: 1, rain: 0.8, flash: 1 }, lightning: { c: 0.9, flash: 1 }, snowy: { c: 0.9, snow: 0.7 }, 'snowy-rainy': { c: 0.95, rain: 0.4, snow: 0.4 },
};
let opt = null, ent = null, cur = '', rain = null, snow = null, raf = 0, last = 0, nextFlash = 0, flashT = 0;

export const weatherEntity = () => ent;
export function initMeteo(o) {
  opt = o;
  onHass(update); on('force', update); on('present', update);
}
function pick() {
  if (opt === false || opt === 'false' || opt === 'off') return null;
  if (typeof opt === 'string' && opt.startsWith('weather.')) return opt;
  const h = hass(); if (!h) return null;
  return Object.keys(h.states).find((k) => k.startsWith('weather.')) || null;
}
function update() {
  ent = pick();
  const st = ent ? stateOf(ent) : null, live = settings.present && !settings.sun.force;
  const k = live && st ? KIND[st.state] || {} : {}, key = JSON.stringify(k);
  if (key === cur) return; cur = key;
  setWeather(Object.keys(k).length ? k : null);
  setPrecip(rainSys(), k.rain || 0, 'rain'); setPrecip(snowSys(), k.snow || 0, 'snow');
  nextFlash = k.flash ? performance.now() + 4000 : 0;
  if ((k.rain || k.snow || k.flash) && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
}

// ---- pluie : traits fins qui tombent vite ; neige : flocons lents qui ondulent. Volume de 44 × 14 × 44 m qui suit la vue ----
const SX = 44, SY = 14, N_RAIN = 5000, N_SNOW = 3000;
function rainSys() {
  if (rain) return rain;
  const pos = new Float32Array(N_RAIN * 6), seed = new Float32Array(N_RAIN * 3);
  for (let i = 0; i < N_RAIN; i++) { seed[i * 3] = Math.random() * SX - SX / 2; seed[i * 3 + 1] = Math.random() * SY; seed[i * 3 + 2] = Math.random() * SX - SX / 2; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.LineBasicMaterial({ color: '#b9c6d3', transparent: true, opacity: 0.5, depthWrite: false });
  rain = new THREE.LineSegments(g, m); rain.frustumCulled = false; rain.renderOrder = 4; rain.visible = false; rain.userData = { seed, n: 0 };
  R.scene.add(rain); return rain;
}
function snowSys() {
  if (snow) return snow;
  const pos = new Float32Array(N_SNOW * 3), seed = new Float32Array(N_SNOW * 3);
  for (let i = 0; i < N_SNOW; i++) { seed[i * 3] = Math.random() * SX - SX / 2; seed[i * 3 + 1] = Math.random() * SY; seed[i * 3 + 2] = Math.random() * SX - SX / 2; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: '#ffffff', size: 0.12, transparent: true, opacity: 0.95, depthWrite: false });
  snow = new THREE.Points(g, m); snow.frustumCulled = false; snow.renderOrder = 4; snow.visible = false; snow.userData = { seed, n: 0 };
  R.scene.add(snow); return snow;
}
function setPrecip(o, k, kind) {
  const n = Math.round((kind === 'rain' ? N_RAIN : N_SNOW) * k);
  o.userData.n = n; o.visible = n > 0; o.geometry.setDrawRange(0, kind === 'rain' ? n * 2 : n); invalidate(false);
}
function tick(t) {
  raf = 0;
  const dt = Math.min(0.1, (t - last) / 1000); last = t;
  const show = settings.present && !isPhoto();
  let any = false;
  if (rain && rain.userData.n) {
    any = true; rain.visible = show;
    const { seed, n } = rain.userData, p = rain.geometry.attributes.position.array, L = 0.45, wx = 0.06;
    for (let i = 0; i < n; i++) {
      let y = seed[i * 3 + 1] - 11 * dt; if (y < 0) y += SY; seed[i * 3 + 1] = y;
      const x = V.tx + seed[i * 3], z = V.tz + seed[i * 3 + 2], j = i * 6;
      p[j] = x; p[j + 1] = y; p[j + 2] = z; p[j + 3] = x + wx; p[j + 4] = y + L; p[j + 5] = z;
    }
    rain.geometry.attributes.position.needsUpdate = true;
  }
  if (snow && snow.userData.n) {
    any = true; snow.visible = show;
    const { seed, n } = snow.userData, p = snow.geometry.attributes.position.array, tt = t / 1000;
    for (let i = 0; i < n; i++) {
      let y = seed[i * 3 + 1] - 0.9 * dt; if (y < 0) y += SY; seed[i * 3 + 1] = y;
      p[i * 3] = V.tx + seed[i * 3] + 0.25 * Math.sin(tt * 0.8 + i); p[i * 3 + 1] = y; p[i * 3 + 2] = V.tz + seed[i * 3 + 2] + 0.25 * Math.cos(tt * 0.7 + i * 1.3);
    }
    snow.geometry.attributes.position.needsUpdate = true;
  }
  // orage : éclair bref de temps en temps
  if (nextFlash) {
    any = true;
    if (t > nextFlash) { flashT = t; nextFlash = t + 6000 + Math.random() * 12000; }
    const f = flashT && t - flashT < 180 ? 1 - (t - flashT) / 180 : 0;
    if (R.hemi) { R.hemi.userData.base ??= R.hemi.intensity; if (f > 0) R.hemi.intensity = R.hemi.userData.base * (1 + 3 * f); else if (R.hemi.userData.base != null) { R.hemi.intensity = R.hemi.userData.base; R.hemi.userData.base = null; } }
  }
  if (any) { if (show) invalidate(false); raf = requestAnimationFrame(tick); }
}
