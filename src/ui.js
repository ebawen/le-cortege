// UI — écrans, HUD minimaliste (anti-surcharge), jauges de vie projetées, choix moraux, inventaire.
import { CAMPAIGN, CHOICE_FX } from './campaign.js';
export class UIManager {
  constructor(callbacks) {
    this.cb = callbacks; // { onPlay, onContinue, onOptions, onCredits, onBackOptions, onBackCredits, onResume, onPause, onQuit, onCheckpoint, onReplay, onChoose, onSelectProj, onUse }
    this.el = (id) => document.getElementById(id);
    this.screens = ['screen-loader', 'screen-title', 'screen-options', 'screen-credits', 'screen-transition', 'screen-pause', 'screen-gameover', 'screen-ending', 'screen-howto'];
    this.mode = 'loader';
    this.prevScreen = 'title';
    this._lastHudAt = 0;
    this._flashHp = 100;
    this.hpCanvas = this.el('hp-bars-canvas');
    this._hpCtx = this.hpCanvas && this.hpCanvas.getContext ? this.hpCanvas.getContext('2d') : null;
    this._hpW = 0; this._hpH = 0;
    this._wire();
  }

  _wire() {
    const e = this.el.bind(this);
    e('btn-play').onclick = () => this.cb.onPlay && this.cb.onPlay();
    e('btn-options').onclick = () => { this.prevScreen = this.mode === 'pause' ? 'pause' : 'title'; this.cb.onOptions && this.cb.onOptions(); };
    e('btn-credits').onclick = () => { this.prevScreen = 'title'; this.cb.onCredits && this.cb.onCredits(); };
    e('btn-options-back').onclick = () => this.cb.onBackOptions && this.cb.onBackOptions(this.prevScreen);
    e('btn-credits-back').onclick = () => this.cb.onBackCredits && this.cb.onBackCredits();
    e('btn-continue').onclick = () => this.cb.onContinue && this.cb.onContinue();
    e('btn-resume').onclick = () => this.cb.onResume && this.cb.onResume();
    const bp = e('btn-hud-pause');
    if (bp) bp.onclick = (ev) => { ev.stopPropagation(); this.cb.onPause && this.cb.onPause(); };
    e('btn-pause-options').onclick = () => { this.prevScreen = 'pause'; this.cb.onOptions && this.cb.onOptions(); };
    e('btn-howto').onclick = () => this.cb.onOpenHowto && this.cb.onOpenHowto();
    e('btn-pause-howto').onclick = () => this.cb.onOpenHowto && this.cb.onOpenHowto();
    e('btn-howto-back').onclick = () => this.cb.onCloseHowto && this.cb.onCloseHowto();
    const bht = e('btn-howto-top'); if (bht) bht.onclick = () => this.cb.onCloseHowto && this.cb.onCloseHowto();
    const bfs = e('btn-pause-fs'); if (bfs) bfs.onclick = () => this.cb.onToggleFullscreen && this.cb.onToggleFullscreen();
    const syncFs = () => {
      const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
      const btnT = e('touch-btn-fs'); if (btnT) { btnT.classList.toggle('is-active', isFs); btnT.title = isFs ? 'Quitter le plein écran' : 'Plein écran'; }
      if (bfs) bfs.textContent = isFs ? 'Quitter le plein écran' : 'Plein écran';
    };
    this.syncFsLabels = syncFs;
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    e('btn-close-map').onclick = () => this.cb.onToggleMap && this.cb.onToggleMap(false);
    e('btn-close-map-bottom').onclick = () => this.cb.onToggleMap && this.cb.onToggleMap(false);
    const mb = e('minimap-box');
    if (mb) {
      mb.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      mb.addEventListener('mousedown', (ev) => ev.stopPropagation());
      mb.addEventListener('touchstart', (ev) => ev.stopPropagation(), { passive: true });
      mb.onclick = (ev) => { ev.stopPropagation(); this.cb.onToggleMap && this.cb.onToggleMap(true); };
    }
    e('btn-quit').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('btn-checkpoint').onclick = () => this.cb.onCheckpoint && this.cb.onCheckpoint();
    e('btn-go-title').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('btn-replay').onclick = () => this.cb.onReplay && this.cb.onReplay();
    e('btn-end-title').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('choice-btn-a').onclick = () => this.cb.onChoose && this.cb.onChoose('A');
    e('choice-btn-b').onclick = () => this.cb.onChoose && this.cb.onChoose('B');
    e('btn-close-inv').onclick = () => { if (this.cb.onToggleInventory) this.cb.onToggleInventory(false); else this.closeInventory(); };

    document.querySelectorAll('.inv-slot').forEach(b => {
      b.onclick = (ev) => { ev.stopPropagation(); this.cb.onSelectProj && this.cb.onSelectProj(b.dataset.proj); };
    });
    e('btn-mask').onclick = () => this.cb.onUse && this.cb.onUse('mask');
    e('btn-serum').onclick = () => this.cb.onUse && this.cb.onUse('serum');
    e('btn-bandage').onclick = () => this.cb.onUse && this.cb.onUse('bandage');
    e('btn-barricade').onclick = () => this.cb.onUse && this.cb.onUse('barricade');

    e('opt-master').oninput = (ev) => { const lbl = document.getElementById('val-master'); if (lbl) lbl.textContent = Math.round(parseFloat(ev.target.value) * 100) + '%'; this.cb.onOptionChange && this.cb.onOptionChange('master', parseFloat(ev.target.value)); };
    e('opt-voice').oninput = (ev) => { const lbl = document.getElementById('val-voice'); if (lbl) lbl.textContent = Math.round(parseFloat(ev.target.value) * 100) + '%'; this.cb.onOptionChange && this.cb.onOptionChange('voice', parseFloat(ev.target.value)); };
    e('opt-music').oninput = (ev) => { const lbl = document.getElementById('val-music'); if (lbl) lbl.textContent = Math.round(parseFloat(ev.target.value) * 100) + '%'; this.cb.onOptionChange && this.cb.onOptionChange('music', parseFloat(ev.target.value)); };
    e('opt-sens').oninput = (ev) => this.cb.onOptionChange && this.cb.onOptionChange('sens', parseFloat(ev.target.value));
    e('opt-shadows').onchange = (ev) => this.cb.onOptionChange && this.cb.onOptionChange('shadows', ev.target.checked);
  }

  show(name) {
    for (const id of this.screens) this.el(id).classList.add('hidden');
    this.mode = name;
    if (name === 'title') this.el('screen-title').classList.remove('hidden');
    else if (name === 'loader') this.el('screen-loader').classList.remove('hidden');
    else if (name === 'transition') this.el('screen-transition').classList.remove('hidden');
    else if (name === 'pause') this.el('screen-pause').classList.remove('hidden');
    else if (name === 'options') this.el('screen-options').classList.remove('hidden');
    else if (name === 'credits') this.el('screen-credits').classList.remove('hidden');
    else if (name === 'howto') this.el('screen-howto').classList.remove('hidden');
    else if (name === 'gameover') this.el('screen-gameover').classList.remove('hidden');
    else if (name === 'ending') this.el('screen-ending').classList.remove('hidden');
    // HUD et overlays uniquement pendant le jeu actif (jamais sur titre, pause ou transitions)
    const playing = name === 'play';
    this.el('hud').classList.toggle('hidden', !playing);
    const tc = this.el('touch-controls'); if (tc) tc.classList.toggle('hidden', !(playing && document.body.classList.contains('touch-mode')));
    const mmb = this.el('minimap-box'); if (mmb) mmb.classList.toggle('hidden', !playing || (this._simEnded));
    const bp = this.el('btn-hud-pause');
    if (bp) bp.classList.toggle('hidden', !playing);
    this.el('crosshair').style.display = playing ? '' : 'none';
    this.closeInventory();
    if (playing) { const mm = this.el('map-modal'); if (mm) mm.classList.add('hidden'); }
    if (!playing) {
      this.el('gas-mask-overlay').classList.add('hidden');
      this.el('gas-breath-overlay').classList.add('hidden');
      // Purger toute bulle / sous-titre / modale flottante résiduelle
      const sub = this.el('subtitle-box'); if (sub) sub.classList.add('hidden');
      this.el('choice-modal').classList.add('hidden');
      if (name !== 'play') this.el('inv-modal').classList.add('hidden');
      const mm = this.el('map-modal'); if (mm) mm.classList.add('hidden');
      this.clearOverheadBars();
    }
  }

  setProgress(pct, txt) {
    this.el('loader-fill').style.width = Math.max(4, Math.min(100, pct)) + '%';
    if (txt) this.el('loader-pct').textContent = txt;
  }

  showTransition(lv) {
    this.el('trans-num').textContent = `NIVEAU ${lv.n} / 5`;
    this.el('trans-title').textContent = lv.title;
    this.el('trans-place').textContent = lv.place || '';
    this.el('trans-obj').textContent = lv.objective;
    const tt = this.el('trans-tactic'); if (tt) tt.textContent = ((CAMPAIGN[lv.n] && CAMPAIGN[lv.n].tactic) || '') + ' ⚠ Perdu si ta Santé ou ton Cortège tombe à 0, ou si tu restes isolé de ta manif 8 s face aux CRS. Bouge avec tes camarades et appuie sur Agir quand le bouton s’allume en vert !';
    this.el('trans-text').textContent = '';
    this.show('transition');
  }

  setTransitionBody(text) { this.el('trans-text').textContent = text; }

  showEnding(ending) {
    this.el('end-title').textContent = ending.title;
    this.el('end-quote').textContent = ending.quote;
    this.show('ending');
  }

  openChoice(ch) {
    this.el('choice-prompt').textContent = ch.prompt;
    const fx = CHOICE_FX[ch.id] || { a: '', b: '' };
    this.el('choice-btn-a').innerHTML = `<span>1 · ${ch.optA}</span>${fx.a ? `<span class="choice-fx">${fx.a}</span>` : ''}`;
    this.el('choice-btn-b').innerHTML = `<span>2 · ${ch.optB}</span>${fx.b ? `<span class="choice-fx">${fx.b}</span>` : ''}`;
    this.el('choice-modal').classList.remove('hidden');
    if (this.el('crosshair')) this.el('crosshair').style.display = 'none';
  }

  closeChoice() {
    this.el('choice-modal').classList.add('hidden');
    if (this.el('crosshair') && this.mode === 'play') this.el('crosshair').style.display = '';
  }

  openInventory(sim) {
    const inv = sim.state.inv;
    this.el('inv-detail').innerHTML = `
      <div>🧨 Mortier : <strong>${inv.mortar} / 3</strong></div>
      <div>🪨 Pavé : <strong>${inv.stone} / 10</strong></div>
      <div>🍾 Bouteille : <strong>${inv.bottle} / 5</strong></div>
      <div>🗑 Poubelle : <strong>${inv.bin} / 2</strong></div>
      <div>🤝 Solidarité : <strong>${Math.round(sim.state.solidarite)} %</strong></div>
      <div>😷 Masque à gaz : <strong>${sim.state.maskOwned ? (sim.state.maskOn ? 'porté' : 'en poche') : 'non'}</strong></div>
      <div>💧 Sérum physiologique : <strong>${inv.serum} / 3</strong></div>
      <div>🩹 Bandages : <strong>${inv.bandage} / 3</strong></div>`;
    this.el('inv-modal').classList.remove('hidden');
  }

  closeInventory() { this.el('inv-modal').classList.add('hidden'); }
  isInventoryOpen() { return !this.el('inv-modal').classList.contains('hidden'); }
  isChoiceOpen() { return !this.el('choice-modal').classList.contains('hidden'); }

  damageFlash() {
    const d = this.el('damage-flash');
    d.style.background = 'rgba(220,30,20,0.32)';
    clearTimeout(this._dfT);
    this._dfT = setTimeout(() => { d.style.background = 'rgba(220,30,20,0)'; }, 150);
  }

  clearOverheadBars() {
    if (this._hpCtx && this.hpCanvas) this._hpCtx.clearRect(0, 0, this._hpW || 1, this._hpH || 1);
  }

  // Jauges de vie CRS + pointeur directionnel — dessinés/positionnés chaque frame.
  drawOverheadBars(sim, camera) {
    const np = this.el('nav-pointer'), ctxAct = this.el('context-action');
    const mm = this.el('map-modal'), im = this.el('inv-modal'), cm = this.el('choice-modal');
    const modalOpen = (mm && !mm.classList.contains('hidden')) || (im && !im.classList.contains('hidden')) || (cm && !cm.classList.contains('hidden'));
    if (this.mode !== 'play' || !sim || !sim.player || sim.paused || sim.pendingChoice || modalOpen) {
      if (np) np.classList.add('hidden');
      if (ctxAct) ctxAct.classList.add('hidden');
      if (this._hpCtx && this.hpCanvas) this.clearOverheadBars();
      return;
    }
    this.updateNavPointer(sim, camera);
    if (!this._hpCtx || !this.hpCanvas) return;
    const W = window.innerWidth || 1280, H = window.innerHeight || 720;
    if (this._hpW !== W || this._hpH !== H) {
      this._hpW = W; this._hpH = H;
      this.hpCanvas.width = W; this.hpCanvas.height = H;
    }
    const ctx = this._hpCtx;
    ctx.clearRect(0, 0, W, H);

    const m = camera.projectionMatrix.elements, iv = camera.matrixWorldInverse.elements;
    const project = (x, y, z) => {
      const vx = iv[0] * x + iv[4] * y + iv[8] * z + iv[12];
      const vy = iv[1] * x + iv[5] * y + iv[9] * z + iv[13];
      const vz = iv[2] * x + iv[6] * y + iv[10] * z + iv[14];
      if (vz >= -0.8) return null;
      const ndcX = (m[0] * vx + m[8] * vz) / -vz, ndcY = (m[5] * vy + m[9] * vz) / -vz;
      if (ndcX < -1.05 || ndcX > 1.05 || ndcY < -1.05 || ndcY > 1.05) return null;
      return [(ndcX * 0.5 + 0.5) * W, (-ndcY * 0.5 + 0.5) * H];
    };
    const drawBar = (sx, sy, w, h, ratio, color) => {
      const l = Math.round(sx - w / 2), t = Math.round(sy);
      ctx.fillStyle = 'rgba(8, 10, 14, 0.78)';
      ctx.fillRect(l - 1, t - 1, w + 2, h + 2);
      ctx.fillStyle = color;
      const fw = Math.max(0, Math.round(w * Math.max(0, Math.min(1, ratio))));
      if (fw > 0) ctx.fillRect(l, t, fw, h);
    };

    const px = sim.player.x, pz = sim.player.z;
    // CRS : jauges rouges visibles à portée (max 40 m), baissent à chaque projectile ; plus sombre à 0 PV (inerte).
    for (const c of sim.crs) {
      if (!c.active) continue;
      const dP = Math.hypot(c.x - px, c.z - pz);
      if (c.state !== 'down' && (dP > 40 || (c.hp >= 100 && dP > 34))) continue;
      if (c.state === 'down' && dP > 28) continue;
      const gy = sim.groundY(c.x, c.z) + 2.25;
      const p = project(c.x, gy, c.z);
      if (!p) continue;
      const bw = Math.round(Math.max(24, Math.min(38, 44 - dP * 0.4)));
      drawBar(p[0], p[1], bw, 4, c.hp / 100, c.state === 'down' ? '#8c2f28' : '#ff5142');
    }
    // Manifestants : jauges vertes quand blessés (<100 PV) et repère croix pour secourir ceux à terre (0 PV).
    for (const a of sim.allies) {
      if (a.removed || a.hp === undefined) continue;
      const dP = Math.hypot(a.x - px, a.z - pz);
      if (a.hp <= 0) {
        if (dP > 32) continue;
        const gy = sim.groundY(a.x, a.z) + 1.4;
        const p = project(a.x, gy, a.z);
        if (!p) continue;
        ctx.fillStyle = 'rgba(12, 14, 18, 0.85)';
        ctx.fillRect(Math.round(p[0] - 6), Math.round(p[1] - 6), 12, 12);
        ctx.fillStyle = '#ff6b5b';
        ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('+', Math.round(p[0]), Math.round(p[1] + 4));
      } else if (a.hp < 100) {
        if (dP > 32) continue;
        const gy = sim.groundY(a.x, a.z) + 2.05;
        const p = project(a.x, gy, a.z);
        if (!p) continue;
        drawBar(p[0], p[1], 24, 4, a.hp / 100, '#59e35c');
      }
    }
  }

  // Flèche directionnelle : pointe vers l'urgence active en priorité, sinon vers l'objectif du niveau.
  // Boussole centrale exacte : position fixe (CSS), rotation calculee dans le repere camera (xC droite, -zC devant).
  updateNavPointer(sim, camera) {
    const np = this.el('nav-pointer');
    if (!np) return;
    const mm = this.el('map-modal'), im = this.el('inv-modal');
    const blocked = this.mode !== 'play' || (mm && !mm.classList.contains('hidden')) || (im && !im.classList.contains('hidden')) || sim.ended || sim.pendingChoice;
    const op = sim.objectivePoint;
    if (blocked || !op) { np.classList.add('hidden'); return; }
    const dP = Math.hypot(op.x - sim.player.x, op.z - sim.player.z);
    if (dP < 8) { np.classList.add('hidden'); return; }

    const tx = op.x, ty = (sim.groundY ? sim.groundY(tx, op.z) : 0) + 1.5, tz = op.z;
    const iv = camera.matrixWorldInverse.elements;
    const xC = iv[0] * tx + iv[4] * ty + iv[8] * tz + iv[12];
    const zC = iv[2] * tx + iv[6] * ty + iv[10] * tz + iv[14];
    // zC < 0 = devant la camera ; angle 0 = tout droit (flèche SVG pointant en haut à rotate(0deg))
    const deg = Math.atan2(xC, -zC) * 180 / Math.PI;
    const abs = Math.abs(deg);
    const side = deg >= 0 ? 'droite' : 'gauche';
    let dirTxt = 'tout droit';
    if (abs >= 24 && abs < 62) dirTxt = 'en avant à ' + side;
    else if (abs >= 62 && abs <= 118) dirTxt = 'à ' + side;
    else if (abs > 118 && abs <= 154) dirTxt = 'en arrière à ' + side;
    else if (abs > 154) dirTxt = 'demi-tour';

    const rot = this.el('np-rot'), label = this.el('np-label'), arrow = this.el('np-arrow');
    if (rot) rot.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    const col = sim.stageKind === 'mobilize' ? '#7cf073' : '#ffe14a';
    if (arrow) arrow.style.color = col;
    if (label) { label.style.color = col; label.textContent = `${dirTxt} · ${Math.round(dP)} m`; }
    np.classList.remove('hidden');
  }

  showToast(msg) {
    const el = this.el('game-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  updateHUD(sim, camera, playerYawCam) {
    const now = performance.now();
    if (now - this._lastHudAt < 50) return;
    this._lastHudAt = now;
    const e = this.el, s = sim.state, h = sim.hudState;
    if (sim && !sim._toastHooked) { sim._toastHooked = true; sim.onToast = (m) => this.showToast(m); }
    e('incident-box').classList.add('hidden');

    const setBar = (name, val) => {
      e('bar-' + name).style.width = Math.max(0, Math.min(100, val)).toFixed(1) + '%';
      e('val-' + name).textContent = Math.round(val);
    };
    setBar('cortege', s.cortege);
    setBar('violence', s.violence);
    setBar('sante', s.sante);
    setBar('souffle', s.souffle);
    // Le souffle n'apparaît qu'en cas de besoin (gaz ou essoufflement)
    e('row-souffle').classList.toggle('hidden', !(s.souffle < 86 || h.inGas));

    e('pill-mask').classList.toggle('hidden', !s.maskOn);
    const phaseEl = e('pill-phase');
    const labels = { defensive: 'Cordon', charge: 'Charge', repli: 'Repli' };
    phaseEl.textContent = labels[h.policePhase] || 'Cordon';
    phaseEl.classList.toggle('danger', h.policePhase === 'charge');
    e('wind-arrow').style.transform = `rotate(${-h.windAngle}rad)`;

    // Inventaire (masque les soins épuisés pour alléger)
    for (const k of ['mortar', 'stone', 'bottle', 'bin']) {
      e('inv-' + k).textContent = s.inv[k];
      const btn = document.querySelector(`.inv-slot[data-proj="${k}"]`);
      if (btn) { btn.classList.toggle('selected', s.selectedProj === k); btn.classList.toggle('empty', s.inv[k] <= 0); }
    }
    e('inv-mask').textContent = s.maskOn ? 'ON' : 'OFF';
    e('btn-mask').classList.toggle('active', s.maskOn);
    e('btn-mask').classList.toggle('hidden', !s.maskOwned);
    e('inv-serum').textContent = s.inv.serum;
    e('inv-bandage').textContent = s.inv.bandage;
    e('btn-serum').classList.toggle('hidden', s.inv.serum <= 0);
    e('btn-bandage').classList.toggle('hidden', s.inv.bandage <= 0);

    // Objectif militant actif : nom de l'étape + consigne dynamique courte
    const lv = sim.data.levels.find(l => l.n === sim.levelNum);
    e('obj-title').textContent = sim.stageTitle || 'Objectif';
    e('obj-text').textContent = sim.stageHint || (lv ? lv.objective : '');
    e('obj-step').textContent = `${sim.phaseIdx + 1}/${sim.phaseDurations.length}`;
    e('obj-bar-fill').style.width = (sim.phaseProgress * 100).toFixed(1) + '%';
    // Jauge dédiée : éloignement du cortège (orange) / encerclement-capture (rouge, 100 % = arrêté) / protection (vert)
    const dgBox = e('danger-gauge'), dgFill = e('dg-fill'), dgLabel = e('dg-label'), dgVal = e('dg-val');
    const iso = sim.isolatedTimer || 0;
    const pct = Math.max(0, Math.min(100, (iso / 8) * 100));
    if (dgBox && dgFill && dgLabel && dgVal) {
      const mNear = sim.nearMates !== undefined ? sim.nearMates : 8;
      const cNear = sim.nearCops !== undefined ? sim.nearCops : 0;
      const cdist = sim.crowdDist || 0;
      let mode = 'ok';
      if (iso > 2.4 || (cNear >= 2 && mNear < 5 && iso > 0.5)) {
        mode = pct >= 55 ? 'crit' : 'danger';
        dgLabel.textContent = pct >= 55 ? '⚠ CAPTURE IMMINENTE' : (cNear >= 3 ? 'CRS t’encercle' : 'Pression CRS');
        dgVal.textContent = `${Math.max(0, 8 - iso).toFixed(1)} s`;
      } else if ((cdist > 12 || (sim.matesClose || 0) < 3) || iso > 0.5) {
        mode = 'warn';
        dgLabel.textContent = '⚠ Éloigné du cortège';
        dgVal.textContent = mNear > 0 ? `${Math.round(cdist)} m` : `${Math.round(cdist)} m seul`;
      } else if (iso > 0.35) {
        mode = 'recover';
        dgLabel.textContent = 'Pression en baisse';
        dgVal.textContent = `${Math.round(pct)} %`;
      } else {
        dgLabel.textContent = 'Dans ta manif';
        dgVal.textContent = 'Protégé';
      }
      dgBox.className = 'danger-gauge ' + mode;
      dgFill.style.width = pct.toFixed(1) + '%';
    }
    const bs = e('buff-status');
    if (bs) {
      if ((sim.crowdShieldUntil || 0) > sim.time) {
        bs.textContent = `Bouclier collectif actif · ${Math.ceil(sim.crowdShieldUntil - sim.time)} s`;
        bs.classList.remove('warn'); bs.classList.remove('hidden');
      } else {
        bs.classList.add('hidden');
      }
    }
    // Bouton Agir tactile : s'allume en vert et annonce son action reelle quand utile
    const bAct = document.getElementById('touch-btn-act');
    if (bAct) {
      const hint = sim.getInteractHint ? sim.getInteractHint() : null;
      const lbl = hint ? hint.label : 'Agir';
      if (bAct.textContent !== lbl) bAct.textContent = lbl;
      bAct.classList.toggle('ready-action', !!hint);
    }
    if (lv) e('hud-level-tag').textContent = `${lv.n} · ${lv.title}`;

    // Marqueur d'objectif discret (petit losange sans chiffres)
    const cm = e('compass-obj');
    if (sim.objectivePoint && !sim.ended) {
      const tx = sim.objectivePoint.x, tz = sim.objectivePoint.z;
      const ty = sim.nav.groundY(tx, tz) + 7;
      const m = camera.projectionMatrix.elements, iv = camera.matrixWorldInverse.elements;
      const vx = iv[0] * tx + iv[4] * ty + iv[8] * tz + iv[12];
      const vy = iv[1] * tx + iv[5] * ty + iv[9] * tz + iv[13];
      const vz = iv[2] * tx + iv[6] * ty + iv[10] * tz + iv[14];
      if (vz < -0.5) {
        const ndcX = (m[0] * vx + m[8] * vz) / -vz, ndcY = (m[5] * vy + m[9] * vz) / -vz;
        const px = Math.max(60, Math.min(window.innerWidth - 60, (ndcX * 0.5 + 0.5) * window.innerWidth));
        const py = Math.max(80, Math.min(window.innerHeight - 140, (-ndcY * 0.5 + 0.5) * window.innerHeight));
        cm.style.left = px + 'px'; cm.style.top = py + 'px';
        cm.classList.remove('hidden');
      } else cm.classList.add('hidden');
    } else cm.classList.add('hidden');

    // Pastille contextuelle de secours : visible seulement à portée d'un blessé ou d'un allié tombé à 0 PV
    const ctxEl = e('context-action');
    if (ctxEl) {
      let nearRescue = false;
      if (!sim.ended) {
        for (const w of (sim.wounded || [])) {
          if (!w.rescued && Math.hypot(w.x - sim.player.x, w.z - sim.player.z) < 3.8) { nearRescue = true; break; }
        }
        if (!nearRescue) {
          for (const a of sim.allies) {
            if (!a.removed && a.hp !== undefined && a.hp <= 0 && Math.hypot(a.x - sim.player.x, a.z - sim.player.z) < 3.4) { nearRescue = true; break; }
          }
        }
      }
      const isTouch = document.body.classList.contains('touch-mode');
      let labelPc = nearRescue ? 'E · Secourir (+Santé, +Cortège)' : '';
      if (!isTouch && !nearRescue && !sim.ended && sim.getInteractHint) {
        const h = sim.getInteractHint();
        if (h && h.kind === 'pushCRS') labelPc = `E · Écarter le CRS (−34 PV${sim.stageKind === 'march' ? ', ouvre la ligne' : ''})`;
        else if (h && (h.kind === 'saveAlly' || h.kind === 'saveWounded')) labelPc = 'E · Secourir (+Santé, +Cortège)';
      }
      ctxEl.classList.toggle('hidden', isTouch || !labelPc);
      if (labelPc && !isTouch) ctxEl.textContent = labelPc;
    }

    e('gas-mask-overlay').classList.toggle('hidden', !s.maskOn);
    e('gas-breath-overlay').classList.toggle('hidden', !(h.inGas && !s.maskOn));
    if (s.sante < this._flashHp - 1.5) this.damageFlash();
    this._flashHp = s.sante;

    // QTE
    const bcry = document.getElementById('touch-btn-cry');
    if (bcry) { const cd = Math.ceil(sim.qteCd || 0); const txt = cd > 0 ? ('Cri\n' + cd + 's') : 'Cri'; if (bcry.textContent !== txt) bcry.textContent = txt; bcry.classList.toggle('cooling', cd > 0); }
    if (typeof document !== 'undefined') {
      document.body.classList.toggle('need-gas-kit', s.souffle < 68 || !!sim.playerInGas || !!s.maskOn);
      document.body.classList.toggle('need-bandage', s.sante < 58);
    }
    const qb = e('qte-box');
    if (sim.qte.active) {
      qb.classList.remove('hidden');
      const prog = (sim.qte.t % sim.qte.period) / sim.qte.period;
      const mv = e('qte-moving');
      const pw = (mv.parentElement && mv.parentElement.clientWidth) || 112;
      const ph = (mv.parentElement && mv.parentElement.clientHeight) || 112;
      const maxS = Math.max(18, Math.min(pw, ph) - 6);
      const sizePx = Math.round(maxS * (0.18 + 0.82 * (1 - prog)));
      mv.style.width = sizePx + 'px'; mv.style.height = sizePx + 'px';
      mv.style.left = Math.round((pw - sizePx) / 2) + 'px';
      mv.style.top = Math.round((ph - sizePx) / 2) + 'px';
      mv.style.borderColor = (prog > 0.83 || prog < 0.05) ? '#e6ff00' : '#ffffff';
      for (let i = 0; i < 3; i++) {
        e('qte-pip-' + i).className = i < sim.qte.hits ? 'ok' : (i < sim.qte.beat ? 'miss' : '');
      }
    } else qb.classList.add('hidden');
  }
}
