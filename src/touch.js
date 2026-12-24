// Contrôles tactiles mobile (joystick multi-touch + caméra au glisser + boutons d'action)
import { PROJ_TYPES } from './sim.js';

export function setupTouchControls(app) {
  if (!app.touchMode) return;
  document.body.classList.add('touch-mode');

  const el = (id) => document.getElementById(id);
  const tc = el('touch-controls');
  if (!tc) return;

  app.touchMove = { f: 0, r: 0, sprint: false };
  app._camTouchActive = false;

  // Libellé sensibilité adapté au tactile
  const sensInput = el('opt-sens');
  if (sensInput && sensInput.parentElement) {
    const first = sensInput.parentElement.firstChild;
    if (first && first.nodeType === 3) first.textContent = 'Sensibilité caméra ';
  }

  // Bouton d'orientation non bloquant : fermer définitivement pour la session
  let rotateDismissed = false;
  const closeRot = el('rotate-hint-close');
  if (closeRot) closeRot.addEventListener('click', () => {
    rotateDismissed = true;
    el('rotate-hint').classList.add('hidden');
  });

  // --- JOYSTICK GAUCHE (multi-touch via touch.identifier) ---
  const zone = el('tstick-zone');
  const base = el('tstick-base');
  const knob = el('tstick-knob');
  let joyId = null;

  function updateJoyFrom(clientX, clientY) {
    const r = base.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const maxR = r.width * 0.42;
    let dx = clientX - cx, dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) { dx = dx / dist * maxR; dy = dy / dist * maxR; }
    knob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    const nx = dx / maxR, ny = dy / maxR;
    const mag = Math.min(1, Math.hypot(nx, ny));
    app.touchMove.f = -ny;
    app.touchMove.r = nx;
    app.touchMove.sprint = mag > 0.62;
    zone.classList.add('engaged');
  }

  function resetJoy() {
    joyId = null;
    app.touchMove.f = 0; app.touchMove.r = 0; app.touchMove.sprint = false;
    knob.style.transform = 'translate(0px, 0px)';
    zone.classList.remove('engaged');
  }

  zone.addEventListener('touchstart', (e) => {
    e.preventDefault(); e.stopPropagation();
    app.audio.unlock();
    if (joyId === null) {
      const t = e.changedTouches[0];
      joyId = t.identifier;
      updateJoyFrom(t.clientX, t.clientY);
    }
  }, { passive: false });

  window.addEventListener('touchmove', (e) => {
    if (joyId !== null) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === joyId) { updateJoyFrom(t.clientX, t.clientY); e.preventDefault(); }
      }
    }
    if (camId !== null) {
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === camId) {
          const dx = t.clientX - camLast.x, dy = t.clientY - camLast.y;
          camLast.x = t.clientX; camLast.y = t.clientY;
          app.camYaw -= dx * 0.0062 * app.sens;
          app.camPitch = Math.max(-0.22, Math.min(0.65, app.camPitch + dy * 0.0042 * app.sens));
          e.preventDefault();
        }
      }
    }
  }, { passive: false });

  function onTouchEnd(e) {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const id = e.changedTouches[i].identifier;
      if (id === joyId) resetJoy();
      if (id === camId) { camId = null; app._camTouchActive = false; }
    }
  }
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true });

  // --- CAMÉRA AU GLISSER SUR LE CANVAS (hors joystick et boutons) ---
  let camId = null, camLast = { x: 0, y: 0 };
  app.canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    app.audio.unlock();
    if (app.mode !== 'play') return;
    if (camId === null) {
      const t = e.changedTouches[0];
      camId = t.identifier;
      camLast.x = t.clientX; camLast.y = t.clientY;
      app._camTouchActive = true;
    }
  }, { passive: false });

  // --- BOUTONS D'ACTION (déclenchement immédiat au toucher, sans clic souris synthétique) ---
  function bindAction(id, fn) {
    const btn = el(id);
    if (!btn) return;
    btn.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      app.audio.unlock();
      btn.classList.add('active-tap');
      setTimeout(() => btn.classList.remove('active-tap'), 130);
      fn();
    }, { passive: false });
  }

  function touchThrow() {
    if (app.mode !== 'play' || app.sim.paused) return;
    const key = app.sim.state.selectedProj;
    const cfg = PROJ_TYPES[key];
    if (!cfg) return;
    const aim = app.computeAimPoint(cfg.range);
    app.sim.faceYaw(Math.atan2(aim.x - app.sim.player.x, aim.z - app.sim.player.z));
    app.sim.throwProjectile(key, aim.x, aim.z);
  }

  bindAction('touch-btn-throw', touchThrow);
  bindAction('touch-btn-dodge', () => { if (app.mode === 'play' && !app.sim.paused) app.sim.dodge(); });
  bindAction('touch-btn-cry', () => { if (app.mode === 'play' && !app.sim.paused) app.sim.qteKey(); });
  bindAction('touch-btn-act', () => { if (app.mode === 'play' && !app.sim.paused) app.sim.interact(); });
  bindAction('touch-btn-pause', () => app.handleEscape());
  bindAction('touch-btn-bag', () => { if (app.mode === 'play') app.toggleInventory(); });
  bindAction('touch-btn-fs', () => { app.toggleFullscreen(); });

  // Tap directement sur les anneaux du QTE
  const qteBox = el('qte-box');
  if (qteBox) qteBox.addEventListener('touchstart', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (app.mode === 'play' && !app.sim.paused) app.sim.qteKey();
  }, { passive: false });

  // Synchronisation périodique de l'affichage tactile (visible uniquement en jeu)
  function sync() {
    const mm = el('map-modal'), im = el('inv-modal'), cm = el('choice-modal');
    const modal = (mm && !mm.classList.contains('hidden')) || (im && !im.classList.contains('hidden')) || (cm && !cm.classList.contains('hidden'));
    const inPlay = app.mode === 'play' && !modal;
    tc.classList.toggle('hidden', !inPlay);
    if (!inPlay) resetJoy();
    const hint = el('rotate-hint');
    if (hint) hint.classList.add('hidden');
  }
  sync();
  setInterval(sync, 120);
}
