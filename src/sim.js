// Simulation — La Boucle : Le Cortège
// Mécaniques conformes au cahier des charges : 6 barres, foule, CRS, gaz, projectiles, barricades, choix moraux, 3 fins.

export const SCALE_U_PER_M = 2.886; // 1 personne de 1,75 m = 5,05 unités monde

export const PROJ_TYPES = {
  mortar: { label: 'Mortier', max: 3, dmg: 62, aoe: 11, tFly: 1.45, grav: 38, range: 115, violence: 15, solidariteCost: 3 },
  stone:  { label: 'Pavé', max: 10, dmg: 25, aoe: 3.5, tFly: 0.85, grav: 26, range: 95, violence: 5, solidariteCost: 1 },
  bottle: { label: 'Bouteille', max: 5, dmg: 24, aoe: 8, tFly: 1.15, grav: 32, range: 85, violence: 9, solidariteCost: 2, fire: true },
  bin:    { label: 'Poubelle', max: 2, dmg: 88, aoe: 8.5, tFly: 1.5, grav: 40, range: 62, violence: 12, solidariteCost: 2 },
};

export const PHASE_SUMS_MIN = [5, 6, 6, 6, 7];
// Répartition exacte en secondes des 5 phases de chaque niveau -> somme = 300, 360, 360, 360, 420 s (30 minutes au total)
export const PHASE_DURATIONS = [
  [55, 60, 60, 60, 65],      // N1 = 300 s (5 min)
  [72, 72, 72, 72, 72],      // N2 = 360 s (6 min)
  [68, 72, 74, 72, 74],      // N3 = 360 s (6 min)
  [70, 72, 74, 72, 72],      // N4 = 360 s (6 min)
  [80, 84, 86, 84, 86],      // N5 = 420 s (7 min)
];

export const ENDINGS_META = {
  rue: { title: 'La Rue', full: 'La Rue. Le joueur a tenu la rue, les CRS ont reculé, la manif tient.',
         quote: 'Le joueur a tenu la rue. Les CRS ont reculé. La manif tient.', audio: 'fin_rue' },
  prefecture: { title: 'La Préfecture', full: 'La Préfecture. Le joueur a atteint la préfecture. Il a gagné, mais il a vu des choses.',
                quote: 'Le joueur a atteint la préfecture. Il a gagné, mais il a vu des choses.', audio: 'fin_prefecture' },
  pont: { title: 'Le Pont', full: 'Le Pont. Le joueur a reculé. Il a perdu, mais il n’a pas frappé un homme qui avait peur.',
          quote: 'Le joueur a reculé. Il a perdu, mais il n’a pas frappé un homme qui avait peur.', audio: 'fin_pont' },
};

export const CHOICES_DATA = [
  { id: 1, audio: 'choice_1', prompt: 'Un homme est tombé sous le gaz, au bord du trottoir. Ses yeux brûlent.',
    optA: 'Te baisser et l’aider (1)', optB: 'Continuer avec le cortège (2)' },
  { id: 2, audio: 'choice_2', prompt: 'Un jeune de seize ans tremble au milieu de la rue, un CRS le vise.',
    optA: 'Te jeter devant lui (1)', optB: 'Le crier de partir seul (2)' },
  { id: 3, audio: 'choice_3', prompt: 'Un CRS isolé a retiré son casque. Il a peur. Il ne frappe personne.',
    optA: 'Lui parler calmement (1)', optB: 'Lui lancer un pavé (2)' },
  { id: 4, audio: 'choice_4', prompt: 'Les Piou-Piou te tendent un mortier chargé. La foule te regarde.',
    optA: 'Refuser et poser le mortier (1)', optB: 'Le lancer dans le cordon (2)' },
  { id: 5, audio: 'choice_5', prompt: 'Un blessé gît près de la barricade, la jambe prise sous un bouclier.',
    optA: 'Rester pour le dégager (1)', optB: 'Créer une diversion (2)' },
  { id: 6, audio: 'choice_6', prompt: 'Devant la grille, un gendarme baisse son bouclier. Il a vingt ans et il a peur.',
    optA: 'Baisser ton projectile (1)', optB: 'Hurler contre le mur (2)' },
];

// Niveau -> indices de phases où les choix moraux apparaissent (6 choix répartis sur 5 niveaux)
const CHOICE_SCHEDULE = {
  1: { 1: 0 },              // N1 phase 1 (0-indexée) : choix 1 blessé
  2: { 1: 1 },              // N2 : choix 2 jeune protégé
  3: { 2: 2 },              // N3 : choix 3 parler au CRS
  4: { 1: 3, 3: 4 },        // N4 : choix 4 mortier + choix 5 second blessé
  5: { 2: 5 },              // N5 : choix 6 gendarme apeuré face à la grille
};

const slogans = ['foule_01', 'foule_02', 'foule_03', 'foule_04', 'foule_05', 'foule_06'];
const berthelotLines = ['berthelot_01', 'berthelot_02', 'berthelot_03', 'berthelot_04', 'berthelot_05', 'berthelot_06'];
const prefetLines = ['prefet_01', 'prefet_02', 'prefet_03', 'prefet_04'];

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export class Simulation {
  constructor({ nav, data, routes, audio, world }) {
    this.nav = nav;
    this.data = data;
    this.routes = routes;
    this.audio = audio;
    this.world = world;
    this.hooks = {}; // { onLevelComplete, onChoiceOpen, onGameOver, onEnding }
    this.timeScale = 1;
    this.time = 0;
    this.paused = false;
    this.ended = false;
    this.levelNum = 1;
    this._resetState();
    this._initPools();
  }

  _resetState() {
    this.state = {
      cortege: 76, violence: 10, solidarite: 66, reponse: 0, sante: 100, souffle: 100,
      maskOn: false, maskOwned: true,
      inv: { mortar: 2, stone: 10, bottle: 3, bin: 1, serum: 1, bandage: 2 },
      mercy: 0, hard: 0, choices: [], mercyCount: 0,
      talkedCRS: false, refusedMortar: false, sparedMan: false,
      violencePeak: 10, levelReachedMax: 1, grilleReached: false,
      selectedProj: 'stone',
    };
    this.player = {
      x: 0, z: 0, yaw: 0, speed: 0, invuln: 0, dodgeTimer: 0, dodgeCd: 0, dodging: false,
      healTimer: 0, dirX: 0, dirZ: 1, knockVx: 0, knockVz: 0,
    };
  }

  _initPools() {
    this.allies = Array.from({ length: 34 }, (_, i) => ({
      id: i, x: 0, z: 0, yaw: 0, speed: 0, anim: 'idle', removed: false, state: 'follow',
      offA: (i * 2.39996) % (Math.PI * 2), offR: 7 + (i % 6) * 4.3, helpTarget: -1, throwCd: 2 + (i % 7),
    }));
    this.crs = Array.from({ length: 28 }, (_, i) => ({
      id: i, active: i < 12, x: 0, z: 0, yaw: 0, speed: 0, state: 'defensive', hp: 100, downTimer: 0, captain: i === 0, batonCd: 1,
    }));
    this.wounded = [];
    this.gasZones = [];
    this.fires = [];
    this.projectiles = [];
    this.barricades = [];
    this.pickups = [];
  }

  get groundY() { return (x, z) => this.nav.groundY(x, z); }
  groundYAt(x, z) { return this.nav.groundY(x, z); }

  startLevel(n, opts = {}) {
    const keep = this.state;
    this.levelNum = n;
    keep.levelReachedMax = Math.max(keep.levelReachedMax, n);
    keep.maskOn = false;
    this.routeData = this.routes[n - 1];
    this.phaseDurations = PHASE_DURATIONS[n - 1];
    this.phaseIdx = 0;
    this.phaseProgress = 0;
    this.ended = false;
    this._gameOverFired = false;
    this._lastPrefetPhase = -1;
    this._berthelotOffsetN5 = 0;
    this.paused = false;
    this.pendingChoice = null;
    this.choicesTriggered = new Set(opts.keepChoices ? keep.choices.map(c => c.id) : []);
    this.wounded = [];
    this.gasZones = [];
    this.fires = [];
    this.projectiles = [];
    this.barricades = [];
    this.pickups = [];
    this.policePhase = 'defensive';
    this.chargeTimer = 0;
    this.orderChargeTimer = 0;
    this.policeOrderCd = 9;
    this.repliTimer = 0;
    this.gasSpawnTimer = n === 2 ? 3 : 11;
    this.lbdTimer = 8;
    this.sloganTimer = 7;
    this.banterTimer = 15;
    this.respawnJokeTimer = n === 5 ? 42 : 110;
    this.qte = { active: false, beat: 0, t: 0, period: 1.25, hits: 0 };
    this.qteCd = 0;
    this._playerTalkUntil = 0;
    this._lastDamageAt = -10;
    this._crsWoundedFlag = false;
    this._bottleLineSaid = false;
    this._respawning = false;
    this.wind = { angle: Math.random() * Math.PI * 2, speed: 1.2, timer: 20 };

    const st = this.routeData.start;
    this._placeAtSafe(st[0], st[1]);
    this.checkpoint = { x: this.player.x, z: this.player.z, phaseIdx: 0 };
    this.objectivePoint = { x: this.routeData.phases[0][0], z: this.routeData.phases[0][1], radius: 30 };
    this._setupAlliesAndCRS(true);
    this._spawnLevelPickups();

    if (this.world) this.world.setAtmosphere(n);
    if (this.audio) {
      this.audio.setCortegeUnity(keep.cortege);
      // la musique du niveau démarre avec l'écran de transition ou le jeu
    }
  }

  beginPlay() {
    if (this.audio) {
      const lv = this.data.levels.find(l => l.n === this.levelNum);
      this.audio.playLevelMusic(this.levelNum);
      if (lv) this.audio.speak(lv.objAudio, { priority: true, subtitleText: lv.objective });
      if (this.levelNum === 1) setTimeout(() => { if (!this.ended && this.levelNum === 1) this.audio.speak('camille_03'); }, 9500);
      if (this.levelNum === 5) setTimeout(() => { if (!this.ended && this.levelNum === 5) { this.audio.speak('sacha_09'); } }, 10500);
    }
  }

  _placeAtSafe(x, z) {
    if (this.nav.isWalkable(x, z, false)) { this.player.x = x; this.player.z = z; return; }
    for (let r = 3; r < 80; r += 3) {
      for (let a = 0; a < 12; a++) {
        const nx = x + Math.cos(a / 12 * Math.PI * 2) * r, nz = z + Math.sin(a / 12 * Math.PI * 2) * r;
        if (this.nav.isWalkable(nx, nz, false)) { this.player.x = nx; this.player.z = nz; return; }
      }
    }
    this.player.x = x; this.player.z = z;
  }

  _setupAlliesAndCRS(initial) {
    const cx = this.player.x, cz = this.player.z;
    for (const a of this.allies) {
      a.removed = false; a.helpTarget = -1; a.state = 'follow';
      const rad = a.offR;
      const ang = a.offA + this.levelNum;
      const px = cx + Math.cos(ang) * rad, pz = cz + Math.sin(ang) * rad;
      const ok = this.nav.isWalkable(px, pz, false) ? { x: px, z: pz } : { x: cx, z: cz };
      a.x = ok.x; a.z = ok.z; a.yaw = this.player.yaw;
    }
    this.crowdCenter = { x: cx, z: cz };
    const nActive = [12, 17, 19, 24, 28][this.levelNum - 1];
    const nextPh = this.routeData.phases[0];
    const dirAng = Math.atan2(nextPh[0] - cx, nextPh[1] - cz);
    for (let i = 0; i < this.crs.length; i++) {
      const c = this.crs[i];
      c.active = i < nActive;
      c.hp = 100; c.state = 'defensive'; c.downTimer = 0; c.speed = 0; c.batonCd = 1;
      const row = i === 0 ? -9 : (i % 2) * 5;
      const lat = ((i % 2 === 0 ? i : -i) * 3.1);
      // ligne de CRS positionnée vers l'objectif courant
      const d = 46 + row;
      let lx = cx + Math.sin(dirAng) * d + Math.cos(dirAng) * lat * 1.9;
      let lz = cz + Math.cos(dirAng) * d - Math.sin(dirAng) * lat * 1.9;
      const fx = this.nav.isWalkable(lx, lz, false) ? lx : cx + Math.sin(dirAng) * 22;
      const fz = this.nav.isWalkable(lx, lz, false) ? lz : cz + Math.cos(dirAng) * 22;
      c.x = fx; c.z = fz; c.yaw = dirAng + Math.PI;
    }
    if (this.audio) {
      setTimeout(() => { if (!this.ended && !this.paused) this.audio.speakCooldown('crs_01', 25); }, 2800);
    }
  }

  _spawnLevelPickups() {
    // Flacons de sérum physiologique et un masque de rechange le long du parcours
    const path = this.routeData.path || [];
    const len = path.length;
    for (let i = 0; i < 10; i++) {
      const p = path[Math.min(len - 1, Math.floor((i + 0.5) / 10 * len))] || this.routeData.start;
      const off = (i % 2 === 0 ? 1 : -1) * 7;
      const x = p[0] + off, z = p[1] + off * 0.5;
      const w = this._safePoint(x, z);
      this.pickups.push({ kind: i === 3 ? 'mask' : 'serum', x: w.x, z: w.z, taken: false });
    }
    // 2 poubelles détachées ramassables en matériaux ? Poubelles lancées : réapprovisionnement auto (voir _resupplyTimer)
  }

  _safePoint(x, z) {
    if (this.nav.isWalkable(x, z, false)) return { x, z };
    for (let r = 4; r < 60; r += 4) {
      for (let k = 0; k < 12; k++) {
        const nx = x + Math.cos(k / 12 * 6.283) * r, nz = z + Math.sin(k / 12 * 6.283) * r;
        if (this.nav.isWalkable(nx, nz, false)) return { x: nx, z: nz };
      }
    }
    return { x, z };
  }

  // Déplacement ZQSD/WASD (dx, dz vecteur monde non normalisé, magnitude 0..1)
  applyMove(dx, dz, sprint, dt) {
    const p = this.player;
    if (this.ended || this.paused || this.pendingChoice) { p.speed = 0; return; }
    const mag = Math.min(1, Math.hypot(dx, dz));
    if (mag > 0.01) { p.dirX = dx / mag; p.dirZ = dz / mag; p.yaw = Math.atan2(dx, dz); }

    let vx = 0, vz = 0;
    if (p.dodging) {
      vx = p.dirX * 44; vz = p.dirZ * 44;
    } else if (mag > 0.01) {
      const spd = sprint ? 22.5 : 14.5;
      vx = (dx / mag) * spd * mag; vz = (dz / mag) * spd * mag;
    }
    vx += p.knockVx; vz += p.knockVz;
    p.knockVx *= Math.max(0, 1 - dt * 7); p.knockVz *= Math.max(0, 1 - dt * 7);

    // Collision avec les barricades amies ou ennemies ? Sacha passe entre ses propres barricades, pas à travers.
    const m = this.nav.moveSlide(p.x, p.z, vx * dt, vz * dt, false);
    p.x = m.x; p.z = m.z;
    p.speed = Math.hypot(p.x - (p._lx ?? p.x), p.z - (p._lz ?? p.z)) / Math.max(1e-5, dt);
    p._lx = p.x; p._lz = p.z;

    // Contact direct avec la grille de la Préfecture (N5)
    if (this.levelNum === 5 && Math.hypot(p.x - (-407.5), p.z - 258) < 26) {
      this.state.grilleReached = true;
    }
  }

  faceYaw(yaw) { this.player.yaw = yaw; }

  dodge() {
    const p = this.player;
    if (p.dodgeCd > 0 || this.paused || this.ended || this.pendingChoice) return false;
    p.dodging = true; p.dodgeTimer = 0.34; p.dodgeCd = 1.05; p.invuln = Math.max(p.invuln, 0.62);
    if (this.audio) this.audio.sfx('foule', 0.35);
    return true;
  }

  throwProjectile(type, targetX, targetZ, fromNpc = false, origin = null) {
    const spec = PROJ_TYPES[type];
    if (!spec) return false;
    if (this.paused || this.ended || this.pendingChoice) return false;
    if (!fromNpc) {
      if (this.state.inv[type] <= 0) return false;
      this.state.inv[type] -= 1;
    }
    const ox = origin ? origin.x : this.player.x, oz = origin ? origin.z : this.player.z;
    const oy = (origin && origin.y) || this.nav.groundY(ox, oz) + 4.0;
    let tx = targetX, tz = targetZ;
    let ddx = tx - ox, ddz = tz - oz;
    const dist = Math.hypot(ddx, ddz) || 1;
    if (dist > spec.range) { tx = ox + ddx / dist * spec.range; tz = oz + ddz / dist * spec.range; }
    const T = spec.tFly;
    const gy = this.nav.groundY(tx, tz);
    const vy = (gy - oy + 0.5 * spec.grav * T * T) / T;
    const proj = {
      type, x: ox, y: oy, z: oz, sx: ox, sy: oy, sz: oz, tx, tz, gy,
      vx: (tx - ox) / T, vy, vz: (tz - oz) / T, grav: spec.grav,
      t: 0, T, alive: true, spin: 1 + Math.random(), fromNpc,
    };
    this.projectiles.push(proj);
    if (this.projectiles.length > 36) this.projectiles = this.projectiles.filter(p => p.alive).slice(-36);

    if (!fromNpc) {
      this.state.violence = clamp(this.state.violence + spec.violence, 0, 100);
      this.state.violencePeak = Math.max(this.state.violencePeak, this.state.violence);
      this.state.solidarite = clamp(this.state.solidarite - spec.solidariteCost, 0, 100);
      this.player.yaw = Math.atan2(proj.vx, proj.vz);
      this.player.animThrow = 0.5;
      if (type === 'mortar' && this.audio) this.audio.speakCooldown('piou_02', 30);
      if (this.state.violence > 50) this.audio && this.audio.speakCooldown('camille_02', 32);
    } else {
      // Les manifestants lancent -> la Violence monte aussi (+4), limitée par leur cadence
      this.state.violence = clamp(this.state.violence + 4, 0, 100);
      this.state.violencePeak = Math.max(this.state.violencePeak, this.state.violence);
    }
    return true;
  }

  interact() {
    if (this.paused || this.ended || this.pendingChoice) return false;
    const p = this.player, st = this.state;
    // 1. Aider un blessé à proximité
    let bw = null, bd = 10;
    for (const w of this.wounded) {
      if (w.rescued) continue;
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      if (d < bd) { bd = d; bw = w; }
    }
    if (bw) { this._rescueWounded(bw, true); return true; }

    // 2. Ramasser sérum / masque au sol
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - p.x, pk.z - p.z) < 9) {
        pk.taken = true;
        if (pk.kind === 'mask') { st.maskOwned = true; st.maskOn = true; }
        else if (st.souffle < 78) st.souffle = clamp(st.souffle + 30, 0, 100);
        else st.inv.serum = Math.min(3, st.inv.serum + 1);
        if (this.audio) this.audio.sfx('radio', 0.3);
        return true;
      }
    }

    // 3. Parler à un CRS proche et isolé (apaisement si le CRS n'est pas en pleine charge folle)
    let nearest = null, nd = 15;
    for (const c of this.crs) {
      if (!c.active || c.state === 'down') continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < nd) { nd = d; nearest = c; }
    }
    if (nearest) {
      const closeCount = this.crs.filter(c => c.active && c.state !== 'down' && Math.hypot(c.x - nearest.x, c.z - nearest.z) < 18).length;
      if (nearest.captain || closeCount <= 3 || st.violence < 35) {
        st.violence = clamp(st.violence - 12, 0, 100);
        st.solidarite = clamp(st.solidarite + 5, 0, 100);
        nearest.state = 'defensive'; nearest.calmUntil = this.time + 12;
        st.talkedCRS = true;
        if (this.audio) {
          this.audio.speak('crs_03');
          setTimeout(() => { if (!this.ended) this.audio.speak('rene_06'); }, 3600);
        }
        return true;
      }
    }

    // 4. Sinon utiliser un sérum stocké ou un bandage selon besoin ? Gardons X et R dédiés.
    return false;
  }

  toggleMask() {
    if (!this.state.maskOwned || this.ended || this.paused) return false;
    this.state.maskOn = !this.state.maskOn;
    return true;
  }

  useSerum() {
    if (this.state.inv.serum <= 0 || this.state.souffle > 92 || this.ended || this.paused) return false;
    this.state.inv.serum -= 1;
    this.state.souffle = clamp(this.state.souffle + 30, 0, 100);
    if (this.audio) this.audio.sfx('gaz', 0.25);
    return true;
  }

  useBandage() {
    if (this.state.inv.bandage <= 0 || this.state.sante > 92 || this.ended || this.paused) return false;
    this.state.inv.bandage -= 1;
    this.state.sante = clamp(this.state.sante + 40, 0, 100);
    return true;
  }

  buildBarricade() {
    if (this.paused || this.ended || this.pendingChoice) return false;
    const p = this.player;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const bx = p.x + fx * 6.5, bz = p.z + fz * 6.5;
    if (!this.nav.isWalkable(bx, bz, false)) return false;
    if (this.barricades.filter(b => b.hp > 0).length >= 6) return false;
    this.barricades.push({ x: bx, z: bz, yaw: p.yaw, hp: 140, maxHp: 140 });
    this.state.solidarite = clamp(this.state.solidarite + 4, 0, 100);
    this.state.cortege = clamp(this.state.cortege + 3, 0, 100);
    if (this.audio) { this.audio.speak('sacha_08', { priority: true }); this.audio.sfx('poubelle', 0.8); }
    return true;
  }

  // QTE de rythme du cri de ralliement (Espace)
  qteKey() {
    if (this.paused || this.ended || this.pendingChoice) return false;
    if (!this.qte.active) {
      if (this.qteCd > 0) return false;
      this.qte = { active: true, beat: 0, t: 0, period: 1.25, hits: 0, windowHalf: 0.17 };
      if (this.audio) { this.audio.sfx('foule', 0.75); this.audio.speak('foule_01', { priority: true, subtitleText: 'On est là ! On est là !' }); }
      return true;
    }
    const q = this.qte;
    const p = (q.t % q.period) / q.period;
    const distEdge = Math.min(p, 1 - p); // le cercle atteint l'anneau à la fin du cycle (p≈1/0)
    const good = distEdge < q.windowHalf;
    if (good) q.hits += 1;
    q.beat += 1;
    q.t = 0;
    if (this.audio) this.audio.sfx(good ? 'matraque' : 'radio', good ? 0.4 : 0.15);
    if (q.beat >= 3) this._finishQTE();
    return true;
  }

  _finishQTE() {
    const q = this.qte;
    q.active = false;
    this.qteCd = 10;
    const st = this.state;
    st.cortege = clamp(st.cortege + 7 + q.hits * 6, 0, 100);
    st.solidarite = clamp(st.solidarite + 4 + q.hits * 4, 0, 100);
    st.violence = clamp(st.violence - q.hits * 3, 0, 100);
    if (q.hits >= 2) {
      if (this.audio) this.audio.speak('sacha_10', { priority: true });
      this._playerTalkUntil = this.time + 3;
    } else if (this.audio) this.audio.speakCooldown('sacha_02', 15);
  }

  // Choix moral : opt = 'A' ou 'B'
  choose(opt) {
    const ch = this.pendingChoice;
    if (!ch) return null;
    const isA = opt === 'A' || opt === 1;
    const cid = ch.id;
    const st = this.state;
    st.choices.push({ id: cid, opt: isA ? 'A' : 'B' });
    if (isA) st.mercy += 2; else st.hard += 2;

    switch (cid) {
      case 1: // aider blessé gaz
        if (isA) { st.solidarite += 14; st.cortege += 9; st.violence -= 6; st.mercyCount++; this._healNearestWoundedOrSpawn(); }
        else { st.cortege -= 5; st.solidarite -= 10; st.violence += 6; }
        break;
      case 2: // protéger un jeune
        if (isA) { st.solidarite += 12; st.cortege += 8; st.sante -= 6; st.mercyCount++; }
        else { st.solidarite -= 12; st.cortege -= 6; }
        break;
      case 3: // parler à un CRS
        if (isA) { st.violence = Math.max(0, st.violence - 18); st.solidarite += 9; st.cortege += 6; st.talkedCRS = true; st.mercyCount++; }
        else { st.violence = Math.min(100, st.violence + 15); st.solidarite -= 6; }
        break;
      case 4: // refuser ou lancer le mortier
        if (isA) { st.refusedMortar = true; st.violence = Math.max(0, st.violence - 14); st.solidarite += 5; st.cortege += 5; st.mercyCount++; }
        else {
          st.inv.mortar += 1; // un mortier offert par les Piou-Piou
          this.throwProjectile('mortar', this.player.x + Math.sin(this.player.yaw) * 45, this.player.z + Math.cos(this.player.yaw) * 45);
        }
        break;
      case 5: // second blessé
        if (isA) { st.solidarite += 12; st.cortege += 8; st.mercyCount++; this._rescueOneWounded(); }
        else { st.violence = Math.min(100, st.violence + 10); st.solidarite -= 6; this.orderChargeTimer = 4; }
        break;
      case 6: // gendarme de 20 ans qui a peur
        if (isA) { st.sparedMan = true; st.mercyCount++; st.violence = Math.max(0, st.violence - 20); st.solidarite += 8; st.cortege += 6; }
        else { st.violence = Math.min(100, st.violence + 16); st.solidarite -= 8; }
        break;
    }
    st.violence = clamp(st.violence, 0, 100);
    st.cortege = clamp(st.cortege, 0, 100);
    st.solidarite = clamp(st.solidarite, 0, 100);
    st.sante = clamp(st.sante, 1, 100);
    st.violencePeak = Math.max(st.violencePeak, st.violence);
    this.pendingChoice = null;
    if (this.audio) {
      // Retour vocal immédiat correspondant au choix
      if (isA) this.audio.speak(cid === 3 ? 'camille_01' : 'sacha_01', { priority: true });
      else this.audio.speak(cid === 4 || cid === 6 ? 'camille_02' : 'piou_04', { priority: true });
      setTimeout(() => { if (!this.ended) this.audio.speak('narr_checkpoint'); }, 4200);
    }
    if (this.onChoiceDone) this.onChoiceDone(cid, opt);
    return opt;
  }

  _rescueWounded(w, byPlayer) {
    if (w.rescued) return;
    w.rescued = true;
    w.progress = 1;
    // Libère l'allié correspondant
    const idx = w.allyIdx;
    if (idx !== undefined && this.allies[idx]) { this.allies[idx].removed = false; this.allies[idx].x = w.x + 2; this.allies[idx].z = w.z + 2; }
    this.state.cortege = clamp(this.state.cortege + 7, 0, 100);
    this.state.solidarite = clamp(this.state.solidarite + 8, 0, 100);
    if (byPlayer) { this.player.healTimer = 0.8; }
  }

  _healNearestWoundedOrSpawn() {
    const un = this.wounded.find(w => !w.rescued);
    if (un) this._rescueWounded(un, true);
    else { this.state.sante = clamp(this.state.sante + 18, 0, 100); this.state.souffle = clamp(this.state.souffle + 25, 0, 100); }
  }

  _rescueOneWounded() { this._healNearestWoundedOrSpawn(); }

  spawnWoundedNear(px, pz) {
    this.wounded = this.wounded.filter(w => !w.rescued);
    if (this.wounded.length >= 6) return null;
    const freeSlot = this.allies.find(a => !a.removed && a.id >= 5);
    if (!freeSlot) return null;
    freeSlot.removed = true;
    const w = { id: Math.random(), allyIdx: freeSlot.id, x: freeSlot.x, z: freeSlot.z, yaw: Math.random() * 6.28, progress: 0, age: 0, rescued: false };
    this.wounded.push(w);
    if (this.audio) this.audio.speakCooldown('sacha_05', 28);
    return w;
  }

  spawnGasZone(x, z) {
    // Sphère de 5 à 10 mètres réels
    const rMeters = 5 + Math.random() * 5;
    const r = rMeters * SCALE_U_PER_M;
    this.gasZones.push({ x, z, r, rMeters, life: 22, maxLife: 22 });
    if (this.gasZones.length > 14) this.gasZones.shift();
    if (this.audio) {
      this.audio.sfx('gaz', 0.85);
      this.audio.speakCooldown('crs_05', 22);
      this.audio.speakCooldown('sacha_03', 20, { priority: false });
      if (Math.random() < 0.25) setTimeout(() => { if (!this.ended) this.audio.speakCooldown('rene_01', 50); }, 4500);
    }
  }

  // Fonction pure et documentée des 3 fins selon choix cumulés + confrontation finale
  computeEnding() {
    const st = this.state;
    // « Le Pont » : choix humains majoritaires et refus de frapper l'homme qui avait peur -> recul collectif
    if (st.sparedMan && st.mercy >= 8 && st.hard <= 3) return { key: 'pont', ...ENDINGS_META.pont };
    // « La Préfecture » : contact direct de la grille sous tension / fermeté ou choix violents assumés
    if (st.grilleReached && (st.violencePeak >= 62 || st.hard > st.mercy || !st.sparedMan && st.violence >= 45)) {
      return { key: 'prefecture', ...ENDINGS_META.prefecture };
    }
    // « La Rue » : la rue a tenu
    return { key: 'rue', ...ENDINGS_META.rue };
  }

  _finishLevel() {
    if (this.ended) return;
    this.state.cortege = clamp(this.state.cortege + 10, 0, 100);
    this.state.solidarite = clamp(this.state.solidarite + 8, 0, 100);
    this.state.inv.mortar = Math.min(PROJ_TYPES.mortar.max, this.state.inv.mortar + 1);
    this.state.inv.stone = PROJ_TYPES.stone.max;
    this.state.inv.bottle = Math.min(PROJ_TYPES.bottle.max, this.state.inv.bottle + 2);
    if (this.levelNum === 5) {
      this.ended = true;
      const e = this.computeEnding();
      this.hooks.onEnding && this.hooks.onEnding(e);
    } else {
      if (this.audio) this.audio.speak('sacha_06', { priority: true });
      this.hooks.onLevelComplete && this.hooks.onLevelComplete(this.levelNum);
    }
  }

  resumeCheckpoint() {
    this.ended = false;
    this._gameOverFired = false;
    this.state.cortege = 58; this.state.violence = 14; this.state.solidarite = 52;
    this.state.sante = 100; this.state.souffle = 100; this.state.maskOn = false;
    this.phaseProgress = 0;
    this.phaseIdx = this.checkpoint ? this.checkpoint.phaseIdx : 0;
    const cp = this.checkpoint || { x: this.routeData.start[0], z: this.routeData.start[1] };
    this.player.x = cp.x; this.player.z = cp.z; this.player.invuln = 4;
    const ph = this.routeData.phases[this.phaseIdx];
    this.objectivePoint = { x: ph[0], z: ph[1], radius: 30 };
    this.wounded = []; this.gasZones = []; this.fires = []; this.projectiles = [];
    this._setupAlliesAndCRS(true);
    if (this.audio) this.audio.speak('narr_respawn', { priority: true });
  }

  update(dtRaw) {
    const dt = dtRaw * this.timeScale;
    if (this.paused || this.ended) return;
    // Si un choix moral est ouvert, on suspend le temps pour laisser écouter et décider
    if (this.pendingChoice) return;
    const st = this.state;
    st.reponse = 0; // Barre de Réponse toujours à zéro (running gag tragique)
    if (this.levelNum === 5 && Math.hypot(p.x - (-407.5), p.z - 258) < 26) st.grilleReached = true;

    this.time += dt;
    const p = this.player;
    p.invuln = Math.max(0, p.invuln - dt);
    p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    if (p.dodging) { p.dodgeTimer -= dt; if (p.dodgeTimer <= 0) p.dodging = false; }
    this.qteCd = Math.max(0, this.qteCd - dt);
    this._playerTalkUntil = Math.max(0, this._playerTalkUntil - dt);

    // QTE en cours : défilement du rythme
    if (this.qte.active) {
      this.qte.t += dt;
      if (this.qte.t >= this.qte.period * 1.18) {
        // battement manqué
        this.qte.beat += 1; this.qte.t = 0;
        if (this.qte.beat >= 3) this._finishQTE();
      }
    }

    // Vent aléatoire qui pousse les gaz
    this.wind.timer -= dt;
    if (this.wind.timer <= 0) { this.wind.timer = 20 + Math.random() * 10; this.wind.angle += (Math.random() - 0.5) * 1.8; this.wind.speed = 0.8 + Math.random() * 1.1; }
    for (let i = this.gasZones.length - 1; i >= 0; i--) {
      const z = this.gasZones[i];
      z.life -= dt;
      z.x += Math.cos(this.wind.angle) * this.wind.speed * dt;
      z.z += Math.sin(this.wind.angle) * this.wind.speed * dt;
      if (z.life <= 0) this.gasZones.splice(i, 1);
    }

    // Sacha dans le gaz
    let inGas = false;
    for (const z of this.gasZones) {
      if (Math.hypot(p.x - z.x, p.z - z.z) < z.r * 0.82) { inGas = true; break; }
    }
    this.playerInGas = inGas;
    if (inGas && !st.maskOn) {
      st.souffle = clamp(st.souffle - 2.0 * dt, 0, 100);
      st.sante = clamp(st.sante - 1.0 * dt, 0, 100);
      this._lastDamageAt = this.time;
    } else {
      st.souffle = clamp(st.souffle + 4.2 * dt, 0, 100);
    }
    if (st.souffle <= 0.1) { st.sante = clamp(st.sante - 1.6 * dt, 0, 100); this._lastDamageAt = this.time; }
    if (this.time - this._lastDamageAt > 10) st.sante = clamp(st.sante + 0.55 * dt, 0, 100);

    // Feux
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.life -= dt;
      if (f.life <= 0) this.fires.splice(i, 1);
    }
    for (const b of this.barricades) if (b.hp < 0) b.hp = 0;

    this._updateProjectiles(dt);
    this._updateAllies(dt);
    this._updateCRS(dt);

    // Progression de l'objectif de phase : Sacha doit être dans la zone (ou escorter près du centre du cortège)
    const op = this.objectivePoint;
    const distObj = Math.hypot(p.x - op.x, p.z - op.z);
    const inZone = distObj <= op.radius;
    const phaseTarget = this.phaseDurations[this.phaseIdx];
    if (inZone && st.cortege > 12) {
      // Plus le cortège est uni, plus l'action collective avance vite
      const unityFactor = st.cortege >= 60 ? 1.08 : st.cortege >= 35 ? 1.0 : 0.85;
      this.phaseProgress = clamp(this.phaseProgress + (dt / phaseTarget) * unityFactor, 0, 1);
    } else if (!inZone) {
      this.phaseProgress = Math.max(0, this.phaseProgress - (dt / phaseTarget) * 0.12);
    }

    // Événements périodiques (chants, gaz, LBD, blessés, réapprovisionnement, choix)
    this._timersAndEvents(dt, inZone);

    // Réponse = 0 running gag tragique
    if (this.respawnJokeTimer !== undefined) {
      this.respawnJokeTimer -= dt;
      if (this.respawnJokeTimer <= 0) {
        this.respawnJokeTimer = this.levelNum === 5 ? 52 : 135;
        this.audio && this.audio.speak('narr_reponse', { priority: false });
      }
    }

    // Mort de Sacha (Santé = 0) -> respawn checkpoint
    if (st.sante <= 0) {
      st.sante = 100; st.souffle = 88;
      const cp = this.checkpoint || this.routeData.start;
      this.player.x = cp.x; this.player.z = cp.z; p.invuln = 3.5; this._lastDamageAt = this.time + 2;
      this.gasZones = this.gasZones.filter(z => Math.hypot(z.x - cp.x, z.z - cp.z) > 18);
      this.respawnsCount = (this.respawnsCount || 0) + 1;
      this.audio && this.audio.speak('narr_respawn', { priority: true });
    }

    // Cortège = 0 -> game over
    if (st.cortege <= 0 && !this._gameOverFired) {
      this._gameOverFired = true;
      this.audio && this.audio.speak('narr_gameover', { priority: true });
      this.audio && this.audio.stopMusic();
      this.hooks.onGameOver && this.hooks.onGameOver('cortege');
    }

    // Validation de phase et fin de niveau
    if (this.phaseProgress >= 1) this._completePhase();

    // Chansons partisanes : boucle quand cortège uni, coupées quand dispersé
    if (this.audio) {
      this.audio.setCortegeUnity(st.cortege);
      if (this.audio.chantActive) this.audio.chant.volume = 0.42 * this.audio.volumes.music * this.audio.volumes.master;
    }
  }

  _timersAndEvents(dt, inZone) {
    const st = this.state;
    // Réapprovisionnement discret en munitions du décor (toutes les 26 s un projectile du type sélectionné ou manquant)
    this._resupply = (this._resupply || 26) - dt;
    if (this._resupply <= 0) {
      this._resupply = 26;
      const inv = st.inv;
      for (const k of ['mortar', 'stone', 'bottle', 'bin']) {
        if (inv[k] < Math.max(1, PROJ_TYPES[k].max * 0.4)) { inv[k] += 1; break; }
      }
      if (inv.bandage < 2 && Math.random() < 0.35) inv.bandage += 1;
    }

    // Gaz tirés par les CRS
    this.gasSpawnTimer -= dt;
    if (this.gasSpawnTimer <= 0) {
      const interval = [26, 12, 21, 18, 17][this.levelNum - 1];
      this.gasSpawnTimer = interval * (st.violence > 50 ? 0.75 : 1.1);
      const target = Math.random() < 0.55 ? { x: this.player.x + (Math.random() - 0.5) * 12, z: this.player.z + (Math.random() - 0.5) * 12 } : this.crowdCenter;
      this.spawnGasZone(target.x, target.z);
    }

    // LBD à haute Violence
    this.lbdTimer -= dt;
    if (this.lbdTimer <= 0) {
      this.lbdTimer = st.violence > 45 ? 9 : 18;
      if (st.violence > 40) {
        const shooter = this.crs.find(c => c.active && c.state === 'defensive');
        if (shooter) {
          const distP = Math.hypot(shooter.x - this.player.x, shooter.z - this.player.z);
          this.audio && this.audio.sfx('lbd', 0.8, distP * 0.4);
          this.audio && this.audio.speakCooldown('piou_07', 45);
          if (distP < 85 && this.player.invuln <= 0 && Math.random() < 0.6) {
            const dmg = st.violence > 80 ? 16 : 8;
            st.sante = clamp(st.sante - dmg, 0, 100); this._lastDamageAt = this.time;
          } else if (this.allies.length && Math.random() < 0.5) {
            this.spawnWoundedNear(shooter.x, shooter.z);
          }
        }
      }
    }

    // Apparition de blessés sous la pression
    this._woundTimer = (this._woundTimer || 16) - dt;
    if (this._woundTimer <= 0) {
      this._woundTimer = st.violence > 50 ? 18 : 30;
      if (st.violence > 25 || inGas) this.spawnWoundedNear(this.crowdCenter.x, this.crowdCenter.z);
    }

    // Chants de la foule quand le cortège est uni + banter entre personnages
    this.sloganTimer -= dt;
    if (this.sloganTimer <= 0) {
      this.sloganTimer = 23 + Math.random() * 8;
      if (st.cortege >= 55) {
        const s = slogans[Math.floor(Math.random() * slogans.length)];
        this.audio && this.audio.speak(s);
      }
    }
    this.banterTimer -= dt;
    if (this.banterTimer <= 0) {
      this.banterTimer = 27 + Math.random() * 10;
      const pool = ['rene_03', 'rene_04', 'rene_07', 'rene_02', 'camille_03', 'piou_01', 'piou_05', 'piou_03', 'sacha_01', 'sacha_02'];
      const pick = pool[Math.floor(Math.random() * pool.length)];
      this.audio && this.audio.speak(pick);
    }

    // Ordres vocaux du Capitaine CRS (et phase d'alerte / Berthelot / Préfet)
    this.policeOrderCd -= dt;
    if (this.policeOrderCd <= 0) {
      this.policeOrderCd = 32 + Math.random() * 10;
      const cap = this.crs[0];
      if (cap && cap.active && cap.state !== 'down') {
        const roll = Math.random();
        if (roll < 0.45 || st.violence > 35) {
          this.orderChargeTimer = 12;
          this.audio && this.audio.speak('crs_04');
        } else if (roll < 0.72) {
          this.audio && this.audio.speak('crs_08');
          this._reinforceCRS();
        } else if (roll < 0.86) {
          this.audio && this.audio.speak('crs_02');
        } else {
          this.audio && this.audio.speak('crs_09');
        }
      }
    }

    // Réactions de Camille et du Grand René selon barres
    if (st.cortege < 35) this.audio && this.audio.speakCooldown('camille_06', 45);
    if (st.cortege < 28) { this.audio && this.audio.speakCooldown('camille_04', 50); this.audio && this.audio.speakCooldown('piou_06', 38); }
    if (st.solidarite < 22) this.audio && this.audio.speakCooldown('sacha_02', 35);
    if (st.violence > 72) this.audio && this.audio.speakCooldown('camille_01', 50);

    // Préfet et Mme Berthelot au niveau 5 (et Berthelot en médiation à N1/N4)
    if (this.levelNum === 5) {
      const ph = this.phaseIdx;
      if (this._lastPrefetPhase !== ph) {
        this._lastPrefetPhase = ph;
        setTimeout(() => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(prefetLines[Math.min(3, ph)]); }, 6500);
        if (ph >= 1) {
          const i1 = ((ph - 1) * 2 + (this._berthelotOffsetN5 || 0)) % 6;
          const i2 = (i1 + 1) % 6;
          setTimeout(() => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(berthelotLines[i1]); }, 13500);
          setTimeout(() => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(berthelotLines[i2]); }, 20500);
        }
      }
    } else if (this.levelNum === 1 && !this._berthelotN1Done && this.time > 95) {
      this._berthelotN1Done = true;
      // Communiqué de la Mairie relayé par les radios de négociation
      if (this.audio) {
        this.audio.speak(berthelotLines[0]);
        setTimeout(() => { if (!this.ended && this.levelNum === 1) this.audio.speak(berthelotLines[1]); }, 5000);
        setTimeout(() => { if (!this.ended && this.levelNum === 1) this.audio.speak(berthelotLines[2]); }, 10000);
      }
    }
  }

  _completePhase() {
    const st = this.state;
    this.phaseProgress = 0;
    const curPh = this.phaseIdx;
    if (this.phaseIdx < this.phaseDurations.length - 1) {
      this.phaseIdx += 1;
      const np = this.routeData.phases[this.phaseIdx];
      this.objectivePoint = { x: np[0], z: np[1], radius: 30 };
      // Checkpoint mis à jour à la position validée
      const doneP = this.routeData.phases[curPh];
      this.checkpoint = { x: doneP[0], z: doneP[1], phaseIdx: this.phaseIdx };
      st.cortege = clamp(st.cortege + 6, 0, 100);
      st.solidarite = clamp(st.solidarite + 6, 0, 100);
      st.souffle = clamp(st.souffle + 30, 0, 100);
      if (this.audio) { this.audio.speak('narr_checkpoint'); setTimeout(() => { if (!this.ended && !this.pendingChoice && st.violence < 45) this.audio.speakCooldown('camille_05', 25); }, 4200); }

      // Choix moraux planifiés à l'entrée de cette phase
      const sched = CHOICE_SCHEDULE[this.levelNum] || {};
      const cidIdx = sched[this.phaseIdx];
      if (cidIdx !== undefined && !this.choicesTriggered.has(cidIdx)) {
        this.choicesTriggered.add(cidIdx);
        const ch = CHOICES_DATA[cidIdx];
        this.pendingChoice = ch;
        // Quand le choix moral est lié à un blessé (1 ou 5), on fait apparaître concrètement la victime à côté de Sacha
        if (cidIdx === 0 || cidIdx === 4) this.spawnWoundedNear(this.player.x + 4, this.player.z + 4);
        this.audio && this.audio.speak(ch.audio, { priority: true });
        setTimeout(() => { this.hooks.onChoiceOpen && this.hooks.onChoiceOpen(ch); }, 50);
      }
    } else {
      this._finishLevel();
    }
  }

  // Complétion manuelle/test de phase (même chemin de code que le jeu)
  completeCurrentPhase() { this.phaseProgress = 1; this._completePhase(); }

  _updateAllies(dt) {
    const st = this.state;
    let cx = 0, cz = 0, count = 0;
    for (const a of this.allies) if (!a.removed) { cx += a.x; cz += a.z; count++; }
    const centroidX = count ? cx / count : this.player.x;
    const centroidZ = count ? cz / count : this.player.z;
    if (!this.crowdCenter) this.crowdCenter = { x: centroidX, z: centroidZ };

    const scattered = st.cortege < 30;
    const refusesFollow = st.solidarite < 20;
    const follows = st.solidarite > 50 && !refusesFollow;

    for (let i = 0; i < this.allies.length; i++) {
      const a = this.allies[i];
      if (a.removed) continue;
      let tx, tz, maxSpd = 10;

      // Trouver blessé non secouru à secourir si Solidarité > 70
      let helpW = null;
      if (st.solidarite > 70 && !scattered) {
        let bd = 32;
        for (const w of this.wounded) {
          if (w.rescued) continue;
          const d = Math.hypot(w.x - a.x, w.z - a.z);
          if (d < bd) { bd = d; helpW = w; }
        }
      }

      if (scattered) {
        a.state = 'scatter';
        // fuit vers l'extérieur, loin du centre des CRS et du cortège
        const awayAng = a.offA + Math.sin(this.time * 0.3 + i) * 0.4;
        tx = a.x + Math.cos(awayAng) * 25; tz = a.z + Math.sin(awayAng) * 25;
        maxSpd = 17.5;
      } else if (helpW) {
        a.state = 'help';
        tx = helpW.x + 1.5; tz = helpW.z + 1.2;
        if (Math.hypot(a.x - helpW.x, a.z - helpW.z) < 4.5) {
          helpW.progress = clamp(helpW.progress + dt * 0.34, 0, 1);
          a.speed = 0; a.anim = 'talk';
          if (helpW.progress >= 1) this._rescueWounded(helpW, false);
          continue;
        }
      } else if (refusesFollow) {
        // Solidarité < 20 : les manifestants ne suivent plus le joueur
        a.state = 'hold';
        tx = this.crowdCenter.x + Math.cos(a.offA) * (8 + a.offR * 0.4);
        tz = this.crowdCenter.z + Math.sin(a.offA) * (8 + a.offR * 0.4);
        maxSpd = 5.5;
      } else {
        a.state = 'follow';
        // Formation de cortège orientée vers l'objectif autour de Sacha
        const baseX = follows ? this.player.x : (this.player.x * 0.45 + this.crowdCenter.x * 0.55);
        const baseZ = follows ? this.player.z : (this.player.z * 0.45 + this.crowdCenter.z * 0.55);
        const relAng = a.offA + (follows ? this.time * 0.03 : 0);
        tx = baseX + Math.cos(relAng) * a.offR;
        tz = baseZ + Math.sin(relAng) * a.offR;
        maxSpd = follows ? 16.5 : 12;
      }

      // Les lanceurs manifestants lancent des projectiles si Violence > 40
      a.throwCd -= dt;
      if (st.violence > 40 && a.throwCd <= 0 && (a.id < 6 || i % 3 === 0)) {
        a.throwCd = 6 + Math.random() * 5;
        let nearC = null, nd = 85;
        for (const c of this.crs) {
          if (!c.active || c.state === 'down') continue;
          const d = Math.hypot(c.x - a.x, c.z - a.z);
          if (d < nd) { nd = d; nearC = c; }
        }
        if (nearC && this.time - (this._lastNpcThrow || -99) > 4.5) {
          this._lastNpcThrow = this.time;
          this.throwProjectile('stone', nearC.x, nearC.z, true, { x: a.x, y: this.nav.groundY(a.x, a.z) + 4.2, z: a.z });
          a.anim = 'wave';
          if (this.audio && Math.random() < 0.35) this.audio.speakCooldown('piou_04', 25);
        }
      }

      // Déplacement local + évitement léger des zones de feu
      let dx = tx - a.x, dz = tz - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.4) {
        const spd = Math.min(maxSpd, dist * 1.8);
        dx = dx / dist * spd; dz = dz / dist * spd;
        const mv = this.nav.moveSlide(a.x, a.z, dx * dt, dz * dt, false);
        a.x = mv.x; a.z = mv.z;
        a.speed = spd;
        a.yaw = Math.atan2(dx, dz);
      } else {
        a.speed = 0;
        const ang = Math.atan2(this.objectivePoint.x - a.x, this.objectivePoint.z - a.z);
        a.yaw += (((ang - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 2);
      }
      if (a.anim !== 'talk') a.anim = a.speed > 1.2 ? 'walk' : 'idle';
    }

    // Le barycentre du cortège se met à jour (sauf refus de suivre où il reste sur sa position collective)
    if (!refusesFollow && !scattered) {
      this.crowdCenter.x += (this.player.x - this.crowdCenter.x) * Math.min(1, dt * 0.6);
      this.crowdCenter.z += (this.player.z - this.crowdCenter.z) * Math.min(1, dt * 0.6);
    } else if (scattered) {
      this.crowdCenter.x = centroidX; this.crowdCenter.z = centroidZ;
    }

    // Dégâts du gaz et du feu sur le cortège proche + pression CRS
    let gasHitRatio = 0, nearN = 0;
    for (const a of this.allies) {
      if (a.removed) continue;
      nearN++;
      for (const z of this.gasZones) {
        if (Math.hypot(a.x - z.x, a.z - z.z) < z.r * 0.85) { gasHitRatio++; break; }
      }
      for (const f of this.fires) {
        if (Math.hypot(a.x - f.x, a.z - f.z) < f.r) { st.solidarite = Math.max(0, st.solidarite - dt * 0.5); }
      }
    }
    if (nearN && gasHitRatio > 0) st.cortege = clamp(st.cortege - (gasHitRatio / nearN) * 1.35 * dt, 0, 100);

    // Secours des blessés par le joueur s'il tient proximité et appuie sur E (géré dans interact) ; vieillissement des blessés
    for (const w of this.wounded) {
      if (w.rescued) continue;
      w.age += dt;
      if (w.age > 32) { st.solidarite = clamp(st.solidarite - 0.22 * dt, 0, 100); }
    }
  }

  _updateCRS(dt) {
    const st = this.state;
    const active = this.crs.filter(c => c.active);
    const down = active.filter(c => c.state === 'down').length;
    const cap = this.crs[0];
    const capActive = cap && cap.active && cap.state !== 'down';

    // Repli si Cortège > 80 ou blessés CRS > 30 %
    const crsDownRatio = active.length ? down / active.length : 0;
    if (this.policePhase !== 'repli') {
      if (st.cortege > 80 || crsDownRatio > 0.30) {
        this.policePhase = 'repli';
        this.repliTimer = 11;
        this._crsRepliCheered = false;
        this.audio && this.audio.speak('crs_06', { priority: true });
        setTimeout(() => { if (!this.ended) this.audio && this.audio.speak('sacha_04'); }, 2800);
        if (!capActive || Math.random() < 0.4) setTimeout(() => { if (!this.ended) this.audio.speakCooldown('rene_05', 45); }, 6800);
      } else if (st.violence > 80) {
        // Charge massive (Violence > 80 -> dégâts x2)
        if (this.policePhase !== 'charge' || !this.massChargeActive) {
          if (this.policePhase !== 'charge') this.audio && this.audio.speakCooldown('sacha_07', 25);
        }
        this.policePhase = 'charge'; this.massChargeActive = true; this.chargeTimer = Math.max(this.chargeTimer, 10);
      } else if (st.violence > 60 || this.orderChargeTimer > 0) {
        if (this.policePhase !== 'charge') {
          this.audio && this.audio.speakCooldown('sacha_07', 25);
        }
        this.policePhase = 'charge'; this.massChargeActive = false; this.chargeTimer = Math.max(this.chargeTimer, 9);
      } else if (this.policePhase === 'charge' && this.chargeTimer <= 0) {
        this.policePhase = 'defensive'; this.massChargeActive = false;
      }
    }

    if (this.policePhase === 'repli') {
      this.repliTimer -= dt;
      if (this.repliTimer <= 0) { this.policePhase = 'defensive'; this.massChargeActive = false; }
    }
    if (this.policePhase === 'charge') this.chargeTimer -= dt;
    if (this.orderChargeTimer > 0) this.orderChargeTimer -= dt;
    if (this.policePhase === 'defensive') {
      // Retour progressif de la violence hors action
      st.violence = Math.max(0, st.violence - 0.42 * dt);
    }

    // Direction de repli / ligne CRS
    const op = this.objectivePoint;
    let ccx = this.crowdCenter ? this.crowdCenter.x : this.player.x;
    let ccz = this.crowdCenter ? this.crowdCenter.z : this.player.z;

    for (const c of active) {
      c.batonCd = Math.max(0, c.batonCd - dt);
      if (c.state === 'down') {
        c.downTimer -= dt; c.speed = 0;
        if (c.downTimer <= 0) { c.state = 'repli'; c.hp = 45; c.downTimer = 6; c.reforming = true; }
        continue;
      }
      if (c.reforming) {
        c.downTimer -= dt;
        if (c.downTimer <= 0) { c.reforming = false; c.state = this.policePhase; }
      }
      c.state = this.policePhase;

      let targetX, targetZ, spd = 0;
      const distP = Math.hypot(this.player.x - c.x, this.player.z - c.z);

      if (c.state === 'charge') {
        // Capitaine et majorité visent Sacha (cible prioritaire ordonnée par le capitaine)
        const aimSacha = c.captain || this.orderChargeTimer > 0 || (c.id % 3 !== 0);
        let tgt = { x: this.player.x, z: this.player.z };
        if (!aimSacha) {
          let best = null, bd = 999;
          for (const a of this.allies) {
            if (a.removed) continue;
            const d = Math.hypot(a.x - c.x, a.z - c.z);
            if (d < bd) { bd = d; best = a; }
          }
          if (best) tgt = best;
        }
        targetX = tgt.x; targetZ = tgt.z; spd = 15.2;

        // Barricades bloquent la charge des CRS
        for (const b of this.barricades) {
          if (b.hp <= 0) continue;
          const d = Math.hypot(b.x - c.x, b.z - c.z);
          if (d < 7.5) {
            // Barricade devant les CRS : on s'arrête et on la détruit
            targetX = c.x; targetZ = c.z; spd = 0;
            b.hp -= (st.violence > 80 ? 34 : 18) * dt;
            if (c.batonCd <= 0) { c.batonCd = 1.4; this.audio && this.audio.sfx('matraque', 0.5, d); }
            break;
          }
        }

        if (spd > 0) {
          const dd = Math.hypot(targetX - c.x, targetZ - c.z);
          if (dd < 4.8) {
            spd = 0;
            if (c.batonCd <= 0) {
              c.batonCd = 1.35;
              this.audio && this.audio.sfx('matraque', 0.75, distP);
              if (tgt === this.player) {
                if (this.player.invuln <= 0) {
                  const dmg = (st.violence > 80 ? 22 : 11); // x2 si Violence > 80 (charge massive)
                  st.sante = clamp(st.sante - dmg, 0, 100); this._lastDamageAt = this.time;
                  this.player.invuln = 0.45;
                  const kx = (this.player.x - c.x) / Math.max(1, dd), kz = (this.player.z - c.z) / Math.max(1, dd);
                  this.player.knockVx += kx * 12; this.player.knockVz += kz * 12;
                }
              } else {
                // CRS frappe un manifestant : risque de blessure et baisse de Cortège
                st.cortege = clamp(st.cortege - 0.9, 0, 100);
                st.solidarite = clamp(st.solidarite - 0.5, 0, 100);
                if (Math.random() < 0.22) this.spawnWoundedNear(tgt.x, tgt.z);
              }
            }
          }
        }
      } else if (c.state === 'repli') {
        // Recul loin du cortège
        const fx = c.x - ccx, fz = c.z - ccz, dd = Math.hypot(fx, fz) || 1;
        targetX = c.x + fx / dd * 35; targetZ = c.z + fz / dd * 35;
        spd = 12.5;
        st.cortege = clamp(st.cortege + 0.18 * dt, 0, 95); // victoire morale tandis qu'ils reculent
      } else {
        // Position défensive : ligne de boucliers entre le cortège et l'objectif / place
        const row = c.captain ? 22 : 0;
        const lat = ((c.id % 2 === 0 ? 1 : -1) * Math.ceil(c.id / 2)) * 4.4;
        const dx = op.x - ccx, dz = op.z - ccz, dl = Math.hypot(dx, dz) || 1;
        const nx = dx / dl, nz = dz / dl;
        const standOff = this.levelNum === 4 || this.levelNum === 5 ? 36 : 34;
        targetX = ccx + nx * (standOff + row) + nz * lat * 1.4;
        targetZ = ccz + nz * (standOff + row) - nx * lat * 1.4;
        if (!this.nav.isWalkable(targetX, targetZ, false)) { targetX = c.x; targetZ = c.z; }
        spd = distP < 14 ? 3.6 : 2.6; // avancée de pression lente du dispositif
      }

      const ddx = targetX - c.x, ddz = targetZ - c.z, dist = Math.hypot(ddx, ddz);
      if (dist > 1.2 && spd > 0) {
        const s = Math.min(spd, dist * 2.5);
        const mv = this.nav.moveSlide(c.x, c.z, (ddx / dist) * s * dt, (ddz / dist) * s * dt, false);
        // Séparation simple entre CRS pour éviter l'empilement
        c.x = mv.x; c.z = mv.z;
        c.speed = s;
        c.yaw = Math.atan2(ddx, ddz);
      } else {
        c.speed = 0;
        if (c.state !== 'repli') c.yaw = Math.atan2(ccx - c.x, ccz - c.z);
      }

      // CRS touchés par les flammes de bouteilles
      for (const f of this.fires) {
        if (Math.hypot(c.x - f.x, c.z - f.z) < f.r) {
          c.hp -= 14 * dt;
          if (c.hp <= 0) this._downCRS(c);
        }
      }
      // CRS en difficulté vocalement
      if (crsDownRatio > 0.2) this.audio && this.audio.speakCooldown('crs_07', 50);
      if (st.cortege > 75) this.audio && this.audio.speakCooldown('crs_07', 60);
    }

    // Cohésion douce du dispositif CRS (évite qu'ils se collent tous en un point)
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      if (a.state === 'down') continue;
      for (let j = i + 1; j < active.length; j++) {
        const b = active[j];
        if (b.state === 'down') continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
        if (d < 2.6 && d > 0.001) {
          const push = (2.6 - d) * 0.5;
          a.x -= dx / d * push; a.z -= dz / d * push;
          b.x += dx / d * push; b.z += dz / d * push;
        }
      }
    }
  }

  _downCRS(c) {
    if (c.state === 'down') return;
    c.state = 'down'; c.hp = 0; c.downTimer = 17; c.speed = 0;
  }

  _reinforceCRS() {
    // Rappelle un CRS au sol ou en repli vers la ligne (renforts)
    const cand = this.crs.find(c => c.active && (c.state === 'down' || c.reforming));
    if (cand) { cand.state = 'defensive'; cand.reforming = false; cand.hp = 85; cand.x = this.objectivePoint.x; cand.z = this.objectivePoint.z + 35; }
  }

  _updateProjectiles(dt) {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.t += dt;
      p.x += p.vx * dt; p.z += p.vz * dt;
      p.vy -= p.grav * dt; p.y += p.vy * dt;
      p.spin += dt * 4;
      const gy = this.nav.groundY(p.x, p.z);

      // Impact direct en vol contre un CRS pour les pavés précis
      let hitCRS = null;
      if (!p.fromNpc || true) {
        for (const c of this.crs) {
          if (!c.active || c.state === 'down') continue;
          if (Math.hypot(c.x - p.x, c.z - p.z) < 2.6 && p.y < this.nav.groundY(c.x, c.z) + 5.2) { hitCRS = c; break; }
        }
      }
      if (hitCRS || p.y <= gy + 0.35 || p.t >= p.T + 0.4) {
        p.alive = false;
        this._projectileImpact(p, gy);
      }
    }
    this.projectiles = this.projectiles.filter(p => p.alive || p.t < p.T + 0.5);
    if (this.projectiles.length > 36) this.projectiles.splice(0, this.projectiles.length - 36);
  }

  _projectileImpact(p, gy) {
    const spec = PROJ_TYPES[p.type];
    const rad = spec.aoe;
    const iy = Math.max(gy, p.y);
    let hits = 0;
    for (const c of this.crs) {
      if (!c.active || c.state === 'down') continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d <= rad + (p.type === 'stone' ? 1.8 : 0)) {
        // Le lanceur de la foule n'inflige que des dégâts de pavé standards
        const dmg = spec.dmg * (d < rad * 0.5 ? 1 : 0.7);
        c.hp -= dmg;
        // Repousse physique à l'impact
        const nx = (c.x - p.x) / Math.max(0.5, d), nz = (c.z - p.z) / Math.max(0.5, d);
        const push = p.type === 'mortar' || p.type === 'bin' ? 6.5 : 2.2;
        c.x += nx * push; c.z += nz * push;
        hits++;
        if (c.hp <= 0) this._downCRS(c);
      }
    }
    if (spec.fire) {
      this.fires.push({ x: p.x, z: p.z, r: spec.aoe * 0.85, life: 14 });
      if (this.fires.length > 12) this.fires.shift();
      this.audio && this.audio.sfx('vitre', 0.8);
      setTimeout(() => { this.audio && this.audio.sfx('incendie', 0.65); }, 320);
      this.state.violence = Math.min(100, this.state.violence + 2);
    } else if (p.type === 'mortar') {
      this.audio && this.audio.sfx('mortier', 1.0);
    } else if (p.type === 'bin') {
      this.audio && this.audio.sfx('poubelle', 0.95);
      this.audio && this.audio.sfx('mortier', 0.4);
    } else {
      this.audio && this.audio.sfx('matraque', 0.65);
    }
    if (this.world && this.world.spawnImpact) {
      this.world.spawnImpact(p.x, iy + 1.5, p.z, p.type === 'mortar' ? 0xffcf75 : 0xdad4c8, p.type === 'mortar' ? 13 : 5.5);
    }
    // Le cortège apprécie quand les CRS reculent sous les projectiles, mais ça réduit Solidarité de Camille
    if (hits > 0 && this.state.violence < 55) this.state.cortege = clamp(this.state.cortege + Math.min(2, hits * 0.4), 0, 100);
  }

  // Pour l'interface et les tests
  get inv() { return this.state.inv; }
  get hudState() {
    const st = this.state;
    return {
      cortege: st.cortege, violence: st.violence, solidarite: st.solidarite, reponse: 0,
      sante: st.sante, souffle: st.souffle,
      massCharge: st.violence > 80,
      policePhase: this.policePhase,
      levelNum: this.levelNum, phaseIdx: this.phaseIdx, phaseCount: this.phaseDurations.length,
      phaseProgress: this.phaseProgress, inZone: Math.hypot(this.player.x - this.objectivePoint.x, this.player.z - this.objectivePoint.z) <= this.objectivePoint.radius,
      windAngle: this.wind.angle, windSpeed: this.wind.speed,
      qte: this.qte, qteCd: this.qteCd,
      maskOn: st.maskOn, inGas: !!this.playerInGas,
      objectiveDist: Math.hypot(this.player.x - this.objectivePoint.x, this.player.z - this.objectivePoint.z),
    };
  }
}
