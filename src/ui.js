// UI — écrans, HUD minimaliste (anti-surcharge), jauges de vie projetées, choix moraux, inventaire.
export class UIManager {
  constructor(callbacks) {
    this.cb = callbacks; // { onPlay, onContinue, onOptions, onCredits, onBackOptions, onBackCredits, onResume, onPause, onQuit, onCheckpoint, onReplay, onChoose, onSelectProj, onUse }
    this.el = (id) => document.getElementById(id);
    this.screens = ['screen-loader', 'screen-title', 'screen-options', 'screen-credits', 'screen-transition', 'screen-pause', 'screen-gameover', 'screen-ending'];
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
    e('btn-quit').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('btn-checkpoint').onclick = () => this.cb.onCheckpoint && this.cb.onCheckpoint();
    e('btn-go-title').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('btn-replay').onclick = () => this.cb.onReplay && this.cb.onReplay();
    e('btn-end-title').onclick = () => this.cb.onQuit && this.cb.onQuit();
    e('choice-btn-a').onclick = () => this.cb.onChoose && this.cb.onChoose('A');
    e('choice-btn-b').onclick = () => this.cb.onChoose && this.cb.onChoose('B');
    e('btn-close-inv').onclick = () => this.closeInventory();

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
    else if (name === 'gameover') this.el('screen-gameover').classList.remove('hidden');
    else if (name === 'ending') this.el('screen-ending').classList.remove('hidden');
    // HUD et overlays uniquement pendant le jeu actif (jamais sur titre, pause ou transitions)
    const playing = name === 'play';
    this.el('hud').classList.toggle('hidden', !playing);
    const bp = this.el('btn-hud-pause');
    if (bp) bp.classList.toggle('hidden', !playing);
    this.el('crosshair').style.display = playing ? '' : 'none';
    if (!playing) {
      this.el('gas-mask-overlay').classList.add('hidden');
      this.el('gas-breath-overlay').classList.add('hidden');
      // Purger toute bulle / sous-titre / modale flottante résiduelle
      const sub = this.el('subtitle-box'); if (sub) sub.classList.add('hidden');
      this.el('choice-modal').classList.add('hidden');
      this.closeInventory();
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
    this.el('trans-place').textContent = `${lv.place} · ${lv.duration_min} minutes`;
    this.el('trans-obj').textContent = lv.objective;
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
    this.el('choice-btn-a').textContent = '1 · ' + ch.optA;
    this.el('choice-btn-b').textContent = '2 · ' + ch.optB;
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

  // Jauges de vie au-dessus des CRS (rouges) et manifestants touchés (vert/ambre) — dessinées chaque frame.
  drawOverheadBars(sim, camera) {
    if (!this._hpCtx || !this.hpCanvas) return;
    if (this.mode !== 'play' || !sim || !sim.player) { this.clearOverheadBars(); return; }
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
    // CRS : jauge rouge dès qu'un projectile / feu lui a fait perdre des PV ; à 0 elle reste visible près du joueur (hors combat).
    for (const c of sim.crs) {
      if (!c.active || c.hp >= 100) continue;
      const dP = Math.hypot(c.x - px, c.z - pz);
      if (c.state !== 'down' && dP > 52) continue;
      if (c.state === 'down' && dP > 30) continue;
      const gy = sim.groundY(c.x, c.z) + 2.25;
      const p = project(c.x, gy, c.z);
      if (!p) continue;
      const bw = Math.round(Math.max(22, Math.min(38, 42 - dP * 0.35)));
      drawBar(p[0], p[1], bw, 4, c.hp / 100, c.state === 'down' ? '#8c2f28' : '#ff5142');
    }
    // Manifestants alliés : jauge visible quand leur vie baisse (attaque CRS, LBD, gaz) dans le périmètre proche.
    for (const a of sim.allies) {
      if (!a || a.removed || a.hp === undefined || a.hp >= 100) continue;
      const dP = Math.hypot(a.x - px, a.z - pz);
      if (dP > 28) continue;
      const gy = sim.groundY(a.x, a.z) + (a.state === 'down' ? 1.35 : 2.08);
      const p = project(a.x, gy, a.z);
      if (!p) continue;
      const col = a.hp <= 0 ? '#7a6a5a' : (a.hp < 35 ? '#ff9442' : '#c7e56b');
      drawBar(p[0], p[1], 28, 3.5, a.hp / (a.maxHp || 100), col);
    }
  }

  updateHUD(sim, camera, playerYawCam) {
    const now = performance.now();
    if (now - this._lastHudAt < 50) return;
    this._lastHudAt = now;
    const e = this.el, s = sim.state, h = sim.hudState;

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

    // Objectif minimaliste (une ligne + micro-barre)
    const lv = sim.data.levels.find(l => l.n === sim.levelNum);
    e('obj-text').textContent = lv ? lv.objective : '';
    e('obj-step').textContent = `${sim.phaseIdx + 1}/${sim.phaseDurations.length}`;
    e('obj-bar-fill').style.width = (sim.phaseProgress * 100).toFixed(1) + '%';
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

    e('gas-mask-overlay').classList.toggle('hidden', !s.maskOn);
    e('gas-breath-overlay').classList.toggle('hidden', !(h.inGas && !s.maskOn));
    if (s.sante < this._flashHp - 1.5) this.damageFlash();
    this._flashHp = s.sante;

    // QTE
    const qb = e('qte-box');
    if (sim.qte.active) {
      qb.classList.remove('hidden');
      const prog = (sim.qte.t % sim.qte.period) / sim.qte.period;
      const sizePx = Math.round(14 + (1 - prog) * 88);
      const mv = e('qte-moving');
      mv.style.width = sizePx + 'px'; mv.style.height = sizePx + 'px';
      mv.style.left = Math.round((112 - sizePx) / 2) + 'px';
      mv.style.top = Math.round((112 - sizePx) / 2) + 'px';
      mv.style.borderColor = (prog > 0.83 || prog < 0.05) ? '#e6ff00' : '#ffffff';
      for (let i = 0; i < 3; i++) {
        e('qte-pip-' + i).className = i < sim.qte.hits ? 'ok' : (i < sim.qte.beat ? 'miss' : '');
      }
    } else qb.classList.add('hidden');
  }
}
