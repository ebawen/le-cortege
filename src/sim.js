// Simulation — La Boucle : Le Cortège
import { IncidentDirector } from './director.js';
import { setupStage, tickStage, rallyNearByCry, rallyAllies } from './campaign.js';
// Mécaniques conformes au cahier des charges : 6 barres, foule, CRS, gaz, projectiles, barricades, choix moraux, 3 fins.

export const SCALE_U_PER_M = 1.0; // 1 personne de 1,75 m = 5,05 unités monde

export const PROJ_TYPES = {
  mortar: { key: 'mortar', label: 'Mortier d’artifice', max: 3, dmg: 50, aoe: 5.2, grav: 14, range: 32, tFly: 1.0, violence: 15, solidariteCost: 3, keyNum: 3 },
  stone:  { key: 'stone', label: 'Pavé', max: 10, dmg: 22, aoe: 1.3, grav: 14, range: 26, tFly: 0.85, violence: 5, solidariteCost: 1, keyNum: 4 },
  bottle: { key: 'bottle', label: 'Bouteille incendiaire', max: 5, dmg: 18, aoe: 3.2, grav: 14, range: 23, tFly: 0.95, violence: 9, solidariteCost: 2, fire: true, keyNum: 5 },
  bin:    { key: 'bin', label: 'Poubelle', max: 2, dmg: 46, aoe: 3.8, grav: 14, range: 13, tFly: 1.05, violence: 12, solidariteCost: 2, keyNum: 6 },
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

const slogans = ['foule_01', 'foule_02', 'foule_03', 'foule_07', 'foule_09', 'foule_10', 'foule_11', 'foule_12', 'foule_13', 'foule_14', 'foule_17', 'foule_18', 'foule_20', 'foule_21', 'foule_23', 'foule_24', 'foule_25', 'foule_26', 'foule_28'];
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
      healTimer: 0, dirX: 0, dirZ: 1, knockVx: 0, knockVz: 0, hurtAt: -99, hurtDirX: 0, hurtDirZ: 1, hurtPower: 0, pushAnimAt: -99, bumpAt: -99,
    };
  }

  _initPools() {
    this.allies = Array.from({ length: 34 }, (_, i) => ({
      id: i, x: 0, z: 0, yaw: 0, speed: 0, anim: 'idle', removed: false, state: 'follow',
      offA: (i * 2.39996) % (Math.PI * 2), offR: 2.2 + (i % 4) * 1.05, helpTarget: -1, throwCd: 2 + (i % 7), hp: 100, maxHp: 100, lastHitAt: -99,
    }));
    this.crs = Array.from({ length: 28 }, (_, i) => ({
      id: i, active: i < 12, x: 0, z: 0, yaw: 0, speed: 0, state: 'defensive', hp: 100, maxHp: 100, lastHitAt: -99, downTimer: 0, captain: i === 0, batonCd: 1,
    }));
    this.wounded = [];
    this.gasZones = [];
    this.fires = [];
    this.projectiles = [];
    this.barricades = [];
    this.pickups = [];
  }

  get groundY() { return (x, z) => this.nav.groundY(x, z); }
  _later(ms, fn) {
    if (!this._simTimers) this._simTimers = [];
    this._simTimers.push({ at: this.time + Math.max(0, ms) / 1000, sid: this._sessionId, fn });
  }

  groundYAt(x, z) { return this.nav.groundY(x, z); }

  startLevel(n, opts = {}) {
    this._trail = []; this._cortegeLoose = false;
    this._sessionId = (this._sessionId || 0) + 1;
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
    this._simTimers = []; this._choiceDeadline = 0; this._phaseStartTime = this.time;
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
    this.gasSpawnTimer = n === 2 ? 12 : 24;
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
    this.objectivePoint = { x: this.routeData.phases[0][0], z: this.routeData.phases[0][1], radius: 15 };
    this.isolatedTimer = 0;
    this.nearCops = 0; this.nearMates = 8; this.matesClose = 6; this.crowdDist = 4; this._pushCd = 0; this.crowdShieldUntil = 0;
    keep.cortege = Math.max(keep.cortege || 0, 45);
    keep.sante = Math.max(keep.sante || 0, 70);
    keep.souffle = Math.max(keep.souffle || 0, 60);
    this._setupAlliesAndCRS(true);
    this.rallyPoints = []; this.stageClearIds = []; this.stageHint = '';
    setupStage(this); tickStage(this, 0, false);
    this._spawnLevelPickups();

    if (!this.director) this.director = new IncidentDirector(this);
    this.director.reset();
    this.incident = null;
    if (this.world) this.world.setAtmosphere(n);
    if (this.audio) {
      this.audio.setCortegeUnity(keep.cortege);
      // la musique du niveau démarre avec l'écran de transition ou le jeu
    }
  }

  beginPlay() {
    this._later(13000, () => { if (this.levelNum === 1) this.audio && this.audio.speakCooldown('camille_03', 20); });
    if (this.levelNum === 5) this._later(16000, () => { if (this.levelNum === 5) this.audio && this.audio.speakCooldown('sacha_09', 20); });
    if (this.audio) {
      const lv = this.data.levels.find(l => l.n === this.levelNum);
      this.audio.playLevelMusic(this.levelNum);
      if (lv) this.audio.speak(lv.objAudio, { priority: true });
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
    const nAllies = [18, 20, 22, 22, 24][this.levelNum - 1];
    while (this.allies.length < 34) this.allies.push({ id: this.allies.length, offA: 0, offR: 4 });
    for (let i = 0; i < this.allies.length; i++) {
      const a = this.allies[i];
      const jitter = Math.sin(i * 12.9898 + this.levelNum * 4.1) * 0.48;
      a.offA = (i / nAllies) * Math.PI * 2 + jitter;
      a.offR = 1.85 + ((i * 5) % 9) * 0.52 + ((i * 3) % 4) * 0.22;
      a.active = i < nAllies; a.removed = i >= nAllies;
      a.speed = 0; a.throwCd = 3 + (i % 5); a.anim = 'idle';
      const ax = this.player.x + Math.cos(a.offA) * a.offR;
      const az = this.player.z + Math.sin(a.offA) * a.offR;
      const ok = this.nav.isWalkable(ax, az, false) ? { x: ax, z: az } : { x: this.player.x, z: this.player.z };
      a.x = ok.x; a.z = ok.z; a.yaw = this.player.yaw;
      a.state = 'follow';
      a.hp = 100; a.maxHp = 100; a.lastHitAt = -99; a.downTimer = 0; a.kx = 0; a.kz = 0;
    }
    const cx = this.player.x, cz = this.player.z;
    this.crowdCenter = { x: cx, z: cz };
    const nActive = [14, 18, 20, 24, 28][this.levelNum - 1];
    const nextPh = this.routeData.phases[0];
    const dirAng = Math.atan2(nextPh[0] - cx, nextPh[1] - cz);
    for (let i = 0; i < this.crs.length; i++) {
      const c = this.crs[i];
      c.active = i < nActive;
      c.hp = 100; c.maxHp = 100; c.lastHitAt = -99; c.reforming = false; c.state = 'defensive'; c.downTimer = 0; c.speed = 0; c.batonCd = 1;
      c.captain = (i === 0);
      const cols = Math.max(4, Math.floor(Math.sqrt(nActive) * 2));
      const col = i % cols, row = Math.floor(i / cols);
      const lat = (col - (cols - 1) / 2) * 1.35;
      const d = 26 + row * 1.4;
      let lx = cx + Math.sin(dirAng) * d + Math.cos(dirAng) * lat;
      let lz = cz + Math.cos(dirAng) * d - Math.sin(dirAng) * lat;
      if (!this.nav.isWalkable(lx, lz, false)) {
        lx = cx + Math.sin(dirAng) * 16; lz = cz + Math.cos(dirAng) * 16;
      }
      c.x = lx; c.z = lz; c.yaw = dirAng + Math.PI;
    }
    if (this.audio) {
      this._later(3800, () => { if (!this.ended && !this.paused) this.audio.speakCooldown('crs_01', 28); });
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
    if (this.ended || this.paused) { p.speed = 0; return; }
    const mag = Math.min(1, Math.hypot(dx, dz));
    if (mag > 0.01) { p.dirX = dx / mag; p.dirZ = dz / mag; p.yaw = Math.atan2(dx, dz); }

    let vx = 0, vz = 0;
    if (p.dodging) {
      vx = p.dirX * 12.5; vz = p.dirZ * 12.5;
    } else if (mag > 0.01) {
      const groupNear = this.allies.filter(a => !a.removed && a.hp > 0 && Math.hypot(a.x - p.x, a.z - p.z) < 16).length >= 5;
      const boost = groupNear ? 1.2 : 1.0; // élan de la foule groupée autour de Sacha
      const spd = (sprint ? 6.6 : 3.8) * boost;
      vx = (dx / mag) * spd * mag; vz = (dz / mag) * spd * mag;
    }
    vx += p.knockVx; vz += p.knockVz;
    p.knockVx *= Math.max(0, 1 - dt * 7); p.knockVz *= Math.max(0, 1 - dt * 7);

    // Collision avec les barricades amies ou ennemies ? Sacha passe entre ses propres barricades, pas à travers.
    const m = this.world && this.world.moveActor ? this.world.moveActor(p.x, p.z, vx * dt, vz * dt, 0.33) : this.nav.moveSlide(p.x, p.z, vx * dt, vz * dt, false);
    p.x = m.x; p.z = m.z;
    p.speed = Math.hypot(p.x - (p._lx ?? p.x), p.z - (p._lz ?? p.z)) / Math.max(1e-5, dt);
    p._lx = p.x; p._lz = p.z;

    // Contact direct avec la grille de la Préfecture (N5)
    if (this.levelNum === 5 && Math.hypot(p.x - (-407.5), p.z - 258) < 12) {
      this.state.grilleReached = true;
    }
  }

  faceYaw(yaw) { this.player.yaw = yaw; }

  _separatePlayerCRS() {
    const p = this.player;
    for (const c of this.crs) {
      if (!c.active || c.state === 'down' || c.hp <= 0 || (c.pushedUntil || 0) > this.time) continue;
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
      const minD = 0.95;
      if (d < minD) {
        const ux = d > 1e-3 ? dx / d : Math.sin(p.yaw), uz = d > 1e-3 ? dz / d : Math.cos(p.yaw);
        const push = (minD - d) + 0.03;
        const mv = this.nav.moveSlide(p.x, p.z, ux * push, uz * push, false);
        p.x = mv.x; p.z = mv.z;
      }
    }
  }

  dodge() {
    const p = this.player;
    if (p.dodgeCd > 0 || this.paused || this.ended) return false;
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
    const oy = (origin && origin.y) || this.nav.groundY(ox, oz) + 1.45;
    let tx = targetX, tz = targetZ;
    let ddx = tx - ox, ddz = tz - oz;
    const dist = Math.hypot(ddx, ddz) || 1;
    if (dist > spec.range) { tx = ox + ddx / dist * spec.range; tz = oz + ddz / dist * spec.range; }
    const dUse = Math.min(dist, spec.range); const T = Math.max(0.35, Math.min(1.5, dUse / 24));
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
      if (type === 'mortar' && this.audio) {
        this.audio.speakCooldown('piou_02', 30);
        if (st.cortege >= 50) this.audio.playContextRNChant && this.audio.playContextRNChant();
      }
      if (this.state.violence > 50) this.audio && this.audio.speakCooldown('camille_02', 32);
    } else {
      // Les manifestants lancent -> la Violence monte aussi (+4), limitée par leur cadence
      this.state.violence = clamp(this.state.violence + 4, 0, 100);
      this.state.violencePeak = Math.max(this.state.violencePeak, this.state.violence);
    }
    return true;
  }

  getInteractHint() {
    if (this.paused || this.ended || this.pendingChoice) return null;
    const p = this.player;
    // 1. Camarade a 0 PV a relever
    let ba = null, bad = 5.5;
    for (const a of this.allies) {
      if (a.removed || a.hp === undefined || a.hp > 0) continue;
      const d = Math.hypot(a.x - p.x, a.z - p.z);
      if (d < bad) { bad = d; ba = a; }
    }
    if (ba) return { kind: 'saveAlly', label: 'Sauver', fx: '+Santé, +Cortège', ref: ba };
    // 2. Blesse au sol a secourir
    let bw = null, bd = 5.5;
    for (const w of this.wounded) {
      if (w.rescued) continue;
      const d = Math.hypot(w.x - p.x, w.z - p.z);
      if (d < bd) { bd = d; bw = w; }
    }
    if (bw) return { kind: 'saveWounded', label: 'Sauver', fx: '+Santé, +Cortège', ref: bw };
    // 3. Kit au sol
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - p.x, pk.z - p.z) < 3.6) return { kind: 'pickup', label: 'Prendre', fx: 'Soin / Masque', ref: pk };
    }
    // 4. CRS au contact a frapper / ecarter physiquement
    if (!this._pushCd || this.time >= this._pushCd) {
      let pc = null, pd = 5.6;
      for (const c of this.crs) {
        if (!c.active || c.state === 'down' || c.hp <= 0) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < pd) { pd = d; pc = c; }
      }
      if (pc) return { kind: 'pushCRS', label: 'Écarter', fx: '−34 PV CRS', ref: pc };
    }
    return null;
  }

  interact() {
    if (this.paused || this.ended || this.pendingChoice) return false;
    const p = this.player, st = this.state;
    const t = this.getInteractHint();
    if (t) {
      if (t.kind === 'saveAlly') {
        const a = t.ref;
        const sp = Math.hypot(a.x - p.x, a.z - p.z) > 2.5 ? this._safePoint(p.x + 2.2, p.z + 1.5) : { x: a.x, z: a.z };
        a.x = sp.x; a.z = sp.z; a.removed = false; a.active = true;
        a.hp = 85; a.maxHp = 100; a.state = 'follow'; a.downTimer = 0; a.lastHitAt = this.time;
        st.sante = clamp(st.sante + 12, 0, 100);
        st.cortege = clamp(st.cortege + 12, 0, 100);
        st.violence = clamp(st.violence - 8, 0, 100);
        if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.07, 0, 1);
        this.audio && this.audio.sfx('foule', 0.75);
        this.onToast && this.onToast('Camarade relevé ! Santé +12 · Cortège +12' + (this.stageKind === 'march' ? ' · Zone avancée !' : ''));
        return true;
      }
      if (t.kind === 'saveWounded') {
        this._rescueWounded(t.ref, true);
        st.sante = clamp(st.sante + 10, 0, 100);
        st.cortege = clamp(st.cortege + 8, 0, 100);
        if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.07, 0, 1);
        this.onToast && this.onToast('Blessé secouru ! Santé +10 · Cortège +' + 8 + (this.stageKind === 'march' ? ' · Zone avancée !' : ''));
        return true;
      }
      if (t.kind === 'pickup') {
        const pk = t.ref;
        pk.taken = true;
        if (pk.kind === 'mask') { st.maskOwned = true; st.maskOn = true; }
        else if (st.souffle < 78) st.souffle = clamp(st.souffle + 30, 0, 100);
        else st.inv.serum = Math.min(3, st.inv.serum + 1);
        if (this.audio) this.audio.sfx('radio', 0.3);
        this.onToast && this.onToast('Matériel ramassé (sérum / masque).');
        return true;
      }
      if (t.kind === 'pushCRS') {
        const c = t.ref;
        const dx = c.x - p.x, dz = c.z - p.z, dd = Math.hypot(dx, dz) || 1;
        this._pushCd = this.time + 0.45;
        p.pushAnimAt = this.time; // geste visible d'écarter
        c.hp -= 40;
        c.lastHitAt = this.time;
        this._markHurt(c, p.x, p.z, 1.3);
        this._spawnImpactFX(c.x, c.z, 'push', 1.25);
        c.kx = (c.kx || 0) + (dx / dd) * 10.5; c.kz = (c.kz || 0) + (dz / dd) * 10.5; // projection physique amortie
        c.swingTarget = null; c.swingAt = -99; c.swingResolved = true; // le choc interrompt la levée de matraque
        this.audio && this.audio.sfx('matraque', 0.85, dd);
        if (c.hp <= 0) {
          this._downCRS(c);
        } else {
          const op = this.objectivePoint, rad = op ? (op.radius || 12) : 12;
          c.pushedUntil = this.time + 1.5;
          c.state = 'pushed';
          // En étape JAUNE, le CRS repousse cherche à reculer HORS du rond JAUNE (et non à y rester debout)
          if (this.stageKind === 'march' && op && Math.hypot(c.x - op.x, c.z - op.z) < rad + 1) {
            let fx = c.x - op.x, fz = c.z - op.z, fd = Math.hypot(fx, fz);
            if (fd < 0.2) { fx = dx; fz = dz; fd = dd; }
            const rp = this._safePoint(op.x + (fx / fd) * (rad + 5), op.z + (fz / fd) * (rad + 5));
            c.pushRestX = rp.x; c.pushRestZ = rp.z; c.pushForT = c.pushedUntil;
          } else {
            const rp = this._safePoint(c.x + (dx / dd) * 4, c.z + (dz / dd) * 4);
            c.pushRestX = rp.x; c.pushRestZ = rp.z; c.pushForT = c.pushedUntil;
          }
          c.batonCd = Math.max(c.batonCd || 0, 3.2);
        }
        st.violence = clamp(st.violence + 2, 0, 100);
        st.cortege = clamp(st.cortege + 3, 0, 100);
        if (this.stageKind === 'march' && Math.hypot(p.x - this.objectivePoint.x, p.z - this.objectivePoint.z) <= this.objectivePoint.radius) {
          this.phaseProgress = clamp(this.phaseProgress + 0.02, 0, 1);
        }
        this.onToast && this.onToast((c.hp <= 0 ? 'CRS mis au tapis !' : 'CRS écarté (−40 PV) !') + (this.stageKind === 'march' ? ' Pousse hors du rond.' : ''));
        return true;
      }
    }
    if (this.director && this.director.tryInteract()) return true;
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
    if (this.paused || this.ended) return false;
    const p = this.player;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const bx = p.x + fx * 2.8, bz = p.z + fz * 2.8;
    if (!this.nav.isWalkable(bx, bz, false)) return false;
    if (this.barricades.filter(b => b.hp > 0).length >= 6) return false;
    this.barricades.push({ x: bx, z: bz, yaw: p.yaw, hp: 140, maxHp: 140 });
    this.state.solidarite = clamp(this.state.solidarite + 4, 0, 100);
    this.state.cortege = clamp(this.state.cortege + 3, 0, 100);
    if (this.audio) { this.audio.speakCooldown('sacha_08', 18); this.audio.sfx('poubelle', 0.8); }
    return true;
  }

  // Cri de ralliement militant : 1 pression = effet immediat (plus de QTE a anneaux bloquant le joueur)
  qteKey() {
    if (this.paused || this.ended || this.pendingChoice) return false;
    if (this.qteCd > 0) return false;
    this.qte.active = false;
    this.qteCd = 9;
    const st = this.state;
    st.cortege = clamp(st.cortege + 24, 0, 100);
    st.solidarite = clamp(Math.max(st.solidarite, 24) + 16, 0, 100);
    this._cortegeLoose = false;
    st.violence = clamp(st.violence - 8, 0, 100);
    st.souffle = clamp(st.souffle + 25, 0, 100);
    let revived = 0;
    for (const a of this.allies) {
      if (a.removed) continue;
      if (a.hp <= 0 && revived < 5 && Math.hypot(a.x - this.player.x, a.z - this.player.z) < 38) {
        a.hp = 55; a.state = 'follow'; a.downTimer = 0; a.lastHitAt = this.time; revived++;
      } else if (a.state === 'hold' || a.state === 'flee') {
        a.state = 'follow';
      }
    }
    const rallied = rallyNearByCry(this, 30);
    let pushedCount = 0;
    const opCry = this.objectivePoint, radCry = opCry ? (opCry.radius || 12) : 12;
    for (const c of this.crs) {
      if (!c.active || c.state === 'down' || c.hp <= 0) continue;
      const d = Math.hypot(c.x - this.player.x, c.z - this.player.z);
      const inCryRing = this.stageKind === 'march' && opCry && Math.hypot(this.player.x - opCry.x, this.player.z - opCry.z) < radCry && Math.hypot(c.x - opCry.x, c.z - opCry.z) < radCry;
      if (d < 11.5 || inCryRing) {
        pushedCount++;
        let destX, destZ;
        if (inCryRing) {
          let fx = c.x - opCry.x, fz = c.z - opCry.z, fd = Math.hypot(fx, fz);
          if (fd < 0.2) { fx = c.x - this.player.x; fz = c.z - this.player.z; fd = d || 1; }
          destX = opCry.x + (fx / fd) * (radCry + 6); destZ = opCry.z + (fz / fd) * (radCry + 6);
        } else {
          const fx = (c.x - this.player.x) / d, fz = (c.z - this.player.z) / d;
          destX = c.x + fx * 10; destZ = c.z + fz * 10;
        }
        const rp = this._safePoint(destX, destZ);
        c.pushedUntil = this.time + 9.5; c.pushRestX = rp.x; c.pushRestZ = rp.z; c.pushForT = c.pushedUntil;
        c.batonCd = Math.max(c.batonCd || 0, 3.0);
      }
    }
    if (this.audio) {
      this.audio.sfx('foule', 0.85);
      if (this.audio.triggerManualSlogan) this.audio.triggerManualSlogan(this.levelNum);
      else this.audio.speakCooldown('foule_01', 4);
    }
    this.onToast && this.onToast((pushedCount > 0 && this.stageKind === 'march') ? `CRI ! ${pushedCount} CRS chassés du rond — fonce avancer !` : (rallied > 0 ? 'CRI ! Ta manif se regroupe et des habitants te rejoignent !' : 'CRI ! Ta manif se regroupe et se relève.'));
    return true;
  }

  _finishQTE() {
    this.qte.active = false;
  }

  // Choix moral : opt = 'A' ou 'B'
  choose(opt) {
    const ch = this.pendingChoice;
    if (!ch) return null;
    if (this.audio && this.audio.stopAllVoices) this.audio.stopAllVoices();
    const isA = opt === 'A' || opt === 1;
    const cid = ch.id;
    const st = this.state;
    st.choices.push({ id: cid, opt: isA ? 'A' : 'B' });
    if (isA) st.mercy += 2; else st.hard += 2;

    switch (cid) {
      case 1: // aider le blessé ou avancer
        if (isA) { st.solidarite += 14; st.cortege += 9; st.violence -= 6; st.mercyCount++; this._rescueOneWounded(); rallyAllies(this, this.player.x, this.player.z, 2); this._addShield(20); st.sante = clamp(st.sante + 8, 0, 100); this.onToast && this.onToast('Le blessé se relève ! +2 camarades · Bouclier collectif 20 s.'); }
        else { this._collectiveCharge(35, 20, 13); if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.08, 0, 1); this._crowdAllyForfeit(2); st.cortege -= 8; st.solidarite -= 10; st.violence += 6; this.onToast && this.onToast('Percée ! Le cordon CRS recule, mais 2 camarades décrochent.'); }
        break;
      case 2: // protéger un jeune
        if (isA) { st.solidarite += 12; st.cortege += 8; st.sante -= 6; st.mercyCount++; rallyAllies(this, this.player.x, this.player.z, 3); this._addShield(25); this.onToast && this.onToast('Tu fais écran ! +3 camarades · Bouclier collectif 25 s.'); }
        else { this.spawnWoundedNear(this.player.x + 3.5, this.player.z + 1.5, true); st.solidarite -= 8; st.violence = Math.min(100, st.violence + 10); this.onToast && this.onToast('Le jeune s’enfuit, un camarade tombe blessé près de toi !'); }
        break;
      case 3: // parler à un CRS
        if (isA) { st.violence = Math.max(0, st.violence - 18); st.solidarite += 9; st.cortege += 6; st.talkedCRS = true; st.mercyCount++; this._calmPolice(25); rallyAllies(this, this.player.x, this.player.z, 2); this.onToast && this.onToast('Les CRS cessent de charger pendant 25 s !'); }
        else { this._collectiveCharge(42, 14, 9); this.orderChargeTimer = 2; this.riposteUntil = this.time + 15; st.violence = Math.min(100, st.violence + 20); st.solidarite -= 6; this.onToast && this.onToast('Impact dans le cordon — mais les CRS lancent une charge !'); }
        break;
      case 4: // refuser ou lancer le mortier
        if (isA) { st.refusedMortar = true; st.violence = Math.max(0, st.violence - 14); st.solidarite += 5; st.cortege += 5; st.mercyCount++; this.buildBarricade(); this._addShield(15); this.onToast && this.onToast('Barricade posée devant toi ! Bouclier collectif 15 s.'); }
        else {
          st.inv.mortar = Math.min(3, st.inv.mortar + 2);
          const tgt = this.crs.filter(c => c.active && c.state !== 'down' && c.hp > 0).sort((a, b) => Math.hypot(a.x - this.player.x, a.z - this.player.z) - Math.hypot(b.x - this.player.x, b.z - this.player.z))[0];
          const tx = tgt ? tgt.x : this.player.x + Math.sin(this.player.yaw) * 22, tz = tgt ? tgt.z : this.player.z + Math.cos(this.player.yaw) * 22;
          this.throwProjectile('mortar', tx, tz);
          this._collectiveCharge(28, 10, 8);
          st.violence = Math.min(100, st.violence + 18); this.riposteUntil = this.time + 12;
          this.onToast && this.onToast('Mortier lancé dans le cordon ! +1 mortier en réserve.');
        }
        break;
      case 5: // second blessé
        if (isA) { st.solidarite += 12; st.cortege += 8; st.mercyCount++; this._rescueOneWounded(); this._rescueOneWounded(); rallyAllies(this, this.player.x, this.player.z, 2); st.sante = clamp(st.sante + 15, 0, 100); this._addShield(15); this.onToast && this.onToast('Camarades sauvés ! Santé +15 · Bouclier 15 s.'); }
        else { if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.3, 0, 1); this._collectiveCharge(22, 18, 10); st.violence = Math.min(100, st.violence + 10); st.solidarite -= 6; this.orderChargeTimer = 5; this.onToast && this.onToast('Diversion réussie : ligne avancée ! Attention à la charge CRS.'); }
        break;
      case 6: // gendarme de 20 ans qui a peur
        if (isA) { st.sparedMan = true; st.mercyCount++; st.violence = Math.max(0, st.violence - 20); st.solidarite += 8; st.cortege += 6; this._calmPolice(25); rallyAllies(this, this.player.x, this.player.z, 2); this.onToast && this.onToast('Le jeune gendarme baisse son bouclier — le cordon se calme !'); }
        else { this._collectiveCharge(30, 22, 14); if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.15, 0, 1); st.violence = Math.min(100, st.violence + 16); st.solidarite -= 8; this.riposteUntil = this.time + 15; this.onToast && this.onToast('Charge collective massive ! Attention à la riposte CRS.'); }
        break;    }
    st.violence = clamp(st.violence, 0, 100);
    st.cortege = clamp(st.cortege, 0, 100);
    st.solidarite = clamp(st.solidarite, 0, 100);
    st.sante = clamp(st.sante, 1, 100);
    st.violencePeak = Math.max(st.violencePeak, st.violence);
    this.pendingChoice = null;
    if (this.audio) {
      // Retour vocal immédiat correspondant au choix
      // La conséquence vocale est lancée une fois le choix tranché (voir ci-dessous)
      this._later(1800, () => { if (!this.ended && this.audio) this.audio.speakCooldown(isA ? (cid === 3 ? 'camille_01' : 'sacha_01') : (cid === 4 || cid === 6 ? 'camille_02' : 'piou_04'), 20); });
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

  spawnWoundedNear(px, pz, silent = false) {
    this.wounded = this.wounded.filter(w => !w.rescued);
    if (this.wounded.length >= 6) return null;
    const freeSlot = this.allies.find(a => !a.removed && a.id >= 5);
    if (!freeSlot) return null;
    freeSlot.removed = true;
    const w = { id: Math.random(), allyIdx: freeSlot.id, x: freeSlot.x, z: freeSlot.z, yaw: Math.random() * 6.28, progress: 0, age: 0, rescued: false };
    this.wounded.push(w);
    if (this.audio && !silent) this.audio.speakCooldown('sacha_05', 28);
    return w;
  }

  spawnGasZone(x, z) {
    // Sphère de 5 à 10 mètres réels
    const rMeters = 5 + Math.random() * 4;
    const r = rMeters * SCALE_U_PER_M;
    this.gasZones.push({ x, z, r, rMeters, life: 22, maxLife: 22 });
    if (this.gasZones.length > 14) this.gasZones.shift();
    if (this.audio) {
      this.audio.sfx('gaz', 0.85);
      this.audio.speakCooldown('crs_05', 22);
      this.audio.speakCooldown('sacha_03', 20, { priority: false });
      if (Math.random() < 0.25) this._later(4500, () => { if (!this.ended) this.audio.speakCooldown('rene_01', 50); });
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
      // canal vocal unique : la narration de transition prend le relais sans coupure brutale
      this.hooks.onLevelComplete && this.hooks.onLevelComplete(this.levelNum);
    }
  }

  resumeCheckpoint() {
    this.ended = false;
    this._gameOverFired = false;
    this.state.cortege = 58; this.state.violence = 14; this.state.solidarite = 52;
    this.state.sante = 100; this.state.souffle = 100; this.state.maskOn = false;
    this.isolatedTimer = 0; this._pushCd = 0; this.fxImpacts = []; this.nearCops = 0; this.nearMates = 8; this.matesClose = 6; this.crowdDist = 4;
    this.phaseProgress = 0;
    this.phaseIdx = this.checkpoint ? this.checkpoint.phaseIdx : 0;
    this._trail = []; this._cortegeLoose = false;
    const cp = this.checkpoint || { x: this.routeData.start[0], z: this.routeData.start[1] };
    this.player.x = cp.x; this.player.z = cp.z; this.player.invuln = 4;
    const ph = this.routeData.phases[this.phaseIdx];
    this.objectivePoint = { x: ph[0], z: ph[1], radius: 30 };
    this.wounded = []; this.gasZones = []; this.fires = []; this.projectiles = [];
    this._setupAlliesAndCRS(true);
    setupStage(this); tickStage(this, 0, false);
    if (this.audio) this.audio.speak('narr_respawn', { priority: true });
  }

  update(dtRaw) {
    const dt = dtRaw * this.timeScale;
    if (this.paused || this.ended || this.pendingChoice) return;
    // Si un choix moral est ouvert, on suspend le temps pour laisser écouter et décider
    if (this.pendingChoice && this.time > this._choiceDeadline) {
      this.pendingChoice = null;
      if (this.hooks.onChoiceClosed) this.hooks.onChoiceClosed();
      if (this.audio) this.audio.sfx('radio', 0.2);
    }
    const st = this.state;
    const p = this.player;
    st.reponse = 0; // Barre de Réponse toujours à zéro (running gag tragique)
    if (this.levelNum === 5 && Math.hypot(p.x - (-407.5), p.z - 258) < 12) st.grilleReached = true;

    this.time += dt;
    if (this._simTimers && this._simTimers.length) {
      const due = this._simTimers.filter(t => t.sid === this._sessionId && t.at <= this.time);
      this._simTimers = this._simTimers.filter(t => t.sid === this._sessionId && t.at > this.time);
      for (const t of due) { if (!this.ended) { try { t.fn(); } catch (e) {} } }
    }
    p.invuln = Math.max(0, p.invuln - dt);
    p.dodgeCd = Math.max(0, p.dodgeCd - dt);
    if (p.dodging) { p.dodgeTimer -= dt; if (p.dodgeTimer <= 0) p.dodging = false; }
    this.qteCd = Math.max(0, this.qteCd - dt);
    // Secours automatique des blessés à proximité immédiate
    for (const w of this.wounded) {
      if (!w.rescued && Math.hypot(w.x - p.x, w.z - p.z) < 3.2) {
        this._rescueWounded(w, true);
        this.onToast && this.onToast('Blessé relevé ! Solidarité et Cortège renforcés.');
      }
    }
    this._playerTalkUntil = Math.max(0, this._playerTalkUntil - dt);

    // QTE en cours : défilement du rythme
    if (this.qte.active) this.qte.active = false;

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
      st.souffle = clamp(st.souffle - 2.6 * dt, 0, 100);
      this._damagePlayer(1.8 * dt);
    } else {
      st.souffle = clamp(st.souffle + 4.2 * dt, 0, 100);
    }
    if (st.souffle <= 0.1) this._damagePlayer(2.2 * dt);
    if (this.time - this._lastDamageAt > 6 && st.sante > 0) st.sante = clamp(st.sante + 0.3 * dt, 0, 100);
    if (this.ended) return;

    // Feux
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.life -= dt;
      if (f.life <= 0) this.fires.splice(i, 1);
    }
    for (const b of this.barricades) if (b.hp < 0) b.hp = 0;

    this._updateProjectiles(dt);
    this._updateAllies(dt);
    this._updateCRS(dt);
    this._updateCombatContact(dt);
    this._separateCrowd(dt);
    this._separatePlayerCRS(dt);

    const op = this.objectivePoint;
    const distObj = Math.hypot(p.x - op.x, p.z - op.z);
    const inZone = distObj <= op.radius;
    // Progression pilotée par l'objectif militant concret (mobilisation, position collective, cordon écarté)
    tickStage(this, dt);
    if (inZone && st.cortege > 15) st.cortege = clamp(st.cortege + 0.06 * dt, 0, 100);

    // Événements périodiques (chants, gaz, LBD, blessés, réapprovisionnement, choix)
    this._timersAndEvents(dt, inZone);
    if (this.director) this.director.update(dt);

    // Réponse = 0 running gag tragique
    if (this.respawnJokeTimer !== undefined) {
      this.respawnJokeTimer -= dt;
      if (this.respawnJokeTimer <= 0) {
        this.respawnJokeTimer = this.levelNum === 5 ? 52 : 135;
        this.audio && this.audio.speak('narr_reponse', { priority: false });
      }
    }

    // Santé à 0 => défaite lisible (y compris pour les dégâts continus hors _damagePlayer)
    if (st.sante <= 0 && !this.ended) this._triggerGameOver('sante');

    // Interpellation : risque de capture de 0 a 15 s (jauge HUD), pilote par la proximite de ta foule et des CRS
    // Ta manif autour de toi (>=6 camarades a <11 m) te protege et fait descendre la jauge ; hors de ta foule, les CRS te serrant la font monter.
    if (!this.ended && !this._gameOverFired) {
      const p = this.player;
      let crsNear = 0, crsClose = 0;
      for (const c of this.crs) {
        if (!c.active || c.state === 'down' || c.hp <= 0 || (c.pushedUntil || 0) > this.time) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < 11) crsNear++;
        if (d < 6) crsClose++;
      }
      let matesNear = 0, matesClose = 0;
      for (const a of this.allies) {
        if (a.removed || a.hp <= 0) continue;
        const d = Math.hypot(a.x - p.x, a.z - p.z);
        if (d < 11) matesNear++;
        if (d < 6.5) matesClose++;
      }
      const cc = this.crowdCenter || { x: p.x, z: p.z };
      const crowdDist = Math.hypot(p.x - cc.x, p.z - cc.z);
      this.nearCops = crsNear; this.nearMates = matesNear; this.matesClose = matesClose; this.crowdDist = crowdDist;

      const detached = crowdDist > 12 || matesClose < 4;
      const surrounded = crsNear >= 3 && detached;
      const pinched = crsNear >= 2 && matesClose < 3 && crowdDist > 11;
      let rate = 0;
      if (matesClose >= 4 && crowdDist <= 10) rate = -2.2;
      else if (surrounded) rate = Math.min(2.2, 0.95 + (crsNear - 3) * 0.25 + Math.max(0, 4 - matesClose) * 0.2);
      else if (pinched) rate = 0.6;
      else if (crowdDist > 12 || matesClose < 3) rate = 0.42;
      else if (crsNear < 2) rate = -1.2;
      else rate = -0.6;
      this.isolatedTimer = Math.max(0, Math.min(15, (this.isolatedTimer || 0) + rate * dt));
      // L'éloignement seul sans CRS proches monte en zone orange jusqu'à 30 % sans jamais provoquer de capture à distance
      if (!surrounded && !pinched && crsNear < 2 && this.isolatedTimer > 2.4) this.isolatedTimer = 2.4;
      if (this.isolatedTimer >= 15) { this._triggerGameOver('isole'); return; }
    }

    // Cortège = 0 -> game over
    if (st.cortege <= 0 && !this._gameOverFired) {
      this._triggerGameOver('cortege');
      return;
    }

    // La validation de phase et la fin de niveau sont gérées par tickStage() et les objectifs actifs.

    // Chansons partisanes : boucle quand cortège uni, coupées quand dispersé
    if (this.audio) {
      this.audio.setCortegeUnity(st.cortege);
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
      const interval = [30, 17, 24, 22, 20][this.levelNum - 1];
      this.gasSpawnTimer = interval * (st.violence > 40 ? 0.55 : 0.78);
      const target = Math.random() < 0.55 ? { x: this.player.x + (Math.random() - 0.5) * 12, z: this.player.z + (Math.random() - 0.5) * 12 } : this.crowdCenter;
      this.spawnGasZone(target.x, target.z);
    }

    // LBD à haute Violence
    this.lbdTimer -= dt;
    if (this.lbdTimer <= 0) {
      this.lbdTimer = st.violence > 35 ? 6.5 : 12;
      if (st.violence > 22) {
        const shooters = this.crs.filter(c => c.active && c.hp > 0 && (c.state === 'defensive' || c.state === 'charge'));
        const shooter = shooters.length ? shooters[Math.floor(Math.random() * shooters.length)] : null;
        if (shooter) {
          const distP = Math.hypot(shooter.x - this.player.x, shooter.z - this.player.z);
          this.audio && this.audio.sfx('lbd', 0.8, distP * 0.4);
          this.audio && this.audio.speakCooldown('piou_07', 45);
          if (distP < 42 && this.player.invuln <= 0 && Math.random() < 0.6) {
            const dmg = st.violence > 80 ? 14 : 7;
            this._damagePlayer(dmg, shooter.x, shooter.z);
            this.player.invuln = Math.max(this.player.invuln, 0.9);
          } else {
            let bestAlly = null, bdA = 38;
            for (const a of this.allies) {
              if (a.removed || a.hp <= 0) continue;
              const da = Math.hypot(a.x - shooter.x, a.z - shooter.z);
              if (da < bdA) { bdA = da; bestAlly = a; }
            }
            if (bestAlly) {
              this._damageAlly(bestAlly, st.violence > 80 ? 36 : 26, shooter.x, shooter.z);
              if (bestAlly.hp <= 0 || Math.random() < 0.3) this.spawnWoundedNear(bestAlly.x, bestAlly.z);
            }
          }
        }
      }
    }

    // Apparition de blessés sous la pression
    this._woundTimer = (this._woundTimer || 16) - dt;
    if (this._woundTimer <= 0) {
      this._woundTimer = st.violence > 50 ? 18 : 30;
      if (st.violence > 25 || inZone || this.playerInGas) this.spawnWoundedNear(this.crowdCenter.x, this.crowdCenter.z);
    }

    // Chants de la foule quand le cortège est uni + banter entre personnages
    this.sloganTimer -= dt;
    if (this.sloganTimer <= 0 && this.phaseProgress < 0.94 && !this.pendingChoice) {
      this.sloganTimer = 15 + Math.random() * 9;
      if (st.cortege >= 65 && this.audio) {
        const pairs = [['sacha_13', 'foule_01'], ['sacha_13', 'foule_12'], ['sacha_10', 'foule_07'], ['sacha_10', 'foule_21'], ['sacha_12', 'foule_09'], ['sacha_14', 'foule_10'], ['sacha_11', 'foule_08'], ['sacha_15', 'foule_13']];
        if (Math.random() < 0.45) {
          const pr = pairs[Math.floor(Math.random() * pairs.length)];
          const ok = this.audio.speak(pr[0]);
          const delaySec = Math.max(2.0, (ok && ok.duration ? ok.duration : 2.4)) + 0.45;
          this._later(delaySec * 1000, () => {
            if (!this.ended && !this.paused && this.state.cortege > 50) this.audio && this.audio.speak(pr[1], { crowdReply: true });
          });
        } else {
          // Alterner aussi les chants anti-RN et anticapitalistes dans les slogans automatiques
          let sp;
          const r = Math.random();
          if (r < 0.22) sp = ['foule_08', 'foule_27', 'foule_30', 'foule_31'][Math.floor(Math.random() * 4)];
          else if (r < 0.46) sp = ['foule_23', 'foule_24', 'foule_25', 'foule_18'][Math.floor(Math.random() * 4)];
          else sp = slogans[Math.floor(Math.random() * slogans.length)];
          this.audio.speak(sp, { crowdReply: true });
        }
      }
    }

    if (this._streetSfxTimer === undefined) this._streetSfxTimer = 15 + Math.random() * 8;
    this._streetSfxTimer -= dt;
    if (this._streetSfxTimer <= 0) {
      this._streetSfxTimer = 17 + Math.random() * 14;
      if (!this.pendingChoice && this.audio) {
        const r = Math.random();
        if (r < 0.36) this.audio.sfx('sifflets', 0.28);
        else if (r < 0.72 && st.cortege > 45) this.audio.sfx('tambour', 0.28);
        else if (st.violence < 30 && st.cortege > 50) this.audio.sfx('fanfare', 0.2);
      }
    }

    if (this._rnChantTimer === undefined) this._rnChantTimer = 85;
    this._rnChantTimer -= dt;
    if (this._rnChantTimer <= 0) {
      this._rnChantTimer = 150 + Math.random() * 40;
      if ((this.levelNum === 4 || this.levelNum === 5) && st.cortege >= 50 && st.violence >= 18) {
        this.audio && this.audio.playContextRNChant && this.audio.playContextRNChant();
      }
    }
    this.banterTimer -= dt;
    if (this.banterTimer <= 0) {
      this.banterTimer = 27 + Math.random() * 10;
      const pool = ['rene_03', 'rene_04', 'rene_07', 'rene_02', 'rene_06', 'rene_08', 'camille_03', 'camille_07', 'camille_08', 'piou_01', 'piou_05', 'piou_03', 'piou_08', 'sacha_01', 'sacha_02'];
      const pick = pool[Math.floor(Math.random() * pool.length)];
      this.audio && this.audio.speak(pick);
    }

    // Ordres vocaux du Capitaine CRS (et phase d'alerte / Berthelot / Préfet)
    this.policeOrderCd -= dt;
    if (this.policeOrderCd <= 0) {
      this.policeOrderCd = 18 + Math.random() * 8;
      const cap = this.crs[0];
      if (cap && cap.active && cap.hp > 0 && cap.state !== 'down') {
        const roll = Math.random();
        if (roll < 0.62 || st.violence > 28) {
          this.orderChargeTimer = 11;
          this.audio && this.audio.speakCooldown('crs_04', 32);
        } else if (roll < 0.72) {
          this.audio && this.audio.speakCooldown('crs_08', 32);
          this._reinforceCRS();
        } else if (roll < 0.86) {
          this.audio && this.audio.speakCooldown('crs_02', 32);
        } else {
          this.audio && this.audio.speakCooldown('crs_09', 32);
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
        this._later(6500, () => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(prefetLines[Math.min(3, ph)]); });
        if (ph >= 1) {
          const i1 = ((ph - 1) * 2 + (this._berthelotOffsetN5 || 0)) % 6;
          const i2 = (i1 + 1) % 6;
          this._later(13500, () => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(berthelotLines[i1]); });
          this._later(20500, () => { if (!this.ended && this.levelNum === 5) this.audio && this.audio.speak(berthelotLines[i2]); });
        }
      }
    } else if (this.levelNum === 1 && !this._berthelotN1Done && this.time > 95) {
      this._berthelotN1Done = true;
      // Communiqué de la Mairie relayé par les radios de négociation
      if (this.audio) {
        this.audio.speak(berthelotLines[0]);
        this._later(5000, () => { if (!this.ended && this.levelNum === 1) this.audio.speak(berthelotLines[1]); });
        this._later(10000, () => { if (!this.ended && this.levelNum === 1) this.audio.speak(berthelotLines[2]); });
      }
    }
  }

  _completePhase() {
    const st = this.state;
    this.phaseProgress = 0;
    const curPh = this.phaseIdx;
    this._phaseStartTime = this.time;
    if (this.phaseIdx < this.phaseDurations.length - 1) {
      this.phaseIdx += 1;
      const np = this.routeData.phases[this.phaseIdx];
      this.objectivePoint = { x: np[0], z: np[1], radius: 15 };
      // Checkpoint sécurisé à la position réelle du joueur (pas au milieu d'un cordon)
      this.checkpoint = { x: this.player.x, z: this.player.z, phaseIdx: this.phaseIdx };
      st.cortege = clamp(st.cortege + 7, 0, 100);
      st.solidarite = clamp(st.solidarite + 7, 0, 100);
      st.souffle = clamp(st.souffle + 30, 0, 100);
      st.inv.serum = Math.min(3, st.inv.serum + 1);
      st.inv.stone = Math.min(12, st.inv.stone + 2);
      setupStage(this); tickStage(this, 0, false);
      const sched = CHOICE_SCHEDULE[this.levelNum] || {};
      const hasCh = sched[this.phaseIdx] !== undefined && !this.choicesTriggered.has(sched[this.phaseIdx]);
      if (this.audio && !hasCh) { this.audio.speakCooldown('narr_checkpoint', 45); this._later(6500, () => { if (!this.ended && !this.pendingChoice && st.violence < 45) this.audio.speakCooldown('camille_05', 25); }); }

      // Choix moraux planifiés à l'entrée de cette phase
      const cidIdx = sched[this.phaseIdx];
      if (cidIdx !== undefined && !this.choicesTriggered.has(cidIdx)) {
        this.choicesTriggered.add(cidIdx);
        const ch = CHOICES_DATA[cidIdx];
        this.pendingChoice = ch;
        this._choiceDeadline = this.time + 25;
        // Quand le choix moral est lié à un blessé (1 ou 5), on fait apparaître concrètement la victime à côté de Sacha
        if (cidIdx === 0 || cidIdx === 4) this.spawnWoundedNear(this.player.x + 4, this.player.z + 4, true);
        if (this.audio) this.audio.speak(ch.audio, { priority: true });
        if (this.hooks && this.hooks.onChoiceOpen) { try { this.hooks.onChoiceOpen(ch); } catch (e) {} }
      }
    } else {
      this._finishLevel();
    }
  }

  // Complétion manuelle/test de phase (même chemin de code que le jeu)
  completeCurrentPhase() { this.phaseProgress = 1; this._completePhase(); }

  _updateAllies(dt) {
    const st = this.state;
    const p = this.player;
    // Cortège en colonne : les manifestants suivent la trace réellement marchée par Sacha (emprunte les virages de rue, jamais les murs).
    if (!this._trail) this._trail = [];
    if (this._trail.length) {
      const last = this._trail[this._trail.length - 1];
      const dl = Math.hypot(p.x - last.x, p.z - last.z);
      if (dl > 32) { this._trail = [{ x: p.x, z: p.z }]; } // respawn / téléportation : repartir proprement
      else if (dl > 1.8) { this._trail.push({ x: p.x, z: p.z }); }
    } else {
      this._trail = [{ x: p.x, z: p.z }];
    }
    if (this._trail.length > 110) this._trail.splice(0, this._trail.length - 110);

    // Point sur la trace à `backDist` mètres derrière Sacha le long du chemin parcouru (+ vecteur tangent local)
    const pointOnTrail = (backDist) => {
      const tr = this._trail, n = tr.length;
      let rem = backDist;
      for (let k = n - 1; k > 0; k--) {
        const ax = tr[k].x, az = tr[k].z, bx = tr[k - 1].x, bz = tr[k - 1].z;
        const seg = Math.hypot(ax - bx, az - bz);
        if (seg >= rem && seg > 1e-4) {
          const t = rem / seg;
          return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (ax - bx) / seg, dz: (az - bz) / seg };
        }
        rem -= seg;
      }
      const f = tr[0], sec = tr[Math.min(3, n - 1)] || f;
      let ux = sec.x - f.x, uz = sec.z - f.z, dd = Math.hypot(ux, uz);
      if (dd < 0.2) { const dx0 = this.objectivePoint.x - p.x, dz0 = this.objectivePoint.z - p.z; ux = dx0; uz = dz0; dd = Math.hypot(ux, uz) || 1; }
      ux /= dd; uz /= dd;
      // S'il n'y a pas encore assez de chemin parcouru, projeter derriere Sacha dans l'axe de marche
      return { x: f.x - ux * rem, z: f.z - uz * rem, dx: ux, dz: uz };
    };

    // Hystérésis sur l'unité du cortège : évite l'oscillation dispersion/foule à chaque point
    if (st.cortege < 24) this._cortegeLoose = true;
    else if (st.cortege > 40) this._cortegeLoose = false;
    const scattered = !!this._cortegeLoose;
    const refusesFollow = st.solidarite < 15; // seuil réservé à l'escalade extrême

    // Liste ordonnée des manifestants actifs pour former 4 rangées à peu près égales
    const activeIdx = [];
    for (let i = 0; i < this.allies.length; i++) if (!this.allies[i].removed) activeIdx.push(i);

    for (let i = 0; i < this.allies.length; i++) {
      const a = this.allies[i];
      if (a.removed) continue;
      if (a.hp === undefined) a.hp = 100;
      if (a.kx || a.kz) {
        const mvK = this.nav.moveSlide(a.x, a.z, (a.kx || 0) * dt, (a.kz || 0) * dt, false);
        a.x = mvK.x; a.z = mvK.z;
        const damp = Math.max(0, 1 - dt * 9);
        a.kx = (a.kx || 0) * damp; a.kz = (a.kz || 0) * damp;
        if (Math.hypot(a.kx, a.kz) < 0.1) { a.kx = 0; a.kz = 0; }
      }
      if (a.hp <= 0) {
        a.hp = 0; a.state = 'down'; a.speed = 0; a.anim = 'idle';
        continue;
      }
      let tx, tz, maxSpd = 9;

      let helpW = null;
      if (st.solidarite > 72 && !scattered) {
        let bd = 18;
        for (const w of this.wounded) {
          if (w.rescued) continue;
          const d = Math.hypot(w.x - a.x, w.z - a.z);
          if (d < bd && Math.hypot(w.x - p.x, w.z - p.z) < 22) { bd = d; helpW = w; }
        }
      }

      const rank = activeIdx.indexOf(i);
      if (scattered) {
        // La foule hésite : elle se replie vers Sacha et se tient en groupes serrés (elle ne court pas la lâcher à 17 m/s)
        a.state = 'scatter';
        const ang = (rank / Math.max(1, activeIdx.length)) * Math.PI * 2;
        tx = p.x + Math.cos(ang) * 5.5; tz = p.z + Math.sin(ang) * 5.5;
        maxSpd = 5.2;
      } else if (helpW) {
        a.state = 'help';
        tx = helpW.x + 1.5; tz = helpW.z + 1.2;
        if (Math.hypot(a.x - helpW.x, a.z - helpW.z) < 4.2) {
          helpW.progress = clamp(helpW.progress + dt * 0.55, 0, 1);
          a.speed = 0; a.anim = 'talk';
          if (helpW.progress >= 1) this._rescueWounded(helpW, false);
          continue;
        }
        maxSpd = 7.5;
      } else if (refusesFollow) {
        a.state = 'hold';
        tx = a.x; tz = a.z;
        maxSpd = 1.5;
      } else {
        a.state = 'follow';
        // 3 de front au centre de la rue, rangs espacés de 2,2 m derrière Sacha
        const row = Math.floor(rank / 3), col = rank % 3;
        const backDist = 3.2 + row * 2.2;
        const tp = pointOnTrail(backDist);
        const perpX = -tp.dz, perpZ = tp.dx; // perpendiculaire à la direction de marche
        const lat = (col - 1) * 1.6;
        tx = tp.x + perpX * lat; tz = tp.z + perpZ * lat;
        const distSelf = Math.hypot(tx - a.x, tz - a.z);
        // En retard : courir plus vite que Sacha pour combler l'écart ; une fois en place : allure calme
        maxSpd = distSelf > 12 ? 11.5 : (distSelf > 4 ? 8.5 : 7.6);
        // Rattrapage si coincé très loin de Sacha malgré la trace
        if (Math.hypot(p.x - a.x, p.z - a.z) > 32) {
          const rp = this._safePoint(p.x + Math.cos(a.offA || 0) * 5, p.z + Math.sin(a.offA || 0) * 5);
          a.x = rp.x; a.z = rp.z;
        }
      }

      // Les lanceurs manifestants lancent des projectiles si Violence > 40
      a.throwCd -= dt;
      if (st.violence > 40 && a.throwCd <= 0 && (a.id < 6 || i % 3 === 0)) {
        a.throwCd = 6 + Math.random() * 5;
        let nearC = null, nd = 24;
        for (const c of this.crs) {
          if (!c.active || c.state === 'down') continue;
          const d = Math.hypot(c.x - a.x, c.z - a.z);
          if (d < nd) { nd = d; nearC = c; }
        }
        if (nearC && this.time - (this._lastNpcThrow || -99) > 4.5) {
          this._lastNpcThrow = this.time;
          this.throwProjectile('stone', nearC.x, nearC.z, true, { x: a.x, y: this.nav.groundY(a.x, a.z) + 1.4, z: a.z });
          a.anim = 'wave';
          if (this.audio && Math.random() < 0.35) this.audio.speakCooldown('piou_04', 25);
        }
      }

      // Déplacement local + évitement léger des zones de feu
      let dx = tx - a.x, dz = tz - a.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.2) {
        // Compensation de la vitesse du joueur : en marchant, le poursuivant avance a la vitesse du joueur + rattrapage de l'ecart
        const pSpd = (this.player.sprinting || this.keysSprint) ? 7.2 : (a.state === 'follow' ? 5.2 : 0);
        const lead = a.state === 'follow' ? pSpd : 0;
        const spd = Math.min(maxSpd, Math.max(a.state === 'follow' ? Math.min(maxSpd, 4.2) : 0, Math.max(lead, dist * 2.4)));
        dx = dx / dist * spd; dz = dz / dist * spd;
        const mv = this.world && this.world.moveActor ? this.world.moveActor(a.x, a.z, dx * dt, dz * dt, 0.3) : this.nav.moveSlide(a.x, a.z, dx * dt, dz * dt, false);
        a.x = mv.x; a.z = mv.z;
        a.speed = spd;
        a.yaw = Math.atan2(dx, dz);
      } else {
        a.speed = 0;
        const ang = Math.atan2(this.objectivePoint.x - a.x, this.objectivePoint.z - a.z);
        a.yaw += (((ang - a.yaw + Math.PI) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 3);
      }
      if (a.anim !== 'talk') { const ph = (this.time + a.id * 1.9) % 12; a.anim = a.speed > 1.2 ? 'walk' : (ph < 2.8 && a.id % 3 === 0 ? 'wave' : (ph > 6 && ph < 8 && a.id % 4 === 0 ? 'talk' : 'idle')); }
    }

    // Le barycentre du cortège suit les manifestants (cohérent avec la position réelle de la foule)
    const act = activeIdx.length;
    if (act && !scattered) {
      let sx = 0, sz = 0;
      for (const idx of activeIdx) { sx += this.allies[idx].x; sz += this.allies[idx].z; }
      this.crowdCenter.x += ((sx / act) - this.crowdCenter.x) * Math.min(1, dt * 2.0);
      this.crowdCenter.z += ((sz / act) - this.crowdCenter.z) * Math.min(1, dt * 2.0);
    }

    // Dégâts du gaz et du feu sur le cortège proche + pression CRS
    let gasHitRatio = 0, nearN = 0;
    for (const a of this.allies) {
      if (a.removed) continue;
      nearN++;
      for (const z of this.gasZones) {
        if (a.hp > 0 && Math.hypot(a.x - z.x, a.z - z.z) < z.r * 0.85) { gasHitRatio++; a.hp = Math.max(0, a.hp - 6.5 * dt); a.lastHitAt = this.time; break; }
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

  _separateCrowd(dt) {
    const p = this.player;
    const fixWall = (ent) => {
      if (this.world && this.world.resolveActor && Math.hypot(ent.x - p.x, ent.z - p.z) < 28) {
        const r = this.world.resolveActor(ent.x, ent.z, 0.3, this.nav.groundY(ent.x, ent.z));
        ent.x = r.x; ent.z = r.z;
      }
    };
    // 1) Les alliés ne se superposent pas et laissent passer Sacha (les amis ne bloquent pas le joueur)
    const al = this.allies.filter(a => !a.removed);
    for (let i = 0; i < al.length; i++) {
      const a = al[i];
      if (Math.hypot(a.x - p.x, a.z - p.z) > 32) continue;
      for (let j = i + 1; j < al.length; j++) {
        const b = al[j];
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        const minD = 0.64;
        if (d2 < minD * minD && d2 > 1e-8) {
          const d = Math.sqrt(d2), push = (minD - d) * 0.5;
          a.x -= (dx / d) * push; a.z -= (dz / d) * push;
          b.x += (dx / d) * push; b.z += (dz / d) * push;
          fixWall(a); fixWall(b);
        }
      }
      const pdx = a.x - p.x, pdz = a.z - p.z, pd = Math.hypot(pdx, pdz);
      if (pd < 1.05 && pd > 0.01) {
        a.x = p.x + (pdx / pd) * 1.05; a.z = p.z + (pdz / pd) * 1.05; fixWall(a);
      }
    }
    // 2) CRS : séparés entre eux, séparés du joueur (sauf pendant une esquive) et des alliés proches
    const ac = this.crs.filter(c => c.active && c.state !== 'down');
    for (let i = 0; i < ac.length; i++) {
      const c = ac[i];
      if (Math.hypot(c.x - p.x, c.z - p.z) > 35) continue;
      for (let j = i + 1; j < ac.length; j++) {
        const o = ac[j], dx = o.x - c.x, dz = o.z - c.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.72 * 0.72 && d2 > 1e-8) {
          const d = Math.sqrt(d2), push = (0.72 - d) * 0.5;
          c.x -= (dx / d) * push; c.z -= (dz / d) * push;
          o.x += (dx / d) * push; o.z += (dz / d) * push;
        }
      }
      if (!p.dodging) {
        const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
        if (d < 0.82 && d > 0.01) { c.x = p.x + (dx / d) * 0.82; c.z = p.z + (dz / d) * 0.82; fixWall(c); }
      }
      for (const a of al) {
        const dx = c.x - a.x, dz = c.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.72 * 0.72 && d2 > 1e-8 && Math.abs(dx) + Math.abs(dz) < 4) {
          const d = Math.sqrt(d2), push = (0.72 - d) * 0.5;
          c.x += (dx / d) * push; c.z += (dz / d) * push;
          a.x -= (dx / d) * push; a.z -= (dz / d) * push;
        }
      }
    }
  }

  _updateCRS(dt) {
    const st = this.state;
    const active = this.crs.filter(c => c.active);
    const down = active.filter(c => c.state === 'down').length;
    const cap = this.crs[0];
    const capActive = cap && cap.active && cap.state !== 'down';

    // Repli tactique UNIQUEMENT si la police est fortement décimée (> 50 % à terre), jamais parce que ta manif est confiante
    const crsDownRatio = active.length ? down / active.length : 0;
    if (!this._nextRepliAllowedAt) this._nextRepliAllowedAt = 0;
    if (this.policePhase !== 'repli') {
      if (crsDownRatio > 0.5 && this.time >= (this._nextRepliAllowedAt || 0)) {
        this._nextRepliAllowedAt = this.time + 30;
        this.policePhase = 'repli';
        this.repliTimer = 6.5;
        this._crsRepliCheered = false;
        this.audio && this.audio.speakCooldown('crs_06', 32);
        this._later(2800, () => { if (!this.ended) this.audio && this.audio.speak('sacha_04'); });
        if (!capActive || Math.random() < 0.4) this._later(6800, () => { if (!this.ended) this.audio.speakCooldown('rene_05', 45); });
      } else if (st.violence > 80) {
        // Charge massive (Violence > 80 -> dégâts x2)
        if (this.policePhase !== 'charge' || !this.massChargeActive) {
          if (this.policePhase !== 'charge') this.audio && this.audio.speakCooldown('sacha_07', 25);
        }
        this.policePhase = 'charge'; this.massChargeActive = true; this.chargeTimer = Math.max(this.chargeTimer, 10);
      } else if (st.violence > 36 || this.orderChargeTimer > 0) {
        if (this.policePhase !== 'charge') {
          this.audio && this.audio.speakCooldown('sacha_07', 25);
        }
        this.policePhase = 'charge'; this.massChargeActive = false; this.chargeTimer = Math.max(this.chargeTimer, 11);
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
      st.violence = Math.max(0, st.violence - 0.25 * dt);
    }

    // Direction de repli / ligne CRS
    const op = this.objectivePoint;
    let ccx = this.crowdCenter ? this.crowdCenter.x : this.player.x;
    let ccz = this.crowdCenter ? this.crowdCenter.z : this.player.z;

    for (const c of active) {
      c.batonCd = Math.max(0, c.batonCd - dt);
      if (c.hp <= 0 && c.state !== 'down') this._downCRS(c);
      if (c.state === 'down') {
        // À 0 PV le CRS est totalement hors de combat : sa vélocité de chute s'amortit au sol
        if (c.kx || c.kz) {
          const kx = c.kx || 0, kz = c.kz || 0;
          const mvK = this.world && this.world.moveActor ? this.world.moveActor(c.x, c.z, kx * dt * 0.4, kz * dt * 0.4, 0.33) : { x: c.x + kx * dt * 0.4, z: c.z + kz * dt * 0.4 };
          c.x = mvK.x; c.z = mvK.z;
          const dK = Math.max(0, 1 - dt * 10); c.kx *= dK; c.kz *= dK;
          if (Math.hypot(c.kx, c.kz) < 0.1) { c.kx = 0; c.kz = 0; }
        }
        c.speed = 0; c.hp = 0; c.batonCd = 999; c.reforming = false;
        continue;
      }
      if (c.kx || c.kz) {
        const kd = Math.hypot(c.kx || 0, c.kz || 0);
        if (kd > 0.08) {
          const mvK = this.world && this.world.moveActor ? this.world.moveActor(c.x, c.z, c.kx * dt, c.kz * dt, 0.33) : { x: c.x + c.kx * dt, z: c.z + c.kz * dt };
          c.x = mvK.x; c.z = mvK.z;
          const dK = Math.max(0, 1 - dt * 7.5); c.kx *= dK; c.kz *= dK;
        } else { c.kx = 0; c.kz = 0; }
      }
      if (c.reforming) {
        c.downTimer -= dt;
        if (c.downTimer <= 0) { c.reforming = false; c.state = this.policePhase; }
      }
      c.state = (c.pushedUntil || 0) > this.time ? 'pushed' : this.policePhase;

      let targetX, targetZ, spd = 0;
      const distP = Math.hypot(this.player.x - c.x, this.player.z - c.z);

      if (c.state === 'pushed') {
        if (c.pushForT !== c.pushedUntil || c.pushRestX == null) {
          const fx = c.x - ccx, fz = c.z - ccz, dd = Math.hypot(fx, fz) || 1;
          const rp = this._safePoint(c.x + (fx / dd) * 13, c.z + (fz / dd) * 13);
          c.pushRestX = rp.x; c.pushRestZ = rp.z; c.pushForT = c.pushedUntil;
        }
        const rdx = c.pushRestX - c.x, rdz = c.pushRestZ - c.z, rem = Math.hypot(rdx, rdz);
        if (rem > 0.5) { targetX = c.pushRestX; targetZ = c.pushRestZ; spd = 6.2; }
        else { targetX = c.x; targetZ = c.z; spd = 0; }
      } else if (c.state === 'charge') {
        // Capitaine et majorité visent Sacha (cible prioritaire ordonnée par le capitaine)
        const aimSacha = c.captain || this.orderChargeTimer > 0 || (c.id % 3 !== 0);
        let tgt = { x: this.player.x, z: this.player.z };
        if (!aimSacha) {
          let best = null, bd = 999;
          for (const a of this.allies) {
            if (a.removed || a.hp <= 0) continue;
            const d = Math.hypot(a.x - c.x, a.z - c.z);
            if (d < bd) { bd = d; best = a; }
          }
          if (best) tgt = best;
        }
        targetX = tgt.x; targetZ = tgt.z; spd = 5.1;

        // Barricades bloquent la charge des CRS
        for (const b of this.barricades) {
          if (b.hp <= 0) continue;
          const d = Math.hypot(b.x - c.x, b.z - c.z);
          if (d < 2.2) {
            // Barricade devant les CRS : on s'arrête et on la détruit
            targetX = c.x; targetZ = c.z; spd = 0;
            b.hp -= (st.violence > 80 ? 34 : 18) * dt;
            if (c.batonCd <= 0) { c.batonCd = 1.4; this.audio && this.audio.sfx('matraque', 0.5, d); }
            break;
          }
        }

        if (spd > 0) {
          const dd = Math.hypot(targetX - c.x, targetZ - c.z);
          if (dd < 2.45) {
            spd = 0;
            if (c.batonCd <= 0) {
              this._startCRSSwing(c, tgt);
            }
          }
        }
      } else if (c.state === 'repli') {
        // Recul loin du cortège
        const fx = c.x - ccx, fz = c.z - ccz, dd = Math.hypot(fx, fz) || 1;
        targetX = c.x + fx / dd * 14; targetZ = c.z + fz / dd * 14;
        spd = 3.2;
        st.cortege = clamp(st.cortege + 0.18 * dt, 0, 95); // victoire morale tandis qu'ils reculent
      } else {
        // Position défensive : tenir l'objectif (rond JAUNE / cercle VERT) face à Sacha, ne plus suivre passivement la foule
        const cols = 9;
        const col = c.id % cols, row = Math.floor((c.id % 18) / cols);
        const tpX = this.player.x - op.x, tpZ = this.player.z - op.z, tl = Math.hypot(tpX, tpZ) || 1;
        const nx = tpX / tl, nz = tpZ / tl; // axe du centre du rond vers le joueur (face au cordon)
        const lat = (col - (cols - 1) / 2) * 1.45;
        const front = this.stageKind === 'march' ? -1.5 + row * 2.0 : 5.5 - row * 2.0;
        targetX = op.x + nx * front + (-nz) * lat;
        targetZ = op.z + nz * front + (nx) * lat;
        // Interception agressive de Sacha dès qu'il s'approche : ne s'oublie JAMAIS pendant son invulnérabilité
        const engageR = this.stageKind === 'march' ? 11.5 : 8.5;
        let meleeTarget = null;
        if (distP < engageR && (c.calmUntil || 0) <= this.time) {
          meleeTarget = { x: this.player.x, z: this.player.z, isP: true };
        } else {
          for (const a of this.allies) {
            if (a.removed || a.hp <= 0) continue;
            const da = Math.hypot(a.x - c.x, a.z - c.z);
            if (da < 5.0) { meleeTarget = { x: a.x, z: a.z, ref: a }; break; }
          }
        }
        if (meleeTarget) {
          targetX = meleeTarget.x; targetZ = meleeTarget.z;
          spd = meleeTarget.isP ? 5.3 : 4.1;
        } else {
          spd = 3.6;
        }
      }

      const ddx = targetX - c.x, ddz = targetZ - c.z, dist = Math.hypot(ddx, ddz);
      const inSwingWindup = c.swingTarget && !c.swingResolved;
      if (inSwingWindup) {
        spd = 0;
        const stg = c.swingTarget;
        if (stg && !stg.removed) c.yaw = Math.atan2(stg.x - c.x, stg.z - c.z);
        c.speed = 0;
      } else if (dist > 1.2 && spd > 0) {
        const s = Math.min(spd, dist * 2.5);
        const mv = this.world && this.world.moveActor ? this.world.moveActor(c.x, c.z, (ddx / dist) * s * dt, (ddz / dist) * s * dt, 0.33) : this.nav.moveSlide(c.x, c.z, (ddx / dist) * s * dt, (ddz / dist) * s * dt, false);
        // Séparation simple entre CRS pour éviter l'empilement
        c.x = mv.x; c.z = mv.z;
        c.speed = s;
        c.yaw = Math.atan2(ddx, ddz);
      } else {
        c.speed = 0;
        if (!inSwingWindup && c.state !== 'repli') c.yaw = Math.atan2(ccx - c.x, ccz - c.z);
      }

      // Coup de matraque télégraphié hors charge : levée visible (0,35 s) puis abattage résolu par _updateCombatContact
      if (c.state === 'defensive' && c.batonCd <= 0 && !(c.swingTarget && !c.swingResolved)) {
        let hitA = null, hdA = 2.5;
        for (const a of this.allies) {
          if (a.removed || a.hp <= 0) continue;
          const da = Math.hypot(a.x - c.x, a.z - c.z);
          if (da < hdA) { hdA = da; hitA = a; }
        }
        let victim = null;
        if (hitA && (hdA <= distP || this.player.invuln > 0)) victim = hitA;
        else if (distP < 2.7 && this.player.invuln <= 0 && !this.player.dodging) victim = this.player;
        if (victim) this._startCRSSwing(c, victim);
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

  _triggerGameOver(reason) {
    if (this._gameOverFired) return;
    this._gameOverFired = true;
    this.ended = true;
    this.paused = true;
    this.pendingChoice = null;
    this.audio && this.audio.speak('narr_gameover', { priority: true });
    this.audio && this.audio.stopMusic();
    if (this.hooks && this.hooks.onGameOver) this.hooks.onGameOver(reason);
  }

  _markHurt(ent, sx, sz, power = 1) {
    if (!ent) return;
    const dx = ent.x - sx, dz = ent.z - sz, dd = Math.hypot(dx, dz) || 1;
    ent.hurtAt = this.time;
    ent.hurtDirX = dx / dd; ent.hurtDirZ = dz / dd;
    ent.hurtPower = power;
  }

  _spawnImpactFX(x, z, kind = 'baton', height = 1.2) {
    if (!this.fxImpacts) this.fxImpacts = [];
    this.fxImpacts.push({ x, y: this.groundY(x, z) + height, z, kind, t: this.time });
    while (this.fxImpacts.length > 18) this.fxImpacts.shift();
  }

  // Début d'une frappe de matraque annoncée : levée visible de la matraque avant impact
  _startCRSSwing(c, tgt) {
    if (!c || !tgt || c.state === 'down' || this.ended) return;
    if (c.swingTarget && !c.swingResolved) return;
    c.swingAt = this.time; c.swingDur = 0.72;
    c.swingTarget = tgt; c.swingResolved = false;
    c.batonCd = 1.45;
  }

  // Résolution des coups au moment exact de l'abattage + détection générique des dégâts subis + collisions corporelles
  _updateCombatContact(dt) {
    if (this.ended) return;
    const st = this.state;

    for (const c of this.crs) {
      if (c._hpSeen === undefined) c._hpSeen = c.hp;
      else if (c.hp < c._hpSeen - 0.5) {
        const power = clamp((c._hpSeen - c.hp) / 20, 0.7, 1.6);
        this._markHurt(c, this.player.x, this.player.z, power);
        if (c.hp > 0) this._spawnImpactFX(c.x, c.z, 'hit', 1.25);
      }
      c._hpSeen = c.hp;
      if (c.state === 'down' && c.hp <= 0 && c._downT === undefined) c._downT = this.time;
      if (c.state !== 'down') c._downT = undefined;
    }
    for (const a of this.allies) {
      if (a.removed || a.hp === undefined) continue;
      if (a._hpSeen === undefined) a._hpSeen = a.hp;
      else if (a.hp < a._hpSeen - 0.5) {
        this._markHurt(a, a.hurtDirX !== undefined ? a.x - (a.hurtDirX || 1) : this.player.x, a.z - (a.hurtDirZ || 0), 1);
      }
      a._hpSeen = a.hp;
    }

    for (const c of this.crs) {
      if (!c.active || c.state === 'down' || !c.swingTarget || c.swingResolved) continue;
      const el = this.time - (c.swingAt || 0), dur = c.swingDur || 0.72;
      if (el < dur * 0.68) continue;
      c.swingResolved = true;
      const tgt = c.swingTarget;
      c.swingTarget = null;
      if (!tgt || this.ended) continue;
      if (tgt === this.player) {
        const dp = Math.hypot(this.player.x - c.x, this.player.z - c.z);
        if (dp < 2.95 && !this.player.dodging && this.player.invuln <= 0) {
          const protectedByCrowd = this.allies.filter(a => !a.removed && a.hp > 0 && Math.hypot(a.x - this.player.x, a.z - this.player.z) < 8).length >= 5;
          const dmgP = Math.round((st.violence > 80 ? 19 : 13) * (protectedByCrowd ? 0.55 : 1));
          this._damagePlayer(dmgP, c.x, c.z);
          this.player.invuln = 1.15;
          const kx = (this.player.x - c.x) / Math.max(0.2, dp), kz = (this.player.z - c.z) / Math.max(0.2, dp);
          this.player.knockVx = (this.player.knockVx || 0) + kx * 4.8; this.player.knockVz = (this.player.knockVz || 0) + kz * 4.8;
          this.audio && this.audio.sfx('matraque', 0.85, dp);
        } else {
          this.audio && this.audio.sfx('radio', 0.12, dp);
        }
      } else if (!tgt.removed && tgt.hp > 0) {
        const da = Math.hypot(tgt.x - c.x, tgt.z - c.z);
        if (da < 3.05) {
          const admg = st.violence > 80 ? 30 : 20;
          this._damageAlly(tgt, admg, c.x, c.z);
          st.cortege = clamp(st.cortege - 0.4, 0, 100);
          st.solidarite = clamp(st.solidarite - 0.3, 0, 100);
          this.audio && this.audio.sfx('matraque', 0.65, da);
          if (tgt.hp <= 0 || Math.random() < 0.12) this.spawnWoundedNear(tgt.x, tgt.z);
        }
      }
    }

    const p = this.player;
    const _collide = (A, B, minD, isPlayerA, isPlayerB) => {
      if (A.state === 'down' || B.state === 'down' || (A.hp !== undefined && A.hp <= 0) || (B.hp !== undefined && B.hp <= 0) || A.removed || B.removed) return;
      const dx = A.x - B.x, dz = A.z - B.z, d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD || d2 < 0.0004) return;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, ov = minD - d;
      if (isPlayerA) { A.knockVx = (A.knockVx || 0) + nx * ov * 7; A.knockVz = (A.knockVz || 0) + nz * ov * 7; }
      else { A.x += nx * ov * 0.5; A.z += nz * ov * 0.5; if (!isPlayerB) { A.kx = (A.kx || 0) + nx * ov * 5; A.kz = (A.kz || 0) + nz * ov * 5; } }
      if (!isPlayerB) { B.kx = (B.kx || 0) - nx * ov * 5; B.kz = (B.kz || 0) - nz * ov * 5; }
      const speedA = Math.hypot(A.kx || 0, A.kz || 0) + (A.speed || 0), speedB = Math.hypot(B.kx || 0, B.kz || 0) + (B.speed || 0);
      const rel = Math.max(speedA, speedB);
      const lastB = Math.max(A.bumpAt || -99, B.bumpAt || -99);
      if (rel > 2.3 && this.time - lastB > 0.55) {
        A.bumpAt = this.time; A.bumpDirX = nx; A.bumpDirZ = nz; A.bumpPower = Math.min(1.1, 0.45 + rel * 0.08);
        B.bumpAt = this.time; B.bumpDirX = -nx; B.bumpDirZ = -nz; B.bumpPower = Math.min(1.1, 0.45 + rel * 0.08);
        if (rel > 4.2) this._spawnImpactFX((A.x + B.x) / 2, (A.z + B.z) / 2, 'bump', 1.15);
      }
    };
    for (const c of this.crs) {
      if (!c.active) continue;
      _collide(p, c, 0.92, true, false);
      for (const a of this.allies) _collide(a, c, 0.86, false, false);
    }
  }

  _damagePlayer(dmg, sx, sz) {
    if (this.ended) return;
    const st = this.state;
    const mult = (this.time < (this.crowdShieldUntil || 0)) ? 0.45 : 1;
    st.sante = clamp(st.sante - dmg * mult, 0, 100);
    this._lastDamageAt = this.time;
    if (dmg >= 4) {
      this._markHurt(this.player, sx !== undefined ? sx : this.player.x, sz !== undefined ? sz : this.player.z + 1, clamp(dmg / 14, 0.75, 1.5));
      this._spawnImpactFX(this.player.x, this.player.z, 'baton', 1.25);
    }
    if (sx !== undefined && sz !== undefined) {
      const dx = this.player.x - sx, dz = this.player.z - sz, dd = Math.hypot(dx, dz) || 1;
      this.player.knockVx = (this.player.knockVx || 0) + (dx / dd) * 3.0;
      this.player.knockVz = (this.player.knockVz || 0) + (dz / dd) * 3.0;
    }
    if (st.sante <= 0) this._triggerGameOver('sante');
  }

  _addShield(sec) {
    this.crowdShieldUntil = Math.max(this.crowdShieldUntil || 0, this.time) + sec;
  }

  _calmPolice(sec) {
    this._addShield(sec);
    for (const c of this.crs) {
      if (!c.active || c.state === 'down' || c.hp <= 0) continue;
      const d = Math.hypot(c.x - this.player.x, c.z - this.player.z);
      if (d < 38) {
        c.calmUntil = this.time + sec;
        c.batonCd = Math.max(c.batonCd || 0, sec);
        if (c.state === 'charge') c.state = 'defensive';
      }
      if (d < 14) {
        const fx = (c.x - this.player.x) / (d || 1), fz = (c.z - this.player.z) / (d || 1);
        const sp = this._safePoint(this.player.x + fx * 16, this.player.z + fz * 16);
        c.x = sp.x; c.z = sp.z;
        c.pushedUntil = this.time + 10;
        c.state = 'pushed';
      }
    }
  }

  _collectiveCharge(dmg, radius, pushM = 11) {
    let hits = 0;
    for (const c of this.crs) {
      if (!c.active || c.state === 'down' || c.hp <= 0) continue;
      const dx = c.x - this.player.x, dz = c.z - this.player.z, d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const fx = dx / (d || 1), fz = dz / (d || 1);
      c.hp -= dmg; c.lastHitAt = this.time;
      const sp = this._safePoint(c.x + fx * pushM, c.z + fz * pushM);
      c.x = sp.x; c.z = sp.z;
      c.pushedUntil = this.time + 12;
      c.pushRestX = sp.x; c.pushRestZ = sp.z;
      if (c.hp <= 0) this._downCRS(c);
      else { c.state = 'pushed'; c.batonCd = Math.max(c.batonCd || 0, 4.0); }
      hits++;
    }
    if (this.stageKind === 'march') this.phaseProgress = clamp(this.phaseProgress + 0.12, 0, 1);
    this.audio && this.audio.sfx('foule', 0.85);
    return hits;
  }

  _crowdAllyForfeit(n) {
    const cand = this.allies.filter(a => !a.removed && a.hp > 0).sort((a, b) =>
      Math.hypot(b.x - this.player.x, b.z - this.player.z) - Math.hypot(a.x - this.player.x, a.z - this.player.z));
    for (const a of cand.slice(0, n)) { a.removed = true; a.state = 'leave'; }
  }

  _downCRS(c) {
    if (c.state === 'down' || c.hp <= 0) {
      c.state = 'down'; c.hp = 0; c.speed = 0; return;
    }
    c.state = 'down'; c.hp = 0; c.downTimer = 9999; c.speed = 0; c.reforming = false; c.batonCd = 999;
  }

  _damageAlly(a, dmg, srcX, srcZ) {
    if (!a || a.removed || a.hp <= 0) return;
    a.hp = Math.max(0, a.hp - dmg);
    a.lastHitAt = this.time;
    this._markHurt(a, srcX !== undefined ? srcX : a.x - (a.x - this.player.x) * 0.1, srcZ !== undefined ? srcZ : a.z + 1, clamp(dmg / 20, 0.8, 1.5));
    if (dmg >= 5) this._spawnImpactFX(a.x, a.z, 'baton', 1.2);
    if (srcX !== undefined && srcZ !== undefined) {
      const dx = a.x - srcX, dz = a.z - srcZ, dd = Math.hypot(dx, dz) || 1;
      a.kx = (a.kx || 0) + (dx / dd) * 6.2; a.kz = (a.kz || 0) + (dz / dd) * 6.2;
    }
    if (a.hp <= 0) { a.hp = 0; a.state = 'down'; a.speed = 0; a.anim = 'idle'; }
  }

  _reinforceCRS() {
    // Les renforts n'arrivent qu'en faisant avancer un réserviste inactif (jamais en relevant un CRS à 0 PV)
    const cand = this.crs.find(c => !c.active);
    if (cand) {
      cand.active = true; cand.state = 'defensive'; cand.reforming = false;
      cand.hp = 100; cand.maxHp = 100; cand.batonCd = 1.5;
      cand.x = this.objectivePoint.x; cand.z = this.objectivePoint.z + 35;
      cand.speed = 0;
    }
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
          if (Math.hypot(c.x - p.x, c.z - p.z) < 1.5 && p.y < this.nav.groundY(c.x, c.z) + 2.2) { hitCRS = c; break; }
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
        const push = p.type === 'mortar' || p.type === 'bin' ? 3.0 : 1.1;
        c.x += nx * push; c.z += nz * push;
        hits++;
        if (c.hp <= 0) this._downCRS(c);
      }
    }
    if (spec.fire) {
      this.fires.push({ x: p.x, z: p.z, r: spec.aoe * 0.85, life: 14 });
      if (this.fires.length > 12) this.fires.shift();
      this.audio && this.audio.sfx('vitre', 0.8);
      this._later(320, () => { this.audio && this.audio.sfx('incendie', 0.65); });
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
      this.world.spawnImpact(p.x, iy + 0.4, p.z, p.type === 'mortar' ? 0xffcf75 : 0xdad4c8, p.type === 'mortar' ? 4.5 : 1.6);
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
      isoTimer: this.isolatedTimer || 0, nearMates: this.nearMates || 0, nearCops: this.nearCops || 0, crowdDist: this.crowdDist || 0, matesClose: this.matesClose || 0,
      objectiveDist: Math.hypot(this.player.x - this.objectivePoint.x, this.player.z - this.objectivePoint.z),
    };
  }
}
