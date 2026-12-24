// Directeur de dialogues vivants : déclenche les 32 scènes A→B (conversations.json) selon le contexte
// (palmiers, marche, CRS, gaz, blessés, hôtel de ville, vie de quartier), les distribue à des personnages
// physiques présents autour du joueur, et oriente/animera les interlocuteurs via sim.dialoguePose.

const ROLE_PREF_KEYS = {
  camille: 'camille', rene: 'rene', piou: 'piou',
};

export class LiveDialogueDirector {
  constructor(sim, audio) {
    this.sim = sim;
    this.audio = audio;
    this.scenes = [];
    this.byContext = new Map();
    this.sceneLastAt = new Map();
    this.lastStartAt = 0;
    this.lastEndAt = performance.now();
    this.ctxCursor = new Map();
    this.state = null;        // { scene, indexByTurnId, turnActors, participants }
    this.curTurnIdx = -1;
    this.enabled = true;

    audio.onConvTurn = (entry, meta) => this._handleTurn(entry, meta);
    audio.onConvEnd = () => this._handleEnd();
  }

  async load(baseUrl = '') {
    try {
      const res = await fetch(baseUrl + 'data/conversations.json');
      const data = await res.json();
      this.scenes = data.conversations || [];
      for (const sc of this.scenes) {
        if (!this.byContext.has(sc.context)) this.byContext.set(sc.context, []);
        this.byContext.get(sc.context).push(sc);
        for (const t of (sc.turns || [])) {
          // Garantir que chaque réplique est connue du moteur audio avec texte exact (sans tags)
          if (!this.audio.byId.has(t.id)) {
            this.audio.byId.set(t.id, {
              id: t.id, character: t.char, speaker: t.speaker,
              text: t.subtitle || t.text, audio: t.audio, duration: t.duration || 4, _conv: true,
            });
          }
        }
      }
      console.info('[live-dialogues] scènes chargées:', this.scenes.length, 'contextes:', [...this.byContext.keys()].join(','));
    } catch (e) {
      console.warn('[live-dialogues] conversations.json non chargé:', e);
    }
  }

  // Position et disponibilité des acteurs physiques du jeu
  _actorPos(a) {
    if (!a) return null;
    if (a.kind === 'player') return { x: this.sim.player.x, z: this.sim.player.z };
    if (a.kind === 'ally') {
      const al = this.sim.allies && this.sim.allies[a.idx];
      if (!al) return null;
      return { x: al.x, z: al.z };
    }
    if (a.kind === 'crs') {
      const cr = this.sim.crs && this.sim.crs[a.idx];
      if (!cr) return null;
      return { x: cr.x, z: cr.z };
    }
    return null;
  }

  _buildCasting(sc) {
    const ps = this.sim.player;
    if (!ps) return null;
    const turns = sc.turns || [];
    const usedAllyIdx = new Set();
    const usedCrsIdx = new Set();
    const roleActors = new Map(); // clé stable (role + char) -> descripteur physique

    const alliesNear = [];
    (this.sim.allies || []).forEach((a, i) => {
      if (!a || a.removed || a.state === 'down') return;
      const d = Math.hypot(a.x - ps.x, a.z - ps.z);
      if (d < 34) alliesNear.push({ idx: i, d, a });
    });
    alliesNear.sort((u, v) => u.d - v.d);

    const crsNear = [];
    (this.sim.crs || []).forEach((c, i) => {
      if (!c) return;
      const d = Math.hypot(c.x - ps.x, c.z - ps.z);
      if (d < 34) crsNear.push({ idx: i, d, c });
    });
    crsNear.sort((u, v) => u.d - v.d);

    const preferNamedAlly = (ch) => {
      const prefs = [];
      if (ch === 'camille') prefs.push(0);
      if (ch === 'rene') prefs.push(1);
      if (ch === 'piou') prefs.push(2, 3, 4);
      for (const idx of prefs) {
        const found = alliesNear.find(x => x.idx === idx && !usedAllyIdx.has(idx));
        if (found) { usedAllyIdx.add(found.idx); return { kind: 'ally', idx: found.idx }; }
      }
      for (const x of alliesNear) {
        if (!usedAllyIdx.has(x.idx)) { usedAllyIdx.add(x.idx); return { kind: 'ally', idx: x.idx }; }
      }
      return null;
    };

    for (let ti = 0; ti < turns.length; ti++) {
      const t = turns[ti];
      const ch = t.char || 'militant';
      // Clé de rôle : chaque rôle dramatique ('A', 'B', 'C') correspond à un seul acteur physique tout du long
      const rKey = (t.role || ch) + '|' + (ch === 'crsRadio' ? 'radio' : (ch === 'prefet' || ch === 'berthelot' ? 'phone' : ch));
      let phys = roleActors.get(rKey);
      if (phys) continue;

      if (ch === 'crsRadio' || ch === 'prefet' || ch === 'berthelot') {
        phys = { kind: 'offscreen', label: t.speaker || (ch === 'crsRadio' ? 'CRS (radio)' : 'Ligne téléphonique') };
      } else if (ch === 'sacha') {
        phys = { kind: 'player', idx: -1 };
      } else if (ch === 'crs') {
        const found = crsNear.find(x => !usedCrsIdx.has(x.idx));
        if (found) { usedCrsIdx.add(found.idx); phys = { kind: 'crs', idx: found.idx }; }
        else phys = { kind: 'offscreen', label: t.speaker || 'CRS' };
      } else if (ROLE_PREF_KEYS[ch]) {
        phys = preferNamedAlly(ch) || { kind: 'offscreen', label: t.speaker };
      } else {
        // militant, militante, marchand, riverain, riveraine : manifestant proche distinct par rôle
        phys = preferNamedAlly(ch) || { kind: 'offscreen', label: t.speaker };
      }
      roleActors.set(rKey, phys);
    }

    const turnActors = turns.map((t) => {
      const ch = t.char || 'militant';
      const rKey = (t.role || ch) + '|' + (ch === 'crsRadio' ? 'radio' : (ch === 'prefet' || ch === 'berthelot' ? 'phone' : ch));
      return roleActors.get(rKey) || { kind: 'offscreen', label: t.speaker };
    });

    // Vérifier qu'au moins 2 locuteurs physiques (ou 1 physique + voix radio/tel clairement hors champ) participent
    const physicalSpeakers = new Set();
    for (const pa of turnActors) {
      if (pa.kind !== 'offscreen') physicalSpeakers.add(pa.kind + '_' + pa.idx);
    }
    if (physicalSpeakers.size < 1) return null;

    // Participants uniques physiques pour la mise en posture (orientation + animation)
    const uniqueMap = new Map();
    for (const pa of turnActors) {
      if (pa.kind === 'offscreen') continue;
      const k = pa.kind + '_' + pa.idx;
      if (!uniqueMap.has(k)) uniqueMap.set(k, pa);
    }

    return {
      scene: sc,
      ids: turns.map(t => t.id),
      turnIds: turns.map(t => t.id),
      indexByTurnId: new Map(turns.map((t, i) => [t.id, i])),
      turnActors,
      participants: [...uniqueMap.values()],
    };
  }

  startScene(sc) {
    if (!this.audio || this.audio.convActive) return false;
    const casting = this._buildCasting(sc);
    if (!casting) return false;
    const ok = this.audio.startConversation(casting.ids, { sceneId: sc.id, context: sc.context });
    if (ok) {
      this.state = casting;
      this.curTurnIdx = 0;
      const now = performance.now();
      this.lastStartAt = now;
      this.sceneLastAt.set(sc.id, now);
    }
    return ok;
  }

  // Déclencheur externe (événement narratif ou voix de couple à synchroniser)
  triggerContext(ctx, force = false) {
    const list = this.byContext.get(ctx);
    if (!list || !list.length || this.audio.convActive) return false;
    if (!force && this.audio.current) return false;
    const cur = this.ctxCursor.get(ctx) || 0;
    for (let k = 0; k < list.length; k++) {
      const sc = list[(cur + k) % list.length];
      const last = this.sceneLastAt.get(sc.id) || 0;
      if (performance.now() - last < 110000) continue;
      this.ctxCursor.set(ctx, (cur + k + 1) % list.length);
      return this.startScene(sc);
    }
    return false;
  }

  triggerIds(ids) {
    if (!this.audio || this.audio.convActive) return false;
    // Scène ad hoc sur deux ou trois voix existantes de dialogues.json (ex. crs_03 + rene_06 sur ended réel)
    return this.audio.startConversation(ids, { sceneId: 'adhoc_' + ids.join('_'), context: 'adhoc', adhocIds: ids });
  }

  _handleTurn(entry, meta) {
    if (!meta) return;
    if (meta.adhocIds) {
      const ps = this.sim.player;
      if (!this._adhocParts) {
        const nearAlly = (this.sim.allies || []).findIndex(a => a && !a.removed && a.state !== 'down' && Math.hypot(a.x - ps.x, a.z - ps.z) < 34);
        this._adhocParts = { allyIdx: nearAlly };
      }
      this._adhocTurn = { turnIdx: entry.id === meta.adhocIds[0] ? 0 : 1, untilClock: null };
      return;
    }
    this._adhocTurn = null;
    if (!this.state) return;
    const idx = this.state.indexByTurnId.get(entry.id);
    if (typeof idx === 'number') this.curTurnIdx = idx;
  }

  _handleEnd() {
    this.curTurnIdx = -1;
    this._adhocTurn = null;
    this._adhocParts = null;
    this.lastEndAt = performance.now();
    // Nettoyer immédiatement les poses pour ne pas laisser une posture figée
    if (this.sim && this.sim.dialoguePose) this.sim.dialoguePose = { player: null, allies: {}, crs: {} };
  }

  _chooseContext() {
    const s = this.sim, ps = s.player;
    if (!ps) return 'marche';
    const distHotel = Math.hypot(ps.x - (-337.5), ps.z - (-17.5));
    const distBridge = Math.hypot(ps.x - (-430.8), ps.z - (-498.4));
    const lv = s.levelNum || s.level || 0;
    const gasCount = (s.gasZones || []).filter(z => z.life > 0).length;
    const crsNear = (s.crs || []).filter(c => c && Math.hypot(c.x - ps.x, c.z - ps.z) < 30).length;
    const woundedNear = (s.wounded || []).some(w => !w.rescued && Math.hypot(w.x - ps.x, w.z - ps.z) < 18);

    if (woundedNear) return Math.random() < 0.7 ? 'blesses' : 'gaz';
    if (gasCount > 0) return Math.random() < 0.75 ? 'gaz' : 'marche';
    if (distHotel < 65) return Math.random() < 0.55 ? 'hotel_de_ville' : 'ville';
    if (distBridge < 62 || lv === 3) {
      const r = Math.random();
      if (r < 0.62) return 'palmiers';
      if (r < 0.82) return 'marche';
      return 'ville';
    }
    if (crsNear >= 3) return Math.random() < 0.65 ? 'crs' : 'marche';
    if (s.levelNum === 5 || (s.phaseIdx || 0) >= 3) {
      const r = Math.random();
      if (r < 0.38) return 'marche';
      if (r < 0.66) return 'crs';
      if (r < 0.84) return 'ville';
      return 'radio_crs';
    }
    const pool = ['marche', 'marche', 'ville', 'palmiers'];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  update(dt, simTime) {
    const audio = this.audio, s = this.sim;
    if (!this.enabled || !audio) return;
    if (!s.dialoguePose) s.dialoguePose = { player: null, allies: {}, crs: {} };

    if (audio.convActive) {
      // Vérifier que les participants physiques de l'échange restent autour du joueur ; sinon fermer l'échange proprement
      if (this.state && this.state.participants.length) {
        const anyClose = this.state.participants.some(pa => {
          const p = this._actorPos(pa);
          return p && Math.hypot(p.x - s.player.x, p.z - s.player.z) < 44;
        });
        if (!anyClose) { audio.stopConversation(); return; }
      }

      const dp = { player: null, allies: {}, crs: {} };
      const until = (typeof simTime === 'number' ? simTime : s.time || 0) + 0.32;
      if (this._adhocTurn && audio._convMeta && audio._convMeta.adhocIds) {
        const ai = this._adhocParts ? this._adhocParts.allyIdx : -1;
        const al = ai >= 0 && s.allies ? s.allies[ai] : null;
        if (al) {
          const firstIsPlayer = false;
          if (this._adhocTurn.turnIdx === 0) {
            // Premier répondant (CRS / interlocuteur) : l'allié ou le joueur répond au second
            const tx = firstIsPlayer ? al.x : s.player.x, tz = firstIsPlayer ? al.z : s.player.z;
            dp.allies[ai] = { until, yaw: Math.atan2(s.player.x - al.x, s.player.z - al.z), anim: 'talk' };
            dp.player = { until, yaw: Math.atan2(al.x - s.player.x, al.z - s.player.z), anim: 'listen' };
            void tx; void tz;
          } else {
            dp.allies[ai] = { until, yaw: Math.atan2(s.player.x - al.x, s.player.z - al.z), anim: 'listen' };
            dp.player = { until, yaw: Math.atan2(al.x - s.player.x, al.z - s.player.z), anim: 'talk' };
          }
        }
      } else if (this.state && this.curTurnIdx >= 0 && this.curTurnIdx < this.state.turnActors.length) {
        const cur = this.state.turnActors[this.curTurnIdx];
        const speakerPos = this._actorPos(cur);
        // Point focal de l'échange : position du locuteur courant (ou barycentre du groupe si voix radio/téléphone)
        let fx, fz;
        if (speakerPos) { fx = speakerPos.x; fz = speakerPos.z; }
        else {
          let sx = 0, sz = 0, n = 0;
          for (const pa of this.state.participants) { const p = this._actorPos(pa); if (p) { sx += p.x; sz += p.z; n++; } }
          fx = n ? sx / n : s.player.x; fz = n ? sz / n : s.player.z;
        }
        const keyOf = (pa) => pa.kind + '_' + pa.idx;
        const curKey = cur.kind + '_' + cur.idx;
        for (const pa of this.state.participants) {
          const p = this._actorPos(pa);
          if (!p) continue;
          const isSpeaker = (!speakerPos && false) || (cur.kind !== 'offscreen' && keyOf(pa) === curKey);
          // Le locuteur regarde vers l'interlocuteur le plus proche ou le centre du groupe ; les auditeurs regardent le locuteur
          let tx = fx, tz = fz;
          if (isSpeaker) {
            // Chercher un autre participant pour orienter naturellement le locuteur vers son auditoire
            const others = this.state.participants.filter(o => keyOf(o) !== curKey);
            let bestD = 1e9, bx = s.player.x, bz = s.player.z;
            for (const o of others) {
              const op = this._actorPos(o);
              if (!op) continue;
              const dd = Math.hypot(op.x - p.x, op.z - p.z);
              if (dd < bestD) { bestD = dd; bx = op.x; bz = op.z; }
            }
            if (bestD < 25) { tx = bx; tz = bz; }
          }
          const yaw = Math.atan2(tx - p.x, tz - p.z);
          if (pa.kind === 'player') dp.player = { until, yaw, anim: isSpeaker ? 'talk' : 'listen' };
          else if (pa.kind === 'ally') dp.allies[pa.idx] = { until, yaw, anim: isSpeaker ? 'talk' : 'listen' };
          else if (pa.kind === 'crs') dp.crs[pa.idx] = { until, yaw, anim: isSpeaker ? 'talk' : 'listen' };
        }
      }
      s.dialoguePose = dp;
      return;
    }

    // Hors conversation : laisser les until de sim.dialoguePose expirer (0,32 s max), pas d'effet résiduel
    if (s.dialoguePose && (s.dialoguePose.player || Object.keys(s.dialoguePose.allies || {}).length || Object.keys(s.dialoguePose.crs || {}).length)) {
      s.dialoguePose = { player: null, allies: {}, crs: {} };
    }

    // Lancement contextuel périodique : seulement dans un moment calme côté voix narratives, toutes les ~26 s minimum
    const now = performance.now();
    if (audio.muted || audio.current || audio.queue.length) return;
    if (now - Math.max(this.lastEndAt, this.lastStartAt) < 26000) return;
    // Respecter un délai initial de 8 s après le chargement pour laisser l'accroche narrative s'installer
    if (this._bootAt === undefined) { this._bootAt = now; return; }
    if (now - this._bootAt < 8000) return;
    const ctx = this._chooseContext();
    this.triggerContext(ctx, true);
  }
}
