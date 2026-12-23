// Ciel physique et éclairage d'ambiance de la vue extérieure (vue maison avec toit) : ciel de diffusion atmosphérique (Sky de three.js)
// placé selon le soleil réel, et carte d'environnement tirée de ce ciel et d'un sol vert-gris : les murs, le toit et les vitres reçoivent
// la lumière bleutée du ciel et le rebond du jardin, comme sur une photo, au lieu de l'éclairage de studio de l'éditeur.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

let sky = null, envScene = null, envSky = null, envGround = null, pm = null, rt = null, key = '';

export function skyMesh(scene) {
  if (sky) return sky;
  sky = new Sky(); sky.scale.setScalar(170); sky.visible = false; sky.renderOrder = -2;
  sky.material.depthWrite = false; sky.frustumCulled = false; scene.add(sky);
  return sky;
}
// réglage du ciel : direction du soleil (vecteur unitaire), couverture nuageuse 0..1, brouillard 0..1
function tune(u, dir, c, fog) {
  u.turbidity.value = 3.2 + 9 * c + 8 * fog; u.rayleigh.value = Math.max(0.25, 1.6 - 1.2 * c); u.mieCoefficient.value = 0.004 + 0.02 * c + 0.05 * fog; u.mieDirectionalG.value = 0.78;
  u.sunPosition.value.copy(dir).multiplyScalar(1000);
}
export function updateSky(dir, c = 0, fog = 0) {
  if (!sky || !dir) return;
  tune(sky.material.uniforms, dir, c, fog);
}
// carte d'environnement (recalculée seulement quand le soleil a bougé d'au moins ~1° ou que la météo change)
export function skyEnvironment(renderer, dir, c = 0, fog = 0, groundColor = '#6f7d58') {
  if (!dir) return null;
  const k = [dir.x, dir.y, dir.z].map((v) => v.toFixed(2)).join() + '|' + c.toFixed(2) + '|' + fog.toFixed(2) + '|' + groundColor;
  if (k === key && rt) return rt.texture;
  key = k;
  if (!envScene) {
    envScene = new THREE.Scene(); envSky = new Sky(); envSky.scale.setScalar(100); envScene.add(envSky);
    envGround = new THREE.Mesh(new THREE.CircleGeometry(90, 32), new THREE.MeshBasicMaterial({ color: groundColor })); envGround.rotation.x = -Math.PI / 2; envGround.position.y = -1; envScene.add(envGround);
    pm = new THREE.PMREMGenerator(renderer);
  }
  tune(envSky.material.uniforms, dir, c, fog);
  // sol : couleur du jardin, éclairée par le soleil (plus sombre quand il est bas ou voilé)
  const lum = Math.max(0.04, Math.min(1, dir.y * 1.6)) * (1 - 0.55 * c);
  envGround.material.color.set(groundColor).multiplyScalar(0.35 + 1.4 * lum);
  const old = rt; rt = pm.fromScene(envScene, 0, 0.1, 400); if (old) old.dispose();
  return rt.texture;
}
