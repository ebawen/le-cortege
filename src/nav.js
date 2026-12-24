const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Nav {
  constructor(json, buf) {
    this.data = json;
    this.closedSegments = [];
    this.bridgeDeck = null;
    this.cols = json.grid.cols;
    this.rows = json.grid.rows;
    this.cell = json.grid.cell;
    this.x0 = json.grid.x0;
    this.z0 = json.grid.z0;
    const count = this.cols * this.rows;
    this.h = new Int16Array(buf.slice(4, 4 + count * 2));
    this.w = new Uint8Array(buf, 4 + count * 2, count);
    // nav.bin layout: magic(4) + Int16 heights(2n) + Uint8 walkable(n) + Uint16 roof tops(2n, offset 4+3n possibly odd)
    this.bt = new Uint16Array(buf.slice(4 + count * 3, 4 + count * 5));

    // Pre-build landmark & street index for captions
    this.landmarks = Object.values(json.locations).map(l => ({ name: l.name, x: l.x, z: l.z }));
    this.landmarks.push({ name: 'La Citadelle', x: 430, z: 250 });
    this.landmarks.push({ name: 'Bastion de la Ville', x: -120, z: 110 });
    this.landmarks.push({ name: 'Rue Battant', x: -405, z: -940 });
    this.landmarks.push({ name: 'Grande Rue', x: -140, z: -180 });
  }

  rcOf(x, z) {
    const c = clamp(Math.round((x - this.x0) / this.cell), 0, this.cols - 1);
    const r = clamp(Math.round((z - this.z0) / this.cell), 0, this.rows - 1);
    return [r, c];
  }

  setBridgeDeck(d) { this.bridgeDeck = d; }

  _bridgeCoords(x, z) {
    const b = this.bridgeDeck;
    if (!b) return null;
    const dx = b.bx - b.ax, dz = b.bz - b.az, L = Math.hypot(dx, dz) || 1;
    const ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
    const s = (x - b.ax) * ux + (z - b.az) * uz;
    const off = (x - b.ax) * nx + (z - b.az) * nz;
    return { s, off, L, ux, uz };
  }

  groundY(x, z) {
    const g = this._terrainGroundY(x, z);
    const b = this.bridgeDeck;
    if (!b) return g;
    const c = this._bridgeCoords(x, z);
    const hw = b.halfW || 3.5;
    if (Math.abs(c.off) <= hw && c.s >= -14 && c.s <= c.L + 14) {
      if (c.s < 0) {
        const gy0 = this._terrainGroundY(b.ax - c.ux * 14, b.az - c.uz * 14);
        return gy0 + (b.y - gy0) * ((c.s + 14) / 14);
      }
      if (c.s > c.L) {
        const gy1 = this._terrainGroundY(b.bx + c.ux * 14, b.bz + c.uz * 14);
        return b.y + (gy1 - b.y) * ((c.s - c.L) / 14);
      }
      return Math.max(g, b.y);
    }
    return g;
  }

  _terrainGroundY(x, z) {
    const fx = clamp((x - this.x0) / this.cell, 0, this.cols - 1.001);
    const fz = clamp((z - this.z0) / this.cell, 0, this.rows - 1.001);
    const c0 = Math.floor(fx), r0 = Math.floor(fz);
    const dc = fx - c0, dr = fz - r0;
    const idx = r0 * this.cols + c0;
    const h00 = this.h[idx], h10 = this.h[idx + 1], h01 = this.h[idx + this.cols], h11 = this.h[idx + this.cols + 1];
    return ((h00 * (1 - dc) + h10 * dc) * (1 - dr) + (h01 * (1 - dc) + h11 * dc) * dr) / 16.0;
  }

  bldTopY(x, z) {
    const [r, c] = this.rcOf(x, z);
    const dm = this.bt[r * this.cols + c];
    return dm > 0 ? dm / 10.0 : -999;
  }

  pointSegDist(px, pz, ax, az, bx, bz) {
    const vx = bx - ax, vz = bz - az;
    const wx = px - ax, wz = pz - az;
    const len2 = vx * vx + vz * vz || 1;
    const t = clamp((wx * vx + wz * vz) / len2, 0, 1);
    return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
  }

  blockedByCordon(x, z) {
    for (const s of this.closedSegments) {
      if (!s.active) continue;
      if (this.pointSegDist(x, z, s.ax, s.az, s.bx, s.bz) < 3.4) return s;
    }
    return null;
  }

  isWalkable(x, z, checkCordon = true) {
    if (x < -895 || x > 895 || z < -1205 || z > 1205) return false;
    const bc = this._bridgeCoords(x, z);
    if (bc && bc.s >= -2 && bc.s <= bc.L + 2 && Math.abs(bc.off) <= ((this.bridgeDeck.halfW || 3.5) - 0.3)) {
      if (checkCordon && this.blockedByCordon(x, z)) return false;
      return true;
    }
    const [r, c] = this.rcOf(x, z);
    if (!this.w[r * this.cols + c]) return false;
    if (checkCordon && this.blockedByCordon(x, z)) return false;
    return true;
  }

  // Sub-stepped axis-slide movement — never tunnels through walls
  moveSlide(x, z, dx, dz, checkCordon = true) {
    const total = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(total / 1.1));
    const sx = dx / steps, sz = dz / steps;
    let nx = x, nz = z, hitCordon = false;
    for (let s = 0; s < steps; s++) {
      if (this.isWalkable(nx + sx, nz + sz, checkCordon)) { nx += sx; nz += sz; continue; }
      if (this.isWalkable(nx + sx, nz, checkCordon)) { nx += sx; continue; }
      if (this.isWalkable(nx, nz + sz, checkCordon)) { nz += sz; continue; }
      // check if cordon nearby
      if (checkCordon && this.blockedByCordon(nx + sx, nz + sz)) hitCordon = true;
    }
    return { x: nx, z: nz, hitCordon };
  }

  losClear(x0, y0, z0, x1, y1, z1) {
    const steps = 22;
    for (let i = 2; i < steps - 1; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
      const g = this.groundY(x, z);
      if (y < g - 1.5) return false;
      const bt = this.bldTopY(x, z);
      if (bt > g + 12 && y < bt - 3.0) return false;
    }
    return true;
  }

  // Pull camera in front of any building roof between player and desired camera position
  cameraSafe(tx, ty, tz, cx, cy, cz) {
    let bestT = 1.0;
    for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      const x = tx + (cx - tx) * t, z = tz + (cz - tz) * t;
      const bt = this.bldTopY(x, z);
      const gy = this.groundY(x, z);
      // Ne pas traverser un bâtiment : arrêter le recul juste avant l'emprise d'un mur
      if (bt > gy + 4.0 && !this.isWalkable(x, z, true)) {
        bestT = Math.max(0.22, (i - 1) / 24);
        break;
      }
    }
    const x = tx + (cx - tx) * bestT, z = tz + (cz - tz) * bestT;
    let y = ty + (cy - ty) * bestT;
    const gy = this.groundY(x, z);
    // TPS à hauteur d'épaule : ne jamais forcer la caméra en hauteur (pas de plongée imposée)
    if (y < gy + 0.55) y = gy + 0.55;
    return { x, y, z };
  }

  // Coarse bounded A* (stride 2 cells = 5m) to guide player around rivers & closed cordons
  findPath(sx, sz, gx, gz, maxPops = 14000) {
    const stride = 2;
    const cols = Math.ceil(this.cols / stride), rows = Math.ceil(this.rows / stride);
    const toNode = (x, z) => [clamp(Math.floor((z - this.z0) / (this.cell * stride)), 1, rows - 2), clamp(Math.floor((x - this.x0) / (this.cell * stride)), 1, cols - 2)];
    const nodeXY = (r, c) => [this.x0 + c * this.cell * stride, this.z0 + r * this.cell * stride];
    let [sr, sc] = toNode(sx, sz), [gr, gc] = toNode(gx, gz);
    const id = (r, c) => r * cols + c;
    const open = [{ r: sr, c: sc, f: 0, g: 0 }];
    const gMap = new Map([[id(sr, sc), 0]]);
    const came = new Map();
    const nbrs = [[1,0,1],[-1,0,1],[0,1,1],[0,-1,1],[1,1,1.414],[1,-1,1.414],[-1,1,1.414],[-1,-1,1.414]];
    let pops = 0, endNode = null;
    while (open.length && pops < maxPops) {
      // simple binary-heap-lite min pop via sort on small top or linear min when open small — use binary heap ops
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      pops++;
      if (cur.r === gr && cur.c === gc) { endNode = cur; break; }
      const curId = id(cur.r, cur.c);
      if (cur.g > (gMap.get(curId) ?? 1e18) + 0.01) continue;
      for (const [dr, dc, cost] of nbrs) {
        const nr = cur.r + dr, nc = cur.c + dc;
        if (nr < 1 || nr >= rows - 1 || nc < 1 || nc >= cols - 1) continue;
        const [wx, wz] = nodeXY(nr, nc);
        if (!this.isWalkable(wx, wz, true)) continue;
        const nid = id(nr, nc);
        const ng = cur.g + cost;
        if (ng < (gMap.get(nid) ?? 1e18) - 0.001) {
          gMap.set(nid, ng);
          came.set(nid, curId);
          open.push({ r: nr, c: nc, g: ng, f: ng + Math.hypot(gr - nr, gc - nc) * 0.85 });
        }
      }
    }
    if (!endNode) return [];
    const cells = [];
    let curId = id(gr, gc);
    while (came.has(curId)) {
      const r = Math.floor(curId / cols), c = curId % cols;
      cells.push(nodeXY(r, c));
      curId = came.get(curId);
    }
    cells.reverse();
    // Downsample every ~3 nodes for clean guide
    const pts = [[sx, sz]];
    for (let i = 0; i < cells.length; i += 4) pts.push(cells[i]);
    if (cells.length) pts.push(cells[cells.length - 1]);
    return pts;
  }

  placeName(x, z) {
    let best = null, bd = 1e9;
    for (const l of this.landmarks) {
      const d = Math.hypot(x - l.x, z - l.z);
      if (d < bd) { bd = d; best = l.name; }
    }
    if (best && bd < 170) return best;
    // rough geographic sectors in local coords
    if (z < -640) return 'Quartier Battant';
    if (z > 120) return 'Promenade Chamars';
    if (x < -430) return 'Quais ouest du Doubs';
    if (x > 160) return 'Quais de l\'est du Doubs';
    return 'Cœur historique de la Boucle';
  }
}
