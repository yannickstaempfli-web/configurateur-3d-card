import { select, project, initScene, loadSaved, undo, redo, canUndo, canRedo, exportJSON, load, reset, snapshotPNG, frameAll, startModels, S, on, setLive, settings, entOfItem, setPresent, viewAspect, V, setFree, setRoof, setHD, setForce, hasRoof, updateCutaway, setupCam } from './core.js';
import { initTools, setTool } from './tools.js';
import { initUI, bindHistory, download, toast, openModal, closeModal, openPublish } from './ui.js';
import { loadSample } from './sample.js';
import { initPins } from './pins.js';
import { initPresent, applyLocalRot } from './present.js';
import { connectAuto, onHass, loadUser, saveUser, setWatcher } from './ha.js';

import { preloadTextures } from './textures.js';
import { initMeteo, weatherEntity } from './meteo.js';
import { initReel, setReel, reelAvailable } from './reel.js';
const $ = (s) => document.querySelector(s);
await preloadTextures();   // textures procédurales déjà calculées lors d'une visite précédente (cache IndexedDB)
initScene($('#view'));
initTools($('#view'), $('#labels'));
initUI(); bindHistory(canUndo, canRedo);

$('#b-undo').onclick = undo; $('#b-redo').onclick = redo;
$('#b-sample').onclick = () => { loadSample(); toast('Plan d\'exemple chargé'); };
let armed = 0;
$('#b-new').onclick = (e) => {
  if (!S.walls.length && !S.items.length && !S.floors.length) { reset(); return; }
  if (!armed) { armed = setTimeout(() => { armed = 0; e.target.textContent = 'Nouveau'; }, 3000); e.target.textContent = 'Effacer ? Confirmer'; return; }
  clearTimeout(armed); armed = 0; e.target.textContent = 'Nouveau'; reset(); toast('Nouveau plan');
};
$('#b-save').onclick = () => openModal('Enregistrer le plan', {
  text: exportJSON(), ro: true,
  buttons: [['Copier', 'copy'], ['Télécharger le fichier', () => { download('mon-plan-3d.json', exportJSON()); toast('Fichier téléchargé'); }]],
  note: 'Copie ce texte pour le garder, ou télécharge-le en fichier .json. Le plan est aussi sauvegardé automatiquement dans ce navigateur.',
});
$('#b-load').onclick = () => openModal('Ouvrir un plan', {
  text: '', placeholder: 'Colle ici le contenu d\'un fichier .json…',
  buttons: [['Choisir un fichier…', () => $('#f-load').click()], ['Charger', (t) => { try { load(t.value); closeModal(); toast('Plan chargé'); } catch (err) { toast('Texte invalide'); } }, true]],
});
$('#f-load').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { load(await f.text()); closeModal(); toast('Plan chargé'); } catch (err) { toast('Fichier invalide'); }
  e.target.value = '';
};
$('#b-png').onclick = () => { const a = document.createElement('a'); a.href = snapshotPNG(); a.download = 'plan-3d.png'; a.click(); toast('Capture enregistrée'); };

initPins($('#pins'));
initPresent($('#stage'));
const CFG = window.__CFG || {};
startModels(CFG.models_bases);   // modèles 3D des meubles (facultatif : sans eux, les meubles restent ceux générés par le code)
settings.readonly = !!CFG.readonly;
try { const c = localStorage.getItem('cfg3d-centered'); settings.centered = CFG.centered != null ? !!CFG.centered : c === '1' ? true : c === '0' ? false : null; } catch (e) { settings.centered = CFG.centered != null ? !!CFG.centered : null; }   // vue maison centrée : YAML `centered`, sinon dernier choix du bouton « Centrée », sinon réglage du plan
if (settings.readonly) { document.body.classList.add('ro'); document.documentElement.classList.add('ro'); document.documentElement.dataset.theme = 'light'; }   // pas de thème sombre : l'iframe doit rester transparente
const had = settings.readonly ? false : loadSaved();
if (settings.readonly) {
  if (CFG.plan) { try { load(CFG.plan); applyLocalRot(); } catch (e) { /* plan illisible */ } }
  else { const b = $('#boot'); b.textContent = 'Aucun plan publié : ouvre le configurateur, puis clique sur « Publier ».'; b.dataset.keep = '1'; }
} else if (!had) loadSample();
initMeteo(CFG.weather);
initReel(CFG.reel);
if (settings.readonly) { setPresent(true); startOptions(); }
// réglages de départ de la vue publiée, donnés dans le YAML de la carte : free (3D libre), roof (toit), hd, walls ('hauts' | 'coupes'), mode ('auto' | 'jour' | 'soir') ;
// centered est lu plus haut. Une option absente laisse le comportement habituel (dernier choix mémorisé pour HD et Centrée).
function startOptions() {
  const yes = (v) => v === true || v === 'true' || v === 1 || v === 'on' || v === 'oui';
  if (CFG.hd != null) setHD(yes(CFG.hd));
  if (CFG.roof != null && hasRoof()) setRoof(yes(CFG.roof));
  if (CFG.walls != null) { settings.wallMode = /^coup/.test(String(CFG.walls)) ? 'auto' : 'haut'; updateCutaway(); }
  if (CFG.free != null && yes(CFG.free)) {
    // 3D libre dès l'ouverture : vue plongeante en perspective qui cadre le terrain (au lieu de la vue de dessus du mode maison)
    const xs = S.walls.flatMap((w) => [w.x1, w.x2]), zs = S.walls.flatMap((w) => [w.z1, w.z2]);
    if (xs.length) { const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs); V.tx = (x0 + x1) / 2; V.tz = (z0 + z1) / 2; const e = Math.max(x1 - x0, z1 - z0); V.dist = Math.max(14, 1.3 * e); V.size = Math.max(5, 0.38 * e); }   // size : caméra orthographique, dist : perspective
    V.pol = CFG.pol != null && isFinite(+CFG.pol) ? (+CFG.pol * Math.PI) / 180 : 1.0;   // pol : inclinaison en degrés depuis la verticale
    if (CFG.az != null && isFinite(+CFG.az)) V.az = (+CFG.az * Math.PI) / 180;            // az : côté d'où l'on regarde, en degrés (0 = façade z = max du plan)
    const keep = { dist: V.dist, tx: V.tx, tz: V.tz }; setFree(true); Object.assign(V, keep); setupCam();   // le cadrage calculé ci-dessus prime
  } else if (CFG.free != null) setFree(false);
  const m = { auto: null, jour: 'day', day: 'day', soir: 'night', nuit: 'night', night: 'night' }[String(CFG.mode || '').toLowerCase()];
  setForce(m !== undefined ? m : settings.sun.force);   // rafraîchit aussi la barre de boutons
  if (CFG.start === 'reel' && reelAvailable()) setReel(true);   // ouverture directe sur la vue réelle
}
$('#b-preview').onclick = () => { setTool('select'); select(null); setPresent(true); };
$('#b-publish').onclick = () => openPublish();
if (!settings.readonly) on('persist', (j) => saveUser(j));

// entités surveillées : l'interface n'est prévenue que si l'une d'elles change (voir ha.setHass)
setWatcher(() => {
  const ids = new Set(['sun.sun']); const we = weatherEntity(); if (we) ids.add(we);
  S.openings.forEach((o) => { for (const k of ['ent', 'ent2', 'shutEnt']) if (o[k]) ids.add(o[k]); });
  S.items.forEach((i) => { const e = entOfItem(i); if (e) ids.add(e); if (i.visEnt) ids.add(i.visEnt); });
  S.markers.forEach((m) => { if (m.ent) ids.add(m.ent); });
  S.lights.forEach((l) => { if (l.ent) ids.add(l.ent); });
  return ids;
});

// Home Assistant : plan enregistré pour l'utilisateur, mode maison actif par défaut
let first = true;
onHass(async () => {
  if (!first) return; first = false;
  const u = settings.readonly ? null : await loadUser();
  if (u && u.plan) { try { load(u.plan); } catch (e) { /* plan illisible */ } }
  else if (!had && !settings.readonly) loadSample();
  setLive(true);
});
connectAuto();
setTool('select');
if (!(settings.readonly && settings.free)) frameAll();   // vue publiée ouverte en 3D libre (option free) : cadrage de startOptions conservé
requestAnimationFrame(() => requestAnimationFrame(() => { const hide = document.getElementById('cfg-ro-hide'); if (hide) hide.remove(); const b = $('#boot'); if (b && !b.dataset.keep) { b.classList.add('gone'); setTimeout(() => b.remove(), 500); } }));
// utile à la carte Home Assistant : rapport hauteur / largeur de la vue maison (pour choisir la hauteur de l'iframe)
window.__aspect = () => (settings.cfg ? 99 : viewAspect());   // en mode Configurer le cadre prend toute la hauteur disponible
window.__plan = {   // pratique pour déboguer depuis la console
  S, settings, toScreen: (x, z, y = 0) => { const p = project(x, y, z), r = $('#view').getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; },
};
