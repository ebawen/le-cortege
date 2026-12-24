// Campagne militante — principe simple et repeté : VERT pour grossir la manif, JAUNE pour mener le cortège et forcer les barrages.
// Remplace le minuteur passif ET la multiplication des mécaniques : toujours les mêmes 2 verbes.

export const CAMPAIGN = {
  1: {
    tactic: 'Un seul principe : VERT pour rallier du monde, JAUNE pour mener la manif. Suis la boussole au centre de l’écran (ou touche la mini-carte en haut à droite pour la grande carte).',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Rallie les riverains (VERT)' },
      { kind: 'march', title: 'Mène ta manif rue de la Mairie (JAUNE)' },
      { kind: 'mobilize', count: 2, title: 'Rallie les commerçants (VERT)' },
      { kind: 'march', title: 'Force le barrage CRS (JAUNE)' },
      { kind: 'march', title: 'Convergence place de la Révolution (JAUNE)' },
    ],
  },
  2: {
    tactic: 'Même règle : ronds VERTS pour rallier des solidaires, grand rond JAUNE pour ouvrir la Grande Rue avec ta foule. Si le gaz te suffoque, le bouton Masque/Sérum s’affiche tout seul.',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Rallie les solidaires (VERT)' },
      { kind: 'march', title: 'Mène ta manif dans la Grande Rue (JAUNE)' },
      { kind: 'mobilize', count: 2, title: 'Regroupe de nouveaux secteurs (VERT)' },
      { kind: 'march', title: 'Brise la ligne CRS (JAUNE)' },
      { kind: 'march', title: 'Place de la Révolution ensemble (JAUNE)' },
    ],
  },
  3: {
    tactic: 'Le pont est étroit : tiens ton groupe soudé. Suis les ronds VERTS puis emmène toute la manif dans le grand rond JAUNE pour franchir les lignes CRS.',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Rallie le quartier du pont (VERT)' },
      { kind: 'march', title: 'Entre sur Pont Battant ensemble (JAUNE)' },
      { kind: 'mobilize', count: 2, title: 'Rallie les renforts (VERT)' },
      { kind: 'march', title: 'Franchis le milieu du pont (JAUNE)' },
      { kind: 'march', title: 'Atteins l’autre rive (JAUNE)' },
    ],
  },
  4: {
    tactic: 'La force de ta délégation décide de la négociation. Suis les ronds VERTS pour grossir le groupe, puis tiens le rond JAUNE devant l’Hôtel de ville.',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Construire une délégation (VERT)' },
      { kind: 'march', title: 'Conduire la délégation au centre (JAUNE)' },
      { kind: 'mobilize', count: 2, title: 'Appeler le quartier (VERT)' },
      { kind: 'march', title: 'Rompre l’encerclement CRS (JAUNE)' },
      { kind: 'march', title: 'Masser le cortège devant la Mairie (JAUNE)' },
    ],
  },
  5: {
    tactic: 'Dernier appel : marche sur la Préfecture. Ronds VERTS pour mobiliser les derniers secteurs, rond JAUNE avec ta foule pour ouvrir la voie jusqu’aux grilles.',
    stages: [
      { kind: 'mobilize', count: 2, title: 'Mobilise les quartiers (VERT)' },
      { kind: 'march', title: 'Marche sur la Préfecture (JAUNE)' },
      { kind: 'mobilize', count: 2, title: 'Derniers renforts (VERT)' },
      { kind: 'march', title: 'Ouvre la voie aux grilles (JAUNE)' },
      { kind: 'march', title: 'Faire entendre la rue (JAUNE)' },
    ],
  },
};

export const CHOICE_FX = {
  1: { a: 'Relève le blessé · +2 camarades · Bouclier 20 s', b: 'Percée de cordon (CRS repoussés) · −2 camarades' },
  2: { a: '+3 camarades · Bouclier 25 s · Santé −6', b: '1 camarade blessé à secourir · +10 Violence' },
  3: { a: 'Stoppe les charges CRS (25 s) · +2 camarades', b: 'Impact sur le cordon · Charge CRS immédiate !' },
  4: { a: 'Barricade posée devant toi · Bouclier 15 s', b: 'Mortier sur le cordon + réserves · Riposte CRS' },
  5: { a: 'Sauve 2 camarades · Santé +15 · Bouclier 15 s', b: 'Avance JAUNE +30 % · Charge CRS différée' },
  6: { a: 'Cordon apaisé 25 s · +2 camarades', b: 'Charge collective massive · Riposte CRS 15 s' },
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function currentStageDef(sim) {
  const c = CAMPAIGN[sim.levelNum] || CAMPAIGN[1];
  return c.stages[Math.min(c.stages.length - 1, Math.max(0, sim.phaseIdx))] || c.stages[0];
}

// Place les cercles VERTS EN AVANT sur la direction de la prochaine étape jaune :
// aller les chercher fait déjà avancer le joueur vers la suite (zéro zigzag punitif).
function computeRallyPoints(sim, count, anchorX, anchorZ) {
  const targetPh = sim.routeData.phases[Math.min(sim.routeData.phases.length - 1, sim.phaseIdx + 1)] || sim.routeData.phases[sim.phaseIdx];
  const baseAng = Math.atan2(targetPh[0] - anchorX, targetPh[1] - anchorZ);
  const pts = [];
  const specs = count >= 2 ? [[22, -0.2], [42, 0.16]] : [[22, 0]];
  for (let i = 0; i < count; i++) {
    const [dist, off] = specs[i] || [30 + i * 22, 0];
    const ang = baseAng + off;
    let sp = sim._safePoint(anchorX + Math.sin(ang) * dist, anchorZ + Math.cos(ang) * dist);
    // Vérifier qu'on ne pose pas le cercle vert sur l'autre ou derrière une barrière
    if (pts.some(p => Math.hypot(p.x - sp.x, p.z - sp.z) < 16)) {
      sp = sim._safePoint(anchorX + Math.sin(baseAng + 0.35) * (dist + 10), anchorZ + Math.cos(baseAng + 0.35) * (dist + 10));
    }
    pts.push({ x: sp.x, z: sp.z, r: 8, done: false, localT: 0 });
  }
  return pts;
}

export function setupStage(sim) {
  const def = currentStageDef(sim);
  const ph = sim.routeData.phases[sim.phaseIdx] || sim.routeData.start;
  sim.stageDef = def;
  sim.stageKind = def.kind;
  sim.stageTitle = def.title;
  sim.stageHint = '';
  sim.rallyPoints = [];
  sim.stageClearIds = [];
  sim._pushPulseT = 0;
  sim._stageIntroT = sim.time;

  if (def.kind === 'mobilize') {
    sim.rallyPoints = computeRallyPoints(sim, def.count || 2, sim.player.x, sim.player.z);
    const first = sim.rallyPoints[0];
    sim.objectivePoint = first ? { x: first.x, z: first.z, radius: first.r } : { x: ph[0], z: ph[1], radius: 16 };
    sim.phaseProgress = 0;
  } else {
    const sp = sim._safePoint(ph[0], ph[1]);
    sim.objectivePoint = { x: sp.x, z: sp.z, radius: 18 };
    // Former un barrage CRS lisible autour du point JAUNE (qu'on verra céder sous notre poussée)
    const needActive = 14;
    const crsAll = sim.crs;
    let activeCount = crsAll.filter(c => c.active && c.state !== 'down' && c.hp > 0).length;
    if (activeCount < needActive) {
      for (const c of crsAll) {
        if (activeCount >= needActive) break;
        if (c.active && c.state !== 'down' && c.hp > 0) continue;
        c.active = true; c.removed = false; c.hp = 100; c.maxHp = 100; c.state = 'defensive';
        c.reforming = false; c.downTimer = 0; c.batonCd = 1.8; c.calmUntil = 0; c.pushedUntil = 0;
        activeCount++;
      }
    }
    const standing = crsAll.filter(c => c.active && c.hp > 0 && c.state !== 'down');
    const faceAng = Math.atan2(sim.player.x - sp.x, sim.player.z - sp.z); // direction du barrage vers le joueur
    const nPlace = Math.min(standing.length, 12);
    const placed = [];
    for (let i = 0; i < nPlace; i++) {
      const row = Math.floor(i / 6), col = (i % 6) - 2.5;
      const distFront = -2.5 + row * 3.2; // ligne face à l'arrivée du joueur, légèrement côté joueur
      const lx = sp.x + Math.sin(faceAng) * (distFront + 5) + Math.cos(faceAng) * col * 2.6;
      const lz = sp.z + Math.cos(faceAng) * (distFront + 5) - Math.sin(faceAng) * col * 2.6;
      const p = sim._safePoint(lx, lz);
      const c = standing[i];
      c.x = p.x; c.z = p.z; c.yaw = faceAng; c.state = 'defensive'; c.pushedUntil = 0;
      c.batonCd = Math.max(c.batonCd || 0, 2.5);
      placed.push(c.id);
    }
    sim.stageClearIds = placed;
    sim.phaseProgress = 0;
  }
}

export function rallyAllies(sim, x, z, n = 6) {
  const inactive = sim.allies.filter(a => a.removed || a.hp <= 0);
  const chosen = inactive.slice(0, n);
  for (let k = 0; k < chosen.length; k++) {
    const a = chosen[k];
    const ang = (k / Math.max(1, chosen.length)) * Math.PI * 2 + sim.time * 0.5;
    const sp = sim._safePoint(x + Math.cos(ang) * 2.8, z + Math.sin(ang) * 2.8);
    a.removed = false; a.active = true; a.hp = 100; a.maxHp = 100;
    a.x = sp.x; a.z = sp.z; a.state = 'follow'; a.downTimer = 0; a.kx = 0; a.kz = 0; a.lastHitAt = sim.time;
  }
  // Réorganiser la formation autour de Sacha
  const activeList = sim.allies.filter(a => !a.removed);
  const total = activeList.length || 1;
  activeList.forEach((a, idx) => {
    a.offA = (idx / total) * Math.PI * 2 + Math.sin(idx * 3.7) * 0.22;
    a.offR = 2.1 + (idx % 4) * 1.05 + (idx % 3) * 0.25;
  });
  const st = sim.state;
  st.cortege = clamp(st.cortege + 10, 0, 100);
  st.solidarite = clamp(st.solidarite + 8, 0, 100);
  st.violence = clamp(st.violence - 4, 0, 100);
  st.souffle = clamp(st.souffle + 15, 0, 100);
  if (chosen.length) sim.audio && sim.audio.sfx('foule', 0.85);
  if (chosen.length) sim.audio && sim.audio.speakCooldown('foule_05', 14);
  return chosen.length;
}

export function rallyNearByCry(sim, radius = 30) {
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
  const n = rallyAllies(sim, pt.x, pt.z, 6);
  sim.onToast && sim.onToast(n > 0 ? `+${n} manifestants ! Ta manif grossit.` : 'Riverains mobilisés ! Cortège renforcé.');
  sim.audio && sim.audio._startChant && sim.audio._startChant();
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
  const inZone = dObj <= (op.radius || 18);

  if (def.kind === 'mobilize') {
    let insideAny = false;
    for (const pt of (sim.rallyPoints || [])) {
      if (pt.done) continue;
      if (Math.hypot(p.x - pt.x, p.z - pt.z) <= pt.r) {
        pt.localT += dt;
        insideAny = true;
        if (pt.localT >= 0.6) _completeRallyPoint(sim, pt);
      } else {
        pt.localT = Math.max(0, (pt.localT || 0) - dt * 0.5);
      }
    }
    _syncMobilizeProgress(sim);
    const curPt = sim.rallyPoints.find(r => !r.done);
    const dCur = curPt ? Math.round(Math.hypot(p.x - curPt.x, p.z - curPt.z)) : 0;
    if (sim.phaseProgress >= 1) {
      sim.stageHint = 'Habitants ralliés !';
      sim._completePhase();
    } else {
      sim.stageHint = insideAny ? 'Les habitants te rejoignent…' : `Va dans le cercle VERT · ${dCur} m`;
    }
    return;
  }

  // kind === 'march' : mener la manif dans le JAUNE AVEC sa foule (plus d'attente passive seul dans un rond)
  const holdSec = 20;
  const nearCrowd = sim.allies.filter(a => !a.removed && a.hp > 0 && Math.hypot(a.x - p.x, a.z - p.z) < 24).length;
  if (inZone && nearCrowd >= 4 && st.cortege > 15) {
    sim.phaseProgress = clamp(sim.phaseProgress + dt / holdSec, 0, 1);
    sim.stageHint = `Ta manif pousse (${nearCrowd}) · ${Math.ceil(holdSec * (1 - sim.phaseProgress))} s`;
    sim._pushPulseT = (sim._pushPulseT || 0) - dt;
    if (sim._pushPulseT <= 0) {
      sim._pushPulseT = 0.45;
      // Repousser un CRS présent dans/pres du cercle JAUNE, loin de la zone pour 12 s
      const cands = sim.crs.filter(c => c.active && c.state !== 'down' && c.hp > 0 &&
        Math.hypot(c.x - op.x, c.z - op.z) < (op.radius || 18) + 8);
      if (cands.length && nearCrowd >= 6) {
        cands.sort((a, b) => Math.hypot(a.x - op.x, a.z - op.z) - Math.hypot(b.x - op.x, b.z - op.z));
        const c = cands[0];
        // Direction de recul : depuis Sacha / le centre du cercle vers l'extérieur du cercle
        let fx = c.x - p.x, fz = c.z - p.z, dd = Math.hypot(fx, fz);
        if (dd < 0.5) { fx = c.x - op.x; fz = c.z - op.z; dd = Math.hypot(fx, fz) || 1; }
        const tx = op.x + (fx / dd) * ((op.radius || 18) + 18);
        const tz = op.z + (fz / dd) * ((op.radius || 18) + 18);
        const rp = sim._safePoint(tx, tz);
        c.pushedUntil = sim.time + 4;
        c.pushRestX = rp.x; c.pushRestZ = rp.z; c.pushForT = c.pushedUntil;
        c.x += (fx / dd) * 1.0; c.z += (fz / dd) * 1.0;
        c.batonCd = Math.max(c.batonCd || 0, 2.5);
        if (Math.random() < 0.35) sim.audio && sim.audio.sfx('matraque', 0.25);
      }
    }
  } else if (!inZone) {
    sim.stageHint = `Va dans le cercle JAUNE · ${Math.round(dObj)} m`;
  } else if (nearCrowd < 4) {
    sim.stageHint = 'Amène 4 camarades dans le JAUNE !';
  } else {
    sim.stageHint = 'Cortège chancelle : appuie sur CRI ou Sauve un camarade !';
  }
  if (sim.phaseProgress >= 1) sim._completePhase();
}
