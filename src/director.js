import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Directeur d'événements : transforme les phases chronométrées passives en missions d'urgence actives.
// Réussir un incident fait avancer la phase et renforce le cortège ; échouer coûte du Cortège et de la Solidarité.
export class IncidentDirector {
  constructor(sim) {
    this.sim = sim;
    this.active = null;
    this.cooldown = 15;
    this.incidentsRun = 0;
    this.incidentsWon = 0;
    this.incidentsFailed = 0;
    this.rotationIdx = 0;
    this.points = []; // points interactifs éventuels (dépollution)
    this._lastHudSig = '';
  }

  reset() {
    this.active = null;
    this.points = [];
    this.cooldown = this.sim.levelNum === 1 ? 28 : 22;
  }

  _openPoint(px, pz, minR = 11, maxR = 22, preferAngle = null) {
    const nav = this.sim.nav;
    const baseAng = preferAngle !== null ? preferAngle : Math.random() * Math.PI * 2;
    for (let r = minR; r <= maxR; r += 2.5) {
      for (let k = 0; k < 12; k++) {
        const a = baseAng + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.42;
        const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
        if (!nav.isWalkable(x, z, false)) continue;
        if (this.sim.world && this.sim.world.resolveActor) {
          const rr = this.sim.world.resolveActor(x, z, 0.45, nav.groundY(x, z));
          if (Math.hypot(rr.x - x, rr.z - z) > 0.35) continue;
        }
        return { x, z };
      }
    }
    return { x: this.sim.player.x + 6, z: this.sim.player.z + 6 };
  }

  _spawnIncident() {
    const s = this.sim, p = s.player, st = s.state;
    const op = s.objectivePoint || { x: p.x + 15, z: p.z };
    const angObj = Math.atan2(op.z - p.z, op.x - p.x);
    const pool = s.levelNum === 1 ? ['wounded', 'hold', 'escort'] : ['wounded', 'hold', 'escort', 'decontam'];
    let kind = pool[this.rotationIdx % pool.length];
    this.rotationIdx++;
    if (kind === 'escort' && !s.crs.some(c => c.active && c.state !== 'down')) kind = 'wounded';

    let inc = { kind, startT: s.time, won: false };
    if (kind === 'wounded') {
      const pos = this._openPoint(p.x, p.z, 12, 21, angObj);
      const w = s.spawnWoundedNear(pos.x, pos.z, true);
      const victim = w || s.wounded.find(x => !x.rescued);
      if (victim) { victim.x = pos.x; victim.z = pos.z; victim.age = 0; victim.priorityTag = true; }
      else return this._spawnIncidentFallback();
      Object.assign(inc, {
        victimRef: victim, pos: { x: pos.x, z: pos.z }, markerPos: { x: pos.x, z: pos.z },
        duration: 46, timeLeft: 46, progress: 0,
        title: 'Un manifestant est à terre !',
        howTo: 'Rejoins le blessé et appuie sur Agir (E) avant l’arrivée du fourgon.',
        voice: 'sacha_05', penaltyCortege: 10, penaltySol: 6,
      });
    } else if (kind === 'hold') {
      const pos = this._openPoint(p.x, p.z, 7, 14, angObj);
      Object.assign(inc, {
        pos, markerPos: pos, radius: 10.5, duration: 52, timeLeft: 52, progress: 0,
        title: 'Charge CRS imminente — tiens la ligne !',
        howTo: 'Reste dans le cercle jaune et repousse la charge jusqu’à la brèche.',
        voice: 'sacha_07', penaltyCortege: 8, penaltySol: 3,
      });
      s.orderChargeTimer = Math.max(s.orderChargeTimer || 0, 12);
      s.policePhase = 'charge';
      s.audio && s.audio.speakCooldown('crs_04', 20);
    } else if (kind === 'escort') {
      // Rassembler ou déplacer quelques CRS vers un point pour créer une escorte d'interpellation
      const targetPos = this._openPoint(p.x, p.z, 14, 22, angObj);
      const candidates = s.crs.filter(c => c.active && c.state !== 'down')
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z)).slice(0, 7);
      candidates.forEach((c, i) => {
        const a = (i / Math.max(1, candidates.length)) * Math.PI * 2;
        const nx = targetPos.x + Math.cos(a) * 3.2, nz = targetPos.z + Math.sin(a) * 3.2;
        if (s.nav.isWalkable(nx, nz, false)) { c.x = nx; c.z = nz; }
        c.state = 'defensive'; c.batonCd = 0.8;
      });
      this._escortIds = candidates.map(c => c.id);
      Object.assign(inc, {
        pos: targetPos, markerPos: targetPos, duration: 55, timeLeft: 55, progress: 0, escortIds: this._escortIds.slice(),
        title: 'Ils arrêtent un jeune du groupe !',
        howTo: 'Interviens dans le cercle : Agir (E) au contact pour pousser 3 CRS, ou mets-les au sol.',
        voice: 'piou_07', penaltyCortege: 9, penaltySol: 9,
      });
    } else {
      // Dépollution : 3 kits/points de traitement répartis autour de Sacha dans la zone de gaz
      this.points = [];
      for (let i = 0; i < 3; i++) {
        const pt = this._openPoint(p.x, p.z, 9, 19, angObj + (i - 1) * 1.1);
        this.points.push({ x: pt.x, z: pt.z, done: false });
        if (s.gasZones.length < 12 && i === 0) s.spawnGasZone(pt.x + 4, pt.z);
      }
      const next = this.points[0];
      Object.assign(inc, {
        pos: { x: next.x, z: next.z }, markerPos: { x: next.x, z: next.z }, duration: 50, timeLeft: 50, progress: 0,
        title: 'Cortège sous le gaz — sérum d’urgence !',
        howTo: 'Passe sur les 2 balises de sérum (ou appuie sur Agir à côté) pour traiter les touchés.',
        voice: 'sacha_03', penaltyCortege: 6, penaltySol: 4,
      });
    }
    this.active = inc;
    s.incident = inc; // exposé pour le rendu du monde et l'API
    this.incidentsRun++;
    if (inc.voice && s.audio) s.audio.speakCooldown(inc.voice, 22);
    this._syncHud(true);
  }

  _spawnIncidentFallback() {
    // Sécurité absolue : relancer plus tard sans bloquer
    this.cooldown = 10;
  }

  // Appelé par sim.interact() en tout premier : retourne true si l'action consomme l'appui.
  tryInteract() {
    const inc = this.active, s = this.sim, p = s.player;
    if (!inc) return false;
    if (inc.kind === 'wounded' && inc.victimRef && !inc.victimRef.rescued) {
      const w = inc.victimRef;
      if (Math.hypot(p.x - w.x, p.z - w.z) < 4.6) {
        s._rescueWounded(w, true);
        s.audio && s.audio.sfx('radio', 0.3);
        return true;
      }
    }
    if (inc.kind === 'decontam') {
      for (const pt of this.points) {
        if (!pt.done && Math.hypot(p.x - pt.x, p.z - pt.z) < 4.4) {
          pt.done = true;
          s.audio && s.audio.sfx('radio', 0.4);
          return true;
        }
      }
    }
    if (inc.kind === 'escort') {
      const pushed = [];
      for (const c of s.crs) {
        if (!c.active || c.state === 'down' || !inc.escortIds.includes(c.id)) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < 3.6) pushed.push(c);
      }
      if (pushed.length) {
        for (const c of pushed) {
          const dx = c.x - p.x, dz = c.z - p.z, dd = Math.hypot(dx, dz) || 1;
          const nx = c.x + (dx / dd) * 11.0, nz = c.z + (dz / dd) * 11.0;
          if (s.nav.isWalkable(nx, nz, false)) { c.x = nx; c.z = nz; }
          c.pushedUntil = s.time + 26;
          c.batonCd = Math.max(c.batonCd, 2.2);
          c.state = 'repli'; // repli temporaire 1 s avant réévaluation
          c.downTimer = 0;
        }
        s.audio && s.audio.sfx('foule', 0.6);
        return true;
      }
    }
    return false;
  }

  _win() {
    const s = this.sim, inc = this.active, st = s.state;
    inc.won = true;
    if (s.stageKind === 'reach' || s.stageKind === 'hold') s.phaseProgress = Math.min(0.97, s.phaseProgress + 0.2);
    st.inv.mortar = Math.min(6, st.inv.mortar + 1); st.inv.stone = Math.min(18, st.inv.stone + 3);
    st.cortege = clamp(st.cortege + 6, 0, 100);
    st.solidarite = clamp(st.solidarite + 5, 0, 100);
    st.souffle = clamp(st.souffle + 14, 0, 100);
    st.inv.serum = Math.min(4, st.inv.serum + (inc.kind === 'decontam' ? 1 : 0));
    if (inc.kind === 'wounded') {
      // Prochain ordre de masse en récompense narrative immédiate
      st.solidarite = clamp(st.solidarite + 3, 0, 100);
    }
    if (inc.kind === 'hold') {
      // Les CRS lâchent pieds devant la résistance : repli et neutralisation des plus proches
      let n = 0;
      for (const c of s.crs) {
        if (!c.active || c.state === 'down') continue;
        const d = Math.hypot(c.x - s.player.x, c.z - s.player.z);
        if (d < 15 && n < 6) { c.state = 'down'; c.downTimer = 7; c.hp = 10; n++; }
      }
      s.policePhase = 'repli'; s.repliTimer = 11; s.orderChargeTimer = 0;
    }
    this.incidentsWon++;
    const voice = inc.kind === 'hold' ? 'sacha_04' : 'foule_05';
    if (s.audio) s.audio.speakCooldown(voice, 30);
    inc.endBanner = 'Objectif accompli ! Le cortège se renforce.';
    this._closeSoon(3.2);
  }

  _fail() {
    const s = this.sim, inc = this.active, st = s.state;
    if (s.stageKind === 'reach' || s.stageKind === 'hold') s.phaseProgress = Math.max(0, s.phaseProgress - 0.15);
    st.cortege = clamp(st.cortege - inc.penaltyCortege, 0, 100);
    st.solidarite = clamp(st.solidarite - inc.penaltySol, 0, 100);
    if (inc.kind === 'wounded' && inc.victimRef && !inc.victimRef.rescued) {
      // Le blessé est embarqué : on le retire des alliés (réduit concrètement le cortège autour de toi)
      inc.victimRef.rescued = true; inc.victimRef.takenByPolice = true;
      const ally = s.allies[inc.victimRef.allyIdx];
      if (ally) { ally.removed = true; }
    }
    if (inc.kind === 'hold') {
      if (s.player.invuln <= 0) { st.sante = clamp(st.sante - 14, 0, 100); s._lastDamageAt = s.time; s.player.invuln = 0.6; }
    }
    this.incidentsFailed++;
    s.audio && s.audio.speakCooldown('camille_06', 32);
    inc.endBanner = 'Échec : le cortège encaisse le choc.';
    this._closeSoon(3.0);
  }

  _closeSoon(delay) {
    this._closingTimer = delay;
  }

  _finishClose() {
    this.active = null;
    this.points = [];
    this.sim.incident = null;
    this.cooldown = 24 + Math.random() * 12;
    this._closingTimer = undefined;
    this._syncHud(true);
  }

  update(dt) {
    const s = this.sim, st = s.state, p = s.player;
    if (s.ended || s.paused) return;
    // v1.6.0 : un seul objectif a la fois. Plus d'incidents chronométrés concurrents avec leur propre cercle jaune.
    if (this.active) { this.active = null; this.points = []; this.sim.incident = null; }
    this.cooldown = 9999;
    if (typeof document !== 'undefined') {
      const box = document.getElementById('incident-box');
      if (box) box.classList.add('hidden');
    }
    return;

    // Bandeau d'échec / réussite temporaire avant disparition
    if (this._closingTimer !== undefined && this.active && (this.active.won || this.active.timeLeft <= 0)) {
      this._closingTimer -= dt;
      if (this._closingTimer <= 0) this._finishClose();
      else this._syncHud(false);
      return;
    }

    if (!this.active) {
      if (s.phaseProgress >= 0.93) { this._syncHud(true); return; }
      if (s.pendingChoice) { this.cooldown = Math.max(this.cooldown, 5); this._syncHud(true); return; }
      this.cooldown -= dt;
      if (this.cooldown <= 0) this._spawnIncident();
      this._syncHud(false);
      return;
    }

    const inc = this.active;
    inc.timeLeft -= dt;

    if (inc.kind === 'wounded') {
      if (inc.victimRef && inc.victimRef.rescued && !inc.victimRef.takenByPolice) return this._win();
      if (inc.victimRef) { inc.pos.x = inc.victimRef.x; inc.pos.z = inc.victimRef.z; inc.markerPos.x = inc.pos.x; inc.markerPos.z = inc.pos.z; }
      const d = Math.hypot(p.x - inc.markerPos.x, p.z - inc.markerPos.z);
      inc.progress = clamp(1 - d / 30, 0, 0.95);
      if (d < 4.5) inc.howTo = 'Appuie sur Agir (E) maintenant pour le relever !';
    } else if (inc.kind === 'hold') {
      s.orderChargeTimer = Math.max(s.orderChargeTimer || 0, 3);
      const d = Math.hypot(p.x - inc.pos.x, p.z - inc.pos.z);
      const inside = d <= inc.radius;
      inc.progress = clamp(inc.progress + (inside ? 0.105 * dt : -0.05 * dt), 0, 1);
      inc.howTo = inside ? `Tiens position ! Jauge ${Math.round(inc.progress * 100)} %` : 'Revien dans le cercle jaune pour tenir la charge !';
      if (inc.progress >= 1) return this._win();
    } else if (inc.kind === 'escort') {
      let count = 0;
      for (const c of s.crs) {
        if (!inc.escortIds.includes(c.id)) continue;
        if (c.state === 'down' || (c.pushedUntil || 0) > s.time) count++;
      }
      inc.escortCount = Math.min(3, count);
      inc.progress = inc.escortCount / 3;
      inc.howTo = `CRS écartés : ${inc.escortCount} / 3 — Agir (E) au contact ou Lancer pour assommer`;
      if (count >= 3) return this._win();
    } else if (inc.kind === 'decontam') {
      for (const pt of this.points) {
        if (!pt.done && Math.hypot(p.x - pt.x, p.z - pt.z) < 2.4) {
          pt.done = true;
          s.state.souffle = clamp(s.state.souffle + 6, 0, 100);
          s.audio && s.audio.sfx('radio', 0.35);
        }
      }
      const done = this.points.filter(pt => pt.done).length;
      inc.progress = Math.min(1, done / 2);
      const next = this.points.find(pt => !pt.done);
      if (next) { inc.markerPos.x = next.x; inc.markerPos.z = next.z; }
      inc.howTo = `Points de sérum sécurisés : ${done} / 2 — Suis la balise jaune`;
      if (done >= 2) return this._win();
    }

    if (inc.timeLeft <= 0 && !inc.won) return this._fail();
    this._syncHud(false);
  }

  _syncHud(force) {
    if (typeof document === 'undefined' || this._hudDummy) return;
    if (!this._el) {
      const box = document.getElementById('incident-box');
      if (!box || !box.classList || typeof box.classList.toggle !== 'function' || !box.style) { this._hudDummy = true; return; }
      this._el = {
        box,
        tag: document.getElementById('incident-tag'),
        title: document.getElementById('incident-title'),
        how: document.getElementById('incident-how'),
        fill: document.getElementById('incident-fill'),
        time: document.getElementById('incident-time'),
      };
    }
    const E = this._el, inc = this.active;
    if (!inc) { if (this._hudShown) { E.box.classList.add('hidden'); this._hudShown = false; } return; }
    const banner = this._closingTimer !== undefined;
    const d = Math.round(Math.hypot(this.sim.player.x - inc.markerPos.x, this.sim.player.z - inc.markerPos.z));
    const sec = Math.max(0, Math.ceil(inc.timeLeft));
    const sig = [inc.kind, banner, inc.won, Math.floor(inc.progress * 50), d, sec, inc.howTo].join('|');
    if (!force && sig === this._lastHudSig) return;
    this._lastHudSig = sig;
    E.box.classList.remove('hidden');
    this._hudShown = true;
    E.box.classList.toggle('incident-danger', sec <= 12 || (inc.kind === 'escort' && !banner));
    E.box.classList.toggle('incident-win', banner && !!inc.won);
    E.tag.textContent = banner ? (inc.won ? 'VICTOIRE DE LA RUE' : 'COUP DU CORDON') : 'URGENCE EN COURS';
    E.title.textContent = banner ? inc.endBanner : inc.title;
    let howShort = '';
    if (inc.kind === 'wounded') howShort = d < 4.6 ? 'Appuie sur Agir maintenant !' : `Va au blessé puis Agir · ${d} m`;
    else if (inc.kind === 'hold') howShort = d <= (inc.radius || 10.5) ? `Tiens position ! ${Math.round(inc.progress * 100)} %` : `Cercle jaune · ${d} m`;
    else if (inc.kind === 'escort') howShort = `CRS écartés ${Math.min(3, inc.escortCount || 0)}/3 · Agir au contact`;
    else { const dn = (this.points || []).filter(p => p.done).length; howShort = `Points de sérum ${Math.min(2, dn)}/2`; }
    E.how.textContent = banner ? '' : howShort;
    E.fill.style.width = `${Math.round(clamp(banner && inc.won ? 1 : inc.progress, 0, 1) * 100)}%`;
    E.time.textContent = banner ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
}
