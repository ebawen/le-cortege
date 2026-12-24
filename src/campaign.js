// Scénario militant — campagne de mobilisation active en 5 niveaux (5 étapes concrètes par niveau).
// Remplace l'ancien minuteur passif (phaseProgress += dt / phaseTarget) : la progression dépend
// désormais de la présence collective du joueur, de la mobilisation et du rapport de force local.

export const CAMPAIGN = {
  1: {
    tactic: 'Ta mission : construire la manif. Suis la flèche vers les cercles VERTS pour rallier des riverains (ta foule grossit vraiment !), amène ton groupe dans les cercles JAUNES et écarte les cordons CRS. Touche la mini-carte (ou M) pour voir le quartier.',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Rallier les riverains' },
      { kind: 'reach', holdSec: 10, title: 'Mener le cortège au carrefour' },
      { kind: 'clear', clearCount: 4, title: 'Percer le premier cordon' },
      { kind: 'hold', holdSec: 20, title: 'Tenir la rue de la Mairie ensemble' },
      { kind: 'reach', holdSec: 11, title: 'Convergence place de la Révolution' },
    ],
  },
  2: {
    tactic: 'Sous les gaz de la Grande Rue : garde de la Solidarité pour que la foule te suive, utilise le masque (Sac) et le sérum (X). Éloigne-toi des fumées grises visibles sur la carte. Réussir une étape te donne un flacon de sérum.',
    stages: [
      { kind: 'reach', holdSec: 9, title: 'Faire sortir le groupe du premier gaz' },
      { kind: 'hold', holdSec: 20, title: 'Regrouper les manifestants à l’abri' },
      { kind: 'mobilize', count: 2, title: 'Rallier secouristes et solidaires' },
      { kind: 'clear', clearCount: 5, title: 'Ouvrir la Grande Rue en écartant le cordon' },
      { kind: 'reach', holdSec: 10, title: 'Se regrouper place de la Révolution' },
    ],
  },
  3: {
    tactic: 'Bataille de Pont Battant : le pont est un couloir, pas de route de contournement. Regroupe ton cortège avant chaque ligne CRS (Cri pour rallier et remonter le moral), écarte les cordons avec Agir au contact ou les projectiles — à toi de choisir l’escalade ou la retenue.',
    stages: [
      { kind: 'reach', holdSec: 10, title: 'Rejoindre l’entrée du pont ensemble' },
      { kind: 'clear', clearCount: 6, title: 'Franchir le premier cordon sur le pont' },
      { kind: 'hold', holdSec: 24, title: 'Tenir le milieu du pont sous pression' },
      { kind: 'clear', clearCount: 6, title: 'Écarter la seconde ligne côté rive droite' },
      { kind: 'reach', holdSec: 10, title: 'Atteindre l’autre rive vers la Révolution' },
    ],
  },
  4: {
    tactic: 'Mme Berthelot propose une médiation pendant que le Préfet fait monter la pression. La force de ta délégation décide de la négociation : un cortège large et soudé (Solidarité haute, Cortège élevé) obtient gain de cause.',
    stages: [
      { kind: 'mobilize', count: 3, title: 'Construire une délégation de masse' },
      { kind: 'reach', holdSec: 10, title: 'Conduire la délégation vers l’Hôtel de ville' },
      { kind: 'hold', holdSec: 22, title: 'Tenir la position face aux intimidations CRS' },
      { kind: 'clear', clearCount: 6, title: 'Rompre la tentative d’encerclement' },
      { kind: 'reach', holdSec: 11, title: 'Masser le cortège devant le Préfet' },
    ],
  },
  5: {
    tactic: 'Le Préfet promet que « la réponse sera 0 » : montre-lui que la rue décide autrement. Rassemble les derniers secteurs, marche sur la Préfecture, ouvre la voie jusqu’aux grilles et tiens debout collectivement jusqu’au bout.',
    stages: [
      { kind: 'mobilize', count: 3, title: 'Dernier appel : mobiliser les quartiers' },
      { kind: 'reach', holdSec: 11, title: 'Marcher sur la Préfecture' },
      { kind: 'clear', clearCount: 7, title: 'Ouvrir la voie jusqu’aux grilles' },
      { kind: 'hold', holdSec: 25, title: 'Tenir debout sous les gaz et les tirs' },
      { kind: 'hold', holdSec: 24, title: 'Faire entendre la rue devant le Préfet' },
    ],
  },
};

// Sous-effets réels (calculés depuis sim.choose) affichés sur les boutons de choix moral.
// Clés 1..6 (ch.id dans CHOICES_DATA).
export const CHOICE_FX = {
  1: { a: '+14 Solidarité, +9 Cortège, -6 Violence', b: '-10 Solidarité, -5 Cortège, +6 Violence' },
  2: { a: '+12 Solidarité, +8 Cortège, -6 Santé', b: '-12 Solidarité, -6 Cortège' },
  3: { a: '-18 Violence, +9 Solidarité, +6 Cortège', b: '+15 Violence, -6 Solidarité' },
  4: { a: '-14 Violence, +5 Solidarité, +5 Cortège', b: '+1 Mortier lancé dans la rue (+Violence)' },
  5: { a: '+12 Solidarité, +8 Cortège, blessé secouru', b: '+10 Violence, -6 Solidarité, charge CRS' },
  6: { a: 'Grâce accordée : -20 Violence, +8 Solidarité', b: '+16 Violence, -8 Solidarité (finit pour Pont)' },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function currentStageDef(sim) {
  const c = CAMPAIGN[sim.levelNum] || CAMPAIGN[1];
  return c.stages[Math.min(c.stages.length - 1, Math.max(0, sim.phaseIdx))] || c.stages[0];
}

// Place k points de ralliement praticables à portée de marche (22..65 m) de la position du joueur,
// orientés vers l'objectif de phase (avec un éventail gauche/droite pour les carrefours).
function computeRallyPoints(sim, count, anchorX, anchorZ) {
  const ph = sim.routeData.phases[sim.phaseIdx] || sim.routeData.start;
  const baseAng = Math.atan2(ph[0] - anchorX, ph[1] - anchorZ);
  const totalDist = Math.hypot(ph[0] - anchorX, ph[1] - anchorZ);
  const offsets = count >= 3 ? [-0.42, 0.42, 0.0] : [-0.3, 0.3];
  const pts = [];
  for (let i = 0; i < count; i++) {
    const dist = clamp(Math.min(totalDist * 0.55, 34 + i * 16), 20, 52);
    const ang = baseAng + (offsets[i] || 0);
    const rx = anchorX + Math.sin(ang) * dist;
    const rz = anchorZ + Math.cos(ang) * dist;
    const sp = sim._safePoint(rx, rz);
    // Éviter que deux points ne se superposent
    let fx = sp.x, fz = sp.z;
    for (const prev of pts) {
      if (Math.hypot(prev.x - fx, prev.z - fz) < 11) {
        const alt = sim._safePoint(anchorX + Math.sin(baseAng + 0.65 * (i % 2 ? 1 : -1)) * (dist + 12), anchorZ + Math.cos(baseAng + 0.65 * (i % 2 ? 1 : -1)) * (dist + 12));
        fx = alt.x; fz = alt.z;
      }
    }
    pts.push({ x: fx, z: fz, r: 7.5, done: false, localT: 0 });
  }
  return pts;
}

export function setupStage(sim) {
  const def = currentStageDef(sim);
  const ph = sim.routeData.phases[sim.phaseIdx] || sim.routeData.start;
  const tx = ph[0], tz = ph[1];
  sim.stageDef = def;
  sim.stageKind = def.kind;
  sim.stageTitle = def.title;
  sim.stageHint = '';
  sim.rallyPoints = [];
  sim.stageClearIds = [];
  sim._stageAnchor = { x: sim.player.x, z: sim.player.z };

  if (def.kind === 'mobilize') {
    sim.rallyPoints = computeRallyPoints(sim, def.count || 2, sim.player.x, sim.player.z);
    const first = sim.rallyPoints[0];
    sim.objectivePoint = first ? { x: first.x, z: first.z, radius: first.r } : { x: tx, z: tz, radius: 14 };
    sim.phaseProgress = 0;
  } else if (def.kind === 'clear') {
    const sp = sim._safePoint(tx, tz);
    sim.objectivePoint = { x: sp.x, z: sp.z, radius: 18 };
    // Organiser un vrai cordon de CRS autour du point stratégique (assez de CRS debout pour l'objectif)
    const needActive = Math.max((def.clearCount || 5) + 3, 10);
    const standing = sim.crs.filter(c => c.active && c.state !== 'down' && c.hp > 0);
    const poolOrder = sim.crs.slice().sort((a, b) => {
      const da = Math.hypot(a.x - sp.x, a.z - sp.z), db = Math.hypot(b.x - sp.x, b.z - sp.z);
      return da - db;
    });
    let activeCount = standing.length;
    if (activeCount < needActive) {
      for (const c of poolOrder) {
        if (activeCount >= needActive) break;
        if (c.active && c.state !== 'down' && c.hp > 0) continue;
        c.active = true; c.removed = false; c.hp = 100; c.maxHp = 100; c.state = 'defensive';
        c.reforming = false; c.downTimer = 0; c.batonCd = 1.5; c.calmUntil = 0;
        activeCount++;
      }
    }
    // Placer un cordon resserré face au joueur autour de (sp.x, sp.z)
    const crsLine = sim.crs.filter(c => c.active && c.hp > 0 && c.state !== 'down');
    const faceAng = Math.atan2(sim.player.x - sp.x, sim.player.z - sp.z);
    const nPlace = Math.min(crsLine.length, 14);
    for (let i = 0; i < nPlace; i++) {
      const c = crsLine[i];
      const row = Math.floor(i / 7), col = i % 7 - 3;
      const lx = sp.x + Math.sin(faceAng) * (row * 2.4) + Math.cos(faceAng) * col * 2.1;
      const lz = sp.z + Math.cos(faceAng) * (row * 2.4) - Math.sin(faceAng) * col * 2.1;
      const p = sim._safePoint(lx, lz);
      c.x = p.x; c.z = p.z; c.yaw = faceAng + Math.PI; c.state = 'defensive'; c.batonCd = Math.max(c.batonCd || 0, 2.2);
    }
    sim.stageClearIds = crsLine.slice(0, nPlace).map(c => c.id);
    sim.stageClearTarget = Math.min(def.clearCount || 5, Math.max(1, sim.stageClearIds.length));
    sim.phaseProgress = 0;
  } else {
    const sp = sim._safePoint(tx, tz);
    sim.objectivePoint = { x: sp.x, z: sp.z, radius: def.kind === 'reach' ? 15 : 13 };
    sim.phaseProgress = 0;
  }
}

// Rallie des sympathisants autour de (x, z) : réactive des slots du pool 34 non présents (removed).
export function rallyAllies(sim, x, z, n = 5) {
  const inactive = sim.allies.filter(a => a.removed);
  const chosen = inactive.slice(0, n);
  for (let k = 0; k < chosen.length; k++) {
    const a = chosen[k];
    const ang = (k / Math.max(1, chosen.length)) * Math.PI * 2 + sim.time * 0.5;
    const sp = sim._safePoint(x + Math.cos(ang) * 2.6, z + Math.sin(ang) * 2.6);
    a.removed = false; a.active = true; a.hp = 100; a.maxHp = 100;
    a.x = sp.x; a.z = sp.z; a.state = 'follow'; a.downTimer = 0; a.kx = 0; a.kz = 0; a.lastHitAt = sim.time;
  }
  // Répartir proprement toutes les positions de formation autour de Sacha
  const activeList = sim.allies.filter(a => !a.removed);
  const total = activeList.length || 1;
  activeList.forEach((a, idx) => {
    a.offA = (idx / total) * Math.PI * 2 + Math.sin(idx * 3.7) * 0.22;
    a.offR = 2.1 + (idx % 4) * 1.05 + (idx % 3) * 0.25;
  });
  const st = sim.state;
  st.cortege = clamp(st.cortege + 9 + chosen.length * 0.6, 0, 100);
  st.solidarite = clamp(st.solidarite + 7, 0, 100);
  st.violence = clamp(st.violence - 4, 0, 100);
  if (chosen.length) {
    sim.audio && sim.audio.sfx('foule', 0.85);
    sim.audio && sim.audio.speakCooldown('foule_05', 16);
  }
  return chosen.length;
}

// Ralliement des groupes proches par un Cri réussi (depuis _finishQTE de sim.js).
export function rallyNearByCry(sim, radius = 26) {
  if (!sim.rallyPoints || !sim.rallyPoints.length) return 0;
  let n = 0;
  for (const pt of sim.rallyPoints) {
    if (!pt.done && Math.hypot(pt.x - sim.player.x, pt.z - sim.player.z) <= radius) {
      _completeRallyPoint(sim, pt);
      n++;
    }
  }
  if (n) _syncMobilizeProgress(sim);
  return n;
}

function _completeRallyPoint(sim, pt) {
  if (pt.done) return;
  pt.done = true;
  rallyAllies(sim, pt.x, pt.z, 5);
  if (sim.levelNum === 2) sim.state.inv.serum = Math.min(3, sim.state.inv.serum + 1);
}

function _syncMobilizeProgress(sim) {
  const pts = sim.rallyPoints || [];
  const done = pts.filter(p => p.done).length;
  const cur = pts.find(p => !p.done);
  if (cur) {
    sim.objectivePoint = { x: cur.x, z: cur.z, radius: cur.r };
    sim.phaseProgress = clamp(done / Math.max(1, pts.length), 0, 0.92);
  } else {
    sim.phaseProgress = 1;
  }
}

export function tickStage(sim, dt) {
  const def = sim.stageDef || currentStageDef(sim);
  const st = sim.state, p = sim.player, op = sim.objectivePoint;
  const dObj = Math.hypot(p.x - op.x, p.z - op.z);
  const inZone = dObj <= (op.radius || 15);

  if (def.kind === 'mobilize') {
    let insideAny = false;
    for (const pt of (sim.rallyPoints || [])) {
      if (pt.done) continue;
      if (Math.hypot(p.x - pt.x, p.z - pt.z) <= pt.r) {
        pt.localT += dt;
        insideAny = true;
        if (pt.localT >= 1.2) _completeRallyPoint(sim, pt);
      } else {
        pt.localT = Math.max(0, (pt.localT || 0) - dt * 0.5);
      }
    }
    const done = sim.rallyPoints.filter(r => r.done).length;
    const curPt = sim.rallyPoints.find(r => !r.done);
    const dCur = curPt ? Math.round(Math.hypot(p.x - curPt.x, p.z - curPt.z)) : 0;
    sim.stageHint = done >= sim.rallyPoints.length ? 'Mobilisation réussie !'
      : insideAny ? 'Ralliement en cours…'
      : `Cercle vert · ${dCur} m`;
    _syncMobilizeProgress(sim);
    if (sim.phaseProgress >= 1) sim._completePhase();
    return;
  }

  if (def.kind === 'clear') {
    let count = 0;
    const ids = sim.stageClearIds || [];
    for (const c of sim.crs) {
      if (!c.active || !ids.includes(c.id)) continue;
      if (c.hp <= 0 || c.state === 'down' || (c.pushedUntil || 0) > sim.time) count++;
    }
    const target = sim.stageClearTarget || 5;
    sim.phaseProgress = clamp(count / target, 0, 1);
    sim.stageHint = `CRS écartés ${Math.min(count, target)}/${target} · Agir`;
    if (count >= target) {
      sim.policePhase = 'repli'; sim.repliTimer = 8;
      sim._completePhase();
    }
    return;
  }

  if (def.kind === 'reach') {
    const holdSec = def.holdSec || 11;
    if (inZone && st.cortege > 12) {
      sim.phaseProgress = clamp(sim.phaseProgress + dt / holdSec, 0, 1);
      sim.stageHint = `Tiens le cercle · ${Math.ceil(holdSec * (1 - sim.phaseProgress))} s`;
    } else if (st.cortege <= 12) {
      sim.stageHint = 'Cortège trop faible : lance un Cri pour rallier !';
    } else {
      sim.stageHint = `Cercle jaune · ${Math.round(dObj)} m`;
    }
    if (sim.phaseProgress >= 1) sim._completePhase();
    return;
  }

  // kind === 'hold'
  const holdSec = def.holdSec || 24;
  if (inZone && st.cortege > 18) {
    sim.phaseProgress = clamp(sim.phaseProgress + dt / holdSec, 0, 1);
    sim.stageHint = `Tiens ensemble · ${Math.ceil(holdSec * (1 - sim.phaseProgress))} s`;
  } else if (st.cortege <= 18) {
    sim.stageHint = 'Cohésion faible : Cri + Solidarité pour te regrouper';
  } else {
    sim.phaseProgress = Math.max(0, sim.phaseProgress - dt * 0.004);
    sim.stageHint = `Reviens · ${Math.round(dObj)} m`;
  }
  if (sim.phaseProgress >= 1) sim._completePhase();
}
