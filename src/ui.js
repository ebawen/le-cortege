// UI — écrans, HUD aux positions du cahier des charges, sous-titres, QTE, choix moraux, inventaire.
export class UIManager {
  constructor(callbacks) {
    this.cb = callbacks; // { onPlay, onContinue, onOptions, onCredits, onBackOptions, onBackCredits, onResume, onQuit, onCheckpoint, onReplay, onChoose, onSelectProj, onUse }
    this.el = (id) => document.getElementById(id);
    this.screens = ['screen-loader', 'screen-title', 'screen-options', 'screen-credits', 'screen-transition', 'screen-pause', 'screen-gameover', 'screen-ending'];
    this.mode = 'loader';
    this.prevScreen = 'title';
    this._lastHudAt = 0;
    this._flashHp = 100;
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
    // 'play' : aucun écran plein
    this.el('hud').classList.toggle('hidden', !(name === 'play' || name === 'pause'));
    this.el('crosshair').style.display = name === 'play' ? '' : 'none';
    if (name !== 'play') {
      this.el('gas-mask-overlay').classList.add('hidden');
      this.el('gas-breath-overlay').classList.add('hidden');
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
    // Le texte affiché est exactement celui lu par la voix off (audio.playTransition)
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
    if (this.el('crosshair') && document.getElementById('screen-play') && !document.getElementById('screen-play').classList.contains('hidden')) this.el('crosshair').style.display = '';
  }

  openInventory(sim) {
    const inv = sim.state.inv;
    this.el('inv-detail').innerHTML = `
      <div>🧨 Mortier : <strong>${inv.mortar} / 3</strong></div>
      <div>🪨 Pavé : <strong>${inv.stone} / 10</strong></div>
      <div>🍾 Bouteille : <strong>${inv.bottle} / 5</strong></div>
      <div>🗑 Poubelle : <strong>${inv.bin} / 2</strong></div>
      <div>😷 Masque à gaz : <strong>${sim.state.maskOwned ? (sim.state.maskOn ? 'porté' : 'en poche') : 'non'}</strong></div>
      <div>💧 Sérum physiologique : <strong>${inv.serum} / 3</strong></div>
      <div>🩹 Bandages : <strong>${inv.bandage} / 3</strong></div>
      <div>📞 Réponse du préfet : <strong>${sim.state.reponse} %</strong></div>`;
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

  updateHUD(sim, camera, playerYawCam) {
    const now = performance.now();
    if (now - this._lastHudAt < 50) return; // ~20 Hz suffit et ménage le DOM
    this._lastHudAt = now;
    const e = this.el, s = sim.state, h = sim.hudState;
    const lv = sim.data.levels.find(l => l.n === sim.levelNum);

    const setBar = (name, val) => {
      e('bar-' + name).style.width = Math.max(0, Math.min(100, val)).toFixed(1) + '%';
      e('val-' + name).textContent = Math.round(val);
    };
    setBar('cortege', s.cortege);
    setBar('violence', s.violence);
    setBar('solidarite', s.solidarite);
    setBar('sante', s.sante);
    setBar('souffle', s.souffle);
    e('val-reponse').textContent = '0 %'; e('bar-reponse').style.width = '0%';

    e('pill-mask').classList.toggle('hidden', !s.maskOn);
    const phaseEl = e('pill-phase');
    const labels = { defensive: 'Cordon', charge: 'Charge', repli: 'Repli' };
    phaseEl.textContent = labels[h.policePhase] || 'Cordon';
    phaseEl.classList.toggle('danger', h.policePhase === 'charge');
    // Rotation de la flèche de vent en vue de dessus
    e('wind-arrow').style.transform = `rotate(${-h.windAngle}rad)`;

    // Inventaire
    for (const k of ['mortar', 'stone', 'bottle', 'bin']) {
      e('inv-' + k).textContent = s.inv[k];
      const btn = document.querySelector(`.inv-slot[data-proj="${k}"]`);
      if (btn) { btn.classList.toggle('selected', s.selectedProj === k); btn.classList.toggle('empty', s.inv[k] <= 0); }
    }
    e('inv-mask').textContent = s.maskOn ? 'ON' : 'OFF';
    e('btn-mask').classList.toggle('active', s.maskOn);
    e('inv-serum').textContent = s.inv.serum;
    e('inv-bandage').textContent = s.inv.bandage;

    // Objectif (bas droite)
    e('obj-text').textContent = lv ? lv.objective : '';
    e('obj-step').textContent = `${sim.phaseIdx + 1}/${sim.phaseDurations.length}`;
    e('obj-bar-fill').style.width = (sim.phaseProgress * 100).toFixed(1) + '%';
    if (lv) e('hud-level-tag').textContent = `${lv.n} · ${lv.title}`;

    // Marqueur d'objectif projeté à l'écran
    const cm = e('compass-obj');
    if (sim.objectivePoint && !sim.ended) {
      const v = sim.objectivePoint._vec3 || (sim.objectivePoint._vec3 = { x: 0, y: 0, z: 0 });
      const tx = sim.objectivePoint.x, tz = sim.objectivePoint.z;
      const ty = sim.nav.groundY(tx, tz) + 7;
      const cam = camera.position;
      // projection manuelle rapide via matrixWorldInverse × projectionMatrix (cam)
      const m = camera.projectionMatrix.elements, iv = camera.matrixWorldInverse.elements;
      const vx = iv[0]*tx + iv[4]*ty + iv[8]*tz + iv[12];
      const vy = iv[1]*tx + iv[5]*ty + iv[9]*tz + iv[13];
      const vz = iv[2]*tx + iv[6]*ty + iv[10]*tz + iv[14];
      if (vz < -0.5) {
        const clipX = m[0]*vx + m[8]*vz, clipY = m[5]*vy + m[9]*vz;
        const ndcX = clipX / -vz, ndcY = clipY / -vz;
        const px = Math.max(70, Math.min(window.innerWidth - 70, (ndcX * 0.5 + 0.5) * window.innerWidth));
        const py = Math.max(90, Math.min(window.innerHeight - 190, (-ndcY * 0.5 + 0.5) * window.innerHeight));
        cm.style.left = px + 'px'; cm.style.top = py + 'px';
        cm.classList.remove('hidden');
        const distM = Math.hypot(tx - sim.player.x, tz - sim.player.z) / 2.886;
        e('compass-dist').textContent = Math.round(distM) + ' m';
      } else cm.classList.add('hidden');
    } else cm.classList.add('hidden');

    // Effets gaz / masque
    e('gas-mask-overlay').classList.toggle('hidden', !s.maskOn);
    e('gas-breath-overlay').classList.toggle('hidden', !(h.inGas && !s.maskOn));
    if (s.sante < this._flashHp - 1.5) this.damageFlash();
    this._flashHp = s.sante;

    // QTE
    const qb = e('qte-box');
    if (sim.qte.active) {
      qb.classList.remove('hidden');
      const prog = (sim.qte.t % sim.qte.period) / sim.qte.period;
      const sz = Math.round(102 - prog * 84); // anneau qui rétrécit vers 18px... en fait cible bord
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
