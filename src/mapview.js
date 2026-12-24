// Carte du quartier : mini-carte temps réel centrée sur Sacha + grande carte tactique (M / toucher la mini-carte).
// Utilise uniquement la géométrie réelle déjà chargée : grille nav (rues/bâtiments) et data/game_data.json
// (Doubs, lieux réels de Besançon, itinéraires). Aucun asset externe.

const SHORT_PLACES = {
  battant: 'Quartier Battant',
  place_rev: 'Place de la Révolution',
  pont_battant: 'Quai Vauban',
  pont_canot: 'Pont Canot',
  place_8s: 'Place du 8 Septembre',
  mairie: 'Mairie',
  prefecture: 'Préfecture',
  chamars: 'Prom. Chamars',
  pont_rep: 'Pont de la République',
  micaud: 'Prom. Micaud',
};

export class MapView {
  constructor() {
    this.miniBox = document.getElementById('minimap-box');
    this.miniCanvas = document.getElementById('minimap-canvas');
    this.bigModal = document.getElementById('map-modal');
    this.bigCanvas = document.getElementById('map-big-canvas');
    this.bigSub = document.getElementById('map-big-sub');
    this.openState = false;
    this._levelKey = '';
    this._lastDraw = 0;
    this._miniBg = null; this._miniGeom = null;
    this._bigBg = null; this._bigGeom = null;
  }

  _boundsFor(sim, margin = 95) {
    const r = sim.routeData || { path: [sim.player.x, sim.player.z], phases: [] };
    const pts = (r.path || []).map(p => p);
    for (const p of (r.phases || [])) pts.push(p);
    pts.push([r.start ? r.start[0] : sim.player.x, r.start ? r.start[1] : sim.player.z]);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const p of pts) {
      const px = p[0], pz = p[1];
      if (px < x0) x0 = px; if (px > x1) x1 = px;
      if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
    }
    const w = (x1 - x0) + margin * 2, h = (z1 - z0) + margin * 2;
    return { minX: x0 - margin, minZ: z0 - margin, w, h };
  }

  // Construit un fond cartographique (rues + bâtiments + Doubs + itinéraire) pour une emprise donnée.
  _buildBaseCanvas(sim, gw, gh, geom, showPath) {
    const canvas = document.createElement('canvas');
    canvas.width = gw; canvas.height = gh;
    const ctx = canvas.getContext('2d');
    const nav = sim.nav;
    ctx.fillStyle = '#161b21';
    ctx.fillRect(0, 0, gw, gh);

    const cols = nav.cols, rows = nav.rows, cell = nav.cell, nx0 = nav.x0, nz0 = nav.z0;
    const wArr = nav.w;
    const px2mX = geom.w / gw, px2mZ = geom.h / gh;
    const img = ctx.getImageData(0, 0, gw, gh);
    const d = img.data;
    for (let iy = 0; iy < gh; iy++) {
      const wz = geom.minZ + (iy + 0.5) * px2mZ;
      const r = Math.round((wz - nz0) / cell);
      if (r < 0 || r >= rows) continue;
      for (let ix = 0; ix < gw; ix++) {
        const wx = geom.minX + (ix + 0.5) * px2mX;
        const c = Math.round((wx - nx0) / cell);
        if (c < 0 || c >= cols) continue;
        const idx = r * cols + c;
        // Dilatation d'une cellule pour que les rues étroites restent visibles sur une petite carte
        const walk = wArr[idx] || (r > 0 && wArr[idx - cols]) || (r < rows - 1 && wArr[idx + cols]) || (c > 0 && wArr[idx - 1]) || (c < cols - 1 && wArr[idx + 1]);
        const o = (iy * gw + ix) * 4;
        if (walk) { d[o] = 58; d[o + 1] = 70; d[o + 2] = 80; d[o + 3] = 255; }
      }
    }
    ctx.putImageData(img, 0, 0);

    const sx = (x) => (x - geom.minX) / geom.w * gw;
    const sz = (z) => (z - geom.minZ) / geom.h * gh;

    // Le Doubs (polygones d'eau réels)
    const water = (sim.nav.data && sim.nav.data.waterRings) || [];
    ctx.fillStyle = '#1d638c';
    ctx.strokeStyle = '#3ba2d4';
    ctx.lineWidth = Math.max(1, gw / 240);
    for (const ring of water) {
      if (!ring || !ring.length) continue;
      ctx.beginPath();
      ctx.moveTo(sx(ring[0][0]), sz(ring[0][1]));
      for (let i = 1; i < ring.length; i++) ctx.lineTo(sx(ring[i][0]), sz(ring[i][1]));
      ctx.closePath();
      ctx.fill();
    }

    // Ligne de tramway en repère secondaire très discret
    const tram = (sim.nav.data && sim.nav.data.tramLine) || [];
    if (tram.length > 1) {
      ctx.strokeStyle = 'rgba(170, 190, 205, 0.20)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx(tram[0][0]), sz(tram[0][1]));
      for (let i = 1; i < tram.length; i++) ctx.lineTo(sx(tram[i][0]), sz(tram[i][1]));
      ctx.stroke();
    }

    // Itinéraire officiel du cortège (en pointillés jaune)
    const path = (sim.routeData && sim.routeData.path) || [];
    if (showPath && path.length > 1) {
      ctx.strokeStyle = 'rgba(255, 225, 74, 0.72)';
      ctx.lineWidth = Math.max(2, gw / 150);
      ctx.setLineDash([gw / 65, gw / 110]);
      ctx.beginPath();
      ctx.moveTo(sx(path[0][0]), sz(path[0][1]));
      for (let i = 1; i < path.length; i++) ctx.lineTo(sx(path[i][0]), sz(path[i][1]));
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Repère Nord
    return canvas;
  }

  _ensureBases(sim) {
    const key = `${sim.levelNum}:${sim.routeData && sim.routeData.start && sim.routeData.start[0]}`;
    if (this._levelKey === key && this._miniBg && this._bigBg) return;
    this._levelKey = key;
    this._miniGeom = this._boundsFor(sim, 120);
    this._bigGeom = this._boundsFor(sim, 85);
    this._miniBg = this._buildBaseCanvas(sim, 360, 360, this._miniGeom, true);
    this._bigBg = this._buildBaseCanvas(sim, 1000, 1000, this._bigGeom, true);
  }

  // Projette le sous-rectangle de la vue voulue depuis le canvas de base vers le contexte cible.
  _drawCroppedBg(ctx, base, bgGeom, view, tw, th) {
    const scaleX = base.width / bgGeom.w, scaleZ = base.height / bgGeom.h;
    const sx = (view.minX - bgGeom.minX) * scaleX;
    const sy = (view.minZ - bgGeom.minZ) * scaleZ;
    const sw = view.w * scaleX, sh = view.h * scaleZ;
    // Fond de secours pour les zones hors limites de la bbox du niveau
    ctx.fillStyle = '#161b21';
    ctx.fillRect(0, 0, tw, th);
    ctx.drawImage(base, sx, sy, sw, sh, 0, 0, tw, th);
  }

  _drawMarker(ctx, x, y, r, color, kind = 'circle') {
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = Math.max(1.0, r * 0.28);
    ctx.beginPath();
    if (kind === 'cross') {
      const w = r * 0.65;
      ctx.rect(x - w * 0.35, y - r, w * 0.7, r * 2);
      ctx.rect(x - r, y - w * 0.35, r * 2, w * 0.7);
      ctx.fill();
    } else if (kind === 'diamond') {
      ctx.moveTo(x, y - r * 1.35); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.35); ctx.lineTo(x - r, y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
    }
  }

  _drawSceneEntities(ctx, sim, view, tw, th, detailed, pulse) {
    const mapX = (x) => (x - view.minX) / view.w * tw;
    const mapZ = (z) => (z - view.minZ) / view.h * th;
    const unit = Math.min(tw, th);

    // Zones de gaz actives (cercles translucides gris-violet)
    for (const g of (sim.gasZones || [])) {
      const gx = mapX(g.x), gz = mapZ(g.z);
      const rr = (g.radius || 9) / view.w * tw;
      ctx.fillStyle = 'rgba(170, 185, 150, 0.16)';
      ctx.strokeStyle = 'rgba(170, 185, 150, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(gx, gz, Math.max(3, rr), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // Points de mobilisation (cercles verts lumineux — cœur du jeu militant)
    for (const rp of (sim.rallyPoints || [])) {
      if (rp.done) continue;
      const x = mapX(rp.x), y = mapZ(rp.z);
      const rr = Math.max(unit * 0.028, rp.r / view.w * tw);
      ctx.fillStyle = 'rgba(124, 240, 115, 0.20)';
      ctx.strokeStyle = '#7cf073';
      ctx.lineWidth = Math.max(2, unit * 0.009);
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      this._drawMarker(ctx, x, y, Math.max(2.5, unit * 0.012), '#a8ff96', 'circle');
    }

    // Barricades (petits traits blancs)
    ctx.strokeStyle = '#d9e3ee';
    ctx.lineWidth = Math.max(2, unit * 0.008);
    for (const b of (sim.barricades || [])) {
      if (b.hp <= 0) continue;
      const x = mapX(b.x), y = mapZ(b.z), l = unit * 0.02;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(b.yaw) * l, y + Math.sin(b.yaw) * l);
      ctx.lineTo(x + Math.cos(b.yaw) * l, y - Math.sin(b.yaw) * l);
      ctx.stroke();
    }

    // Points de sérum / masque au sol (petits points cyan)
    for (const pk of (sim.pickups || [])) {
      if (pk.taken) continue;
      this._drawMarker(ctx, mapX(pk.x), mapZ(pk.z), Math.max(2, unit * 0.007), '#5ce1e6');
    }

    // Manifestants vivants (points verts)
    for (const a of sim.allies || []) {
      if (a.removed) continue;
      if (a.hp <= 0) this._drawMarker(ctx, mapX(a.x), mapZ(a.z), Math.max(2.2, unit * 0.008), '#b97b52', 'cross');
      else this._drawMarker(ctx, mapX(a.x), mapZ(a.z), Math.max(detailed ? 3.2 : 1.8, unit * 0.0075), '#6ee76e');
    }

    // Blessés non secourus (croix orange)
    for (const w of (sim.wounded || [])) {
      if (w.rescued) continue;
      this._drawMarker(ctx, mapX(w.x), mapZ(w.z), Math.max(3, unit * 0.012), '#ff9440', 'cross');
    }

    // CRS : rouges en combat, gris sombre à 0 PV (inertes)
    for (const c of sim.crs || []) {
      if (!c.active && c.hp > 0) continue;
      const down = c.state === 'down' || c.hp <= 0;
      if (!down) this._drawMarker(ctx, mapX(c.x), mapZ(c.z), Math.max(detailed ? 3.8 : 2.2, unit * 0.009), c.captain ? '#ff3040' : '#e8503c', 'circle');
      else if (detailed) this._drawMarker(ctx, mapX(c.x), mapZ(c.z), 2.5, '#6b7580', 'circle');
    }

    // Urgence en cours : grand losange orange clignotant
    const inc = sim.incident && sim.incident.markerPos && !sim.incident.won ? sim.incident : null;
    if (inc) {
      const x = mapX(inc.markerPos.x), y = mapZ(inc.markerPos.z);
      const r = (detailed ? 13 : 7) * (0.88 + 0.22 * pulse);
      this._drawMarker(ctx, x, y, r, '#ff8a2b', 'diamond');
      if (detailed && r) { /* étiquette placée par le moteur anti-collision */ }
    }

    // Objectif courant (cercle jaune ou contour de la zone à tenir)
    const op = sim.objectivePoint;
    if (op) {
      const x = mapX(op.x), y = mapZ(op.z);
      const rr = Math.max(unit * 0.025, (op.radius || 14) / view.w * tw);
      ctx.strokeStyle = '#ffe14a';
      ctx.lineWidth = Math.max(2, unit * 0.01);
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
      if (sim.stageKind !== 'mobilize') {
        ctx.save(); ctx.translate(x, y); ctx.rotate(pulse * 0.6);
        ctx.strokeRect(-rr * 0.45, -rr * 0.45, rr * 0.9, rr * 0.9);
        ctx.restore();
      }
      if (detailed && rr) { /* étiquette placée par le moteur anti-collision */ }
    }

    // Sacha : triangle directionnel blanc (yaw : forward = (sin(yaw), cos(yaw)) en x,z)
    {
      const px = mapX(sim.player.x), py = mapZ(sim.player.z);
      const yaw = sim.player.yaw || 0;
      const angScreen = Math.atan2(Math.sin(yaw), -Math.cos(yaw)); // 0 = haut de carte (-z)
      const r = Math.max(6, unit * (detailed ? 0.021 : 0.026));
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(angScreen);
      ctx.shadowColor = '#ffe14a'; ctx.shadowBlur = r * 0.9;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.25); ctx.lineTo(r * 0.85, r); ctx.lineTo(0, r * 0.5); ctx.lineTo(-r * 0.85, r);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }

    // Sur mini-carte : indicateur de bord si l'objectif est hors du cadre
    if (!detailed && op) {
      const ox = (op.x - view.minX) / view.w, oz = (op.z - view.minZ) / view.h;
      if (ox < 0.04 || ox > 0.96 || oz < 0.04 || oz > 0.96) {
        const bx = Math.max(0.05, Math.min(0.95, ox)) * tw, by = Math.max(0.06, Math.min(0.94, oz)) * th;
        this._drawMarker(ctx, bx, by, unit * 0.028, '#ffe14a', 'diamond');
      }
    }
  }

  _label(ctx, x, y, text, color, unit) {
    ctx.font = `700 ${Math.max(10, Math.round(unit * 0.026))}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  _drawMini(sim, pulse) {
    if (!this.miniCanvas) return;
    const ctx = this.miniCanvas.getContext('2d');
    if (!ctx) return;
    const tw = this.miniCanvas.width, th = this.miniCanvas.height;
    const half = 122; // rayon ~122 m autour de Sacha
    const view = { minX: sim.player.x - half, minZ: sim.player.z - half, w: half * 2, h: half * 2 };
    this._drawCroppedBg(ctx, this._miniBg, this._miniGeom, view, tw, th);
    this._drawSceneEntities(ctx, sim, view, tw, th, false, pulse);

    // Étapes déjà passées de l'itinéraire : petite puce verte
    const phases = sim.routeData ? sim.routeData.phases : [];
    for (let i = 0; i < phases.length; i++) {
      if (i >= sim.phaseIdx) continue;
      const x = (phases[i][0] - view.minX) / view.w * tw, y = (phases[i][1] - view.minZ) / view.h * th;
      if (x > 5 && x < tw - 5 && y > 5 && y < th - 5) this._drawMarker(ctx, x, y, 3.5, '#4fc978');
    }
    // Bordure fine interne + N en haut
    ctx.strokeStyle = 'rgba(255,225,74,0.45)'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, tw - 3, th - 3);
  }

  _drawBig(sim, pulse) {
    if (!this.bigCanvas) return;
    // Taille adaptée à l'espace libre de la fenêtre
    const availW = Math.max(260, Math.min(window.innerWidth * 0.92 - 20, 900));
    const availH = Math.max(180, Math.min(window.innerHeight * 0.72 - 40, 640));
    const geom = this._bigGeom;
    const scale = Math.min(availW / geom.w, availH / geom.h);
    const tw = Math.round(geom.w * scale), th = Math.round(geom.h * scale);
    if (this.bigCanvas.width !== tw || this.bigCanvas.height !== th) { this.bigCanvas.width = tw; this.bigCanvas.height = th; }
    const ctx = this.bigCanvas.getContext('2d');
    this._drawCroppedBg(ctx, this._bigBg, geom, geom, tw, th);
    this._drawSceneEntities(ctx, sim, geom, tw, th, true, pulse);

    // Système d'étiquettes sans superposition (boîtes mesurées via measureText)
    const placed = [];
    const overlaps = (a, b) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1);
    const tryPlace = (text, px, py, color, fontPx, maxW) => {
      if (px < -20 || px > tw + 20 || py < -20 || py > th + 20) return false;
      ctx.font = `800 ${fontPx}px system-ui, -apple-system, sans-serif`;
      let label = text;
      if (maxW && ctx.measureText(label).width > maxW) {
        while (label.length > 6 && ctx.measureText(label + '…').width > maxW) label = label.slice(0, -1);
        label = label.trim() + '…';
      }
      const lw = ctx.measureText(label).width, lh = fontPx + 3;
      const gap = 14;
      const cands = [
        { x0: px - lw / 2 - 3, y0: py - gap - lh, x1: px + lw / 2 + 3, y1: py - gap, tx: px, ty: py - gap, al: 'center', bl: 'bottom' },
        { x0: px - lw / 2 - 3, y0: py + gap, x1: px + lw / 2 + 3, y1: py + gap + lh, tx: px, ty: py + gap, al: 'center', bl: 'top' },
        { x0: px + 12, y0: py - lh / 2 - 2, x1: px + 12 + lw + 6, y1: py + lh / 2 + 2, tx: px + 12, ty: py, al: 'left', bl: 'middle' },
        { x0: px - 12 - lw - 6, y0: py - lh / 2 - 2, x1: px - 12, y1: py + lh / 2 + 2, tx: px - 12, ty: py, al: 'right', bl: 'middle' }
      ];
      for (const box of cands) {
        if (box.x0 < 5 || box.x1 > tw - 5 || box.y0 < 5 || box.y1 > th - 5) continue;
        if (placed.some(p => overlaps(box, p))) continue;
        placed.push(box);
        ctx.font = `800 ${fontPx}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = box.al; ctx.textBaseline = box.bl;
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(9, 13, 18, 0.95)'; ctx.lineJoin = 'round';
        ctx.strokeText(label, box.tx, box.ty);
        ctx.fillStyle = color;
        ctx.fillText(label, box.tx, box.ty);
        return true;
      }
      return false;
    };

    // Étape 1 (priorité maximale) : OBJECTIF, URGENCE, position de Sacha
    const op = sim.objectivePoint;
    if (op) {
      const x = (op.x - geom.minX) / geom.w * tw, y = (op.z - geom.minZ) / geom.h * th;
      tryPlace('OBJECTIF', x, y, '#ffe14a', 12);
    }
    const incB = sim.incident && sim.incident.markerPos && !sim.incident.won ? sim.incident : null;
    if (incB) {
      const x = (incB.markerPos.x - geom.minX) / geom.w * tw, y = (incB.markerPos.z - geom.minZ) / geom.h * th;
      tryPlace('URGENCE', x, y, '#ffb470', 11);
    }
    tryPlace('Toi', (sim.player.x - geom.minX) / geom.w * tw, (sim.player.z - geom.minZ) / geom.h * th, '#ffffff', 11, 60);

    // Les 5 étapes numérotées le long du chemin (cercles réservés dans l'anti-collision)
    const phases = (sim.routeData && sim.routeData.phases) || [];
    phases.forEach((p, i) => {
      const x = (p[0] - geom.minX) / geom.w * tw, y = (p[1] - geom.minZ) / geom.h * th;
      const r = Math.max(9, tw * 0.0125);
      placed.push({ x0: x - r - 3, y0: y - r - 3, x1: x + r + 3, y1: y + r + 3 });
      const isCur = i === sim.phaseIdx, done = i < sim.phaseIdx;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isCur ? '#ffe14a' : done ? '#38b764' : 'rgba(20,26,34,0.88)';
      ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = isCur || done ? '#111' : '#9aa8b5'; ctx.stroke();
      ctx.font = `bold ${Math.round(r * 1.2)}px system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = (isCur || done) ? '#10151a' : '#d5dde5';
      ctx.fillText(String(i + 1), x, y + 0.5);
    });

    // Noms des lieux réels de Besançon présents dans la zone
    const locs = (sim.nav.data && sim.nav.data.locations) || {};
    for (const k of Object.keys(SHORT_PLACES)) {
      const l = locs[k];
      if (!l) continue;
      const x = (l.x - geom.minX) / geom.w * tw, y = (l.z - geom.minZ) / geom.h * th;
      if (x < 8 || x > tw - 8 || y < 8 || y > th - 8) continue;
      // Petit repère carré blanc au lieu exact
      ctx.fillStyle = '#cfdbe6'; ctx.fillRect(x - 2.2, y - 2.2, 4.4, 4.4);
      tryPlace(SHORT_PLACES[k], x, y, '#e8eef4', Math.max(10, Math.round(tw * 0.016)), tw * 0.28);
    }

    // Noms des vraies rues (données géographiques streetsSample) sur les segments libres
    const streets = (sim.nav.data && sim.nav.data.streetsSample) || [];
    const namedStreets = [];
    const seenNames = new Set();
    for (const st of streets) {
      if (!st.n || seenNames.has(st.n) || !st.pts || st.pts.length < 2) continue;
      let bestLen = 0, bestMid = null, totalLen = 0;
      for (let i = 1; i < st.pts.length; i++) {
        const a = st.pts[i - 1], b = st.pts[i];
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        totalLen += L;
        if (L > bestLen) { bestLen = L; bestMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
      }
      if (totalLen < 70 || !bestMid) continue;
      const x = (bestMid[0] - geom.minX) / geom.w * tw, y = (bestMid[1] - geom.minZ) / geom.h * th;
      if (x < 40 || x > tw - 40 || y < 20 || y > th - 20) continue;
      seenNames.add(st.n);
      namedStreets.push([x, y, st.n, totalLen]);
    }
    namedStreets.sort((a, b) => b[3] - a[3]);
    let streetCount = 0;
    for (const [x, y, n] of namedStreets) {
      if (streetCount >= 14) break;
      if (tryPlace(n, x, y, '#aebdcc', 10, tw * 0.25)) streetCount++;
    }

    if (this.bigSub) {
      const kindLbl = { mobilize: 'Mobilisation (cercles verts)', reach: 'Percée / avancée vers la zone jaune', hold: 'Tenue collective dans la zone jaune', clear: 'Écartement du cordon CRS', march: 'Mener le cortège' };
      this.bigSub.textContent = `${sim.data.levels.find(l => l.n === sim.levelNum)?.title || ''} — Étape ${sim.phaseIdx + 1}/5 : ${sim.stageTitle || ''} · ${kindLbl[sim.stageKind] || ''}`;
    }
  }

  open() {
    this.openState = true;
    if (this.bigModal) this.bigModal.classList.remove('hidden');
  }

  close() {
    this.openState = false;
    if (this.bigModal) this.bigModal.classList.add('hidden');
  }

  tick(sim, activeScreen, pulseTimeSec = 0) {
    if (this.bigModal) this.openState = !this.bigModal.classList.contains('hidden');
    if (!sim || !sim.routeData) return;
    const playingHud = activeScreen === 'play' || activeScreen === 'pause';
    if (this.miniBox) {
      const inPlay = activeScreen === 'play';
      this.miniBox.classList.toggle('hidden', !inPlay || sim.ended);
    }
    if (!playingHud && !this.openState) return;
    const now = performance.now();
    if (now - this._lastDraw < 70) return; // ~14 Hz suffisent et coûtent quasi rien
    this._lastDraw = now;
    this._ensureBases(sim);
    const pulse = Math.sin(pulseTimeSec * 5) * 0.5 + 0.5;
    if (activeScreen === 'play') this._drawMini(sim, pulse);
    if (this.openState) this._drawBig(sim, pulse);
  }
}
